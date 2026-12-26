import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import type { MonthData, RoomState, Score } from '../types'

export type SyncStatus = 'local' | 'offline' | 'syncing' | 'realtime'
const roomKey = (room: string) => `year-in-motion:${room}`
const emptyMonth = (): MonthData => ({ unlocked: false, locked: false, cards: [], rerolls: 0, scores: {}, blindMode: true, notes: {}, tags: [], photos: [] })
const emptyScore: Score = { career: null, life: null, submitted: false, updatedAt: new Date(0).toISOString() }
const lifeCategories = new Set(['work_projects', 'everyday_life', 'fun_picks'])
const lifeTags = new Set(['Milestone', 'Busy', 'Cozy', 'Plot Twist', 'Recharge', 'Joyful'])

function normalizeScores(scores: unknown): MonthData['scores'] {
  if (!scores || typeof scores !== 'object') return {}
  return Object.fromEntries(Object.entries(scores).map(([playerId, raw]) => {
    const score = raw as Partial<Score> & { x?: number; y?: number }
    if ('career' in score || 'life' in score) {
      return [playerId, {
        career: score.career ?? null,
        life: score.life ?? null,
        submitted: score.submitted ?? false,
        updatedAt: score.updatedAt ?? new Date(0).toISOString(),
      } satisfies Score]
    }
    return [playerId, {
      career: score.x ?? null,
      life: score.y ?? null,
      submitted: typeof score.x === 'number' || typeof score.y === 'number',
      updatedAt: new Date(0).toISOString(),
    } satisfies Score]
  }))
}

function mergeScores(current: MonthData['scores'], incoming: MonthData['scores']): MonthData['scores'] {
  const merged = normalizeScores(current)
  for (const [playerId, score] of Object.entries(normalizeScores(incoming))) {
    const existing = merged[playerId] ?? emptyScore
    if (Date.parse(score.updatedAt) >= Date.parse(existing.updatedAt)) merged[playerId] = score
  }
  return merged
}

export function createRoomState(): RoomState {
  return { players: {}, months: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, emptyMonth()])), stickers: [], tarot: { cards: {}, board: { keep: '', drop: '', try: '' } }, usedQuestionIds: [] }
}

function mergeRoomState(current: RoomState, incoming: RoomState): RoomState {
  const months = { ...current.months }
  for (let index = 1; index <= 12; index += 1) {
    const oldMonth = months[index] ?? emptyMonth()
    const nextMonth = incoming.months?.[index] ?? emptyMonth()
    const oldCards = (oldMonth.cards ?? []).filter(card => lifeCategories.has(card.category))
    const nextCards = (nextMonth.cards ?? []).filter(card => lifeCategories.has(card.category))
    months[index] = {
      ...oldMonth,
      ...nextMonth,
      cards: nextCards.length ? nextCards : oldCards,
      scores: mergeScores(oldMonth.scores, nextMonth.scores),
      blindMode: nextMonth.blindMode ?? oldMonth.blindMode ?? true,
      notes: { ...oldMonth.notes, ...nextMonth.notes },
      tags: [...new Set([...(oldMonth.tags ?? []), ...(nextMonth.tags ?? [])].map(tag => lifeTags.has(tag) ? tag : 'Cozy'))] as MonthData['tags'],
      photos: [...new Map([...(oldMonth.photos ?? []), ...(nextMonth.photos ?? [])].map(photo => [photo.id, photo])).values()],
      tagPhotos: { ...oldMonth.tagPhotos, ...nextMonth.tagPhotos },
    }
  }
  const players = { ...current.players, ...incoming.players }
  Object.values(players).forEach(player => {
    if (player.name === 'Sky') { player.name = 'Huy Hoàng'; player.color = '#6BA8D8' }
    else if (player.name === 'Peri') { player.name = 'Tài Ngân'; player.color = '#F6D6E0' }
  })
  return {
    ...current, ...incoming,
    players,
    months,
    stickers: [...new Map([...(current.stickers ?? []), ...(incoming.stickers ?? [])].map(sticker => [sticker.id, sticker])).values()],
    tarot: { cards: { ...current.tarot.cards, ...incoming.tarot?.cards }, board: { ...current.tarot.board, ...incoming.tarot?.board } },
    usedQuestionIds: [...new Set([...(current.usedQuestionIds ?? []), ...(incoming.usedQuestionIds ?? [])])],
  }
}

export function normalizeRoomState(state: RoomState): RoomState {
  return mergeRoomState(createRoomState(), state)
}

export interface SyncAdapter {
  readonly status: SyncStatus
  subscribeStatus(callback: (status: SyncStatus) => void): () => void
  load(): Promise<RoomState>
  publish(state: RoomState): Promise<void>
  subscribe(callback: (state: RoomState) => void): () => void
  subscribePresence(callback: (presence: Record<string, { online: boolean; month: number; cursor?: { x: number; y: number }; typing?: boolean }>) => void): () => void
  track(playerId: string, month: number, cursor?: { x: number; y: number }, typing?: boolean): Promise<void>
  uploadImage(dataUrl: string, room: string, month: number, id: string): Promise<string>
  close(): void
}

export function createSyncAdapter(room: string): SyncAdapter {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  const hasSupabaseConfig = Boolean(url && key)
  let supabase: SupabaseClient | undefined
  let channel: RealtimeChannel | undefined
  try { if (hasSupabaseConfig) supabase = createClient(url!, key!) } catch { supabase = undefined }
  const storageKey = roomKey(room)
  const listeners = new Set<(state: RoomState) => void>()
  const statusListeners = new Set<(status: SyncStatus) => void>()
  const presenceListeners = new Set<(presence: Record<string, { online: boolean; month: number; cursor?: { x: number; y: number }; typing?: boolean }>) => void>()
  const presence: Record<string, { online: boolean; month: number; cursor?: { x: number; y: number }; typing?: boolean }> = {}
  let currentStatus: SyncStatus = supabase ? 'offline' : 'local'
  let channelConnected = false
  let databaseAvailable: boolean | null = null
  const setStatus = (status: SyncStatus) => {
    if (currentStatus === status) return
    currentStatus = status
    statusListeners.forEach(listener => listener(status))
  }
  const notifyPresence = () => presenceListeners.forEach(listener => listener({ ...presence }))
  const broadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(storageKey) : undefined
  let cached = createRoomState()
  const emit = (state: RoomState) => {
    cached = mergeRoomState(cached, state)
    listeners.forEach(listener => listener(cached))
  }
  if (broadcast) broadcast.onmessage = event => {
    if (event.data?.type === 'presence') {
      if (event.data.online) presence[event.data.playerId] = { online: true, month: event.data.month, cursor: event.data.cursor, typing: event.data.typing }
      else delete presence[event.data.playerId]
      notifyPresence()
      return
    }
    emit(event.data as RoomState)
  }
  if (supabase) {
    channel = supabase.channel(`room:${room}`, { config: { presence: { key: storageKey } } })
      .on('broadcast', { event: 'room-state' }, ({ payload }) => emit(payload as RoomState))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${room}` }, payload => {
        const state = (payload.new as { state_json?: RoomState } | undefined)?.state_json
        if (state) emit(state)
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel?.presenceState<{ playerId: string; month: number; cursor?: { x: number; y: number }; typing?: boolean }>() ?? {}
        for (const key of Object.keys(presence)) delete presence[key]
        Object.values(state).flat().forEach(entry => { presence[entry.playerId] = { online: true, month: entry.month, cursor: entry.cursor, typing: entry.typing } })
        notifyPresence()
      })
      .subscribe(subscriptionStatus => {
        channelConnected = subscriptionStatus === 'SUBSCRIBED'
        if (subscriptionStatus === 'SUBSCRIBED' && databaseAvailable !== false) setStatus('realtime')
        else if (subscriptionStatus === 'CHANNEL_ERROR' || subscriptionStatus === 'TIMED_OUT' || subscriptionStatus === 'CLOSED') setStatus('offline')
      })
  }
  const storageListener = (event: StorageEvent) => {
    if (event.key !== storageKey || !event.newValue) return
    try { emit(JSON.parse(event.newValue) as RoomState) } catch { /* Ignore malformed local cache entries. */ }
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', storageListener)

  return {
    get status() { return currentStatus },
    subscribeStatus(callback) { statusListeners.add(callback); callback(currentStatus); return () => { statusListeners.delete(callback) } },
    async load() {
      if (typeof localStorage !== 'undefined') {
        try { cached = mergeRoomState(cached, JSON.parse(localStorage.getItem(storageKey) ?? '{}') as RoomState) } catch { /* A fresh room is a valid starting point. */ }
      }
      if (supabase) {
        try {
          const { data, error } = await supabase.from('rooms').select('state_json').eq('id', room).maybeSingle()
          if (error) throw error
          databaseAvailable = true
          if (data?.state_json) cached = mergeRoomState(cached, data.state_json as RoomState)
          if (channelConnected) setStatus('realtime')
        } catch { databaseAvailable = false; setStatus('offline') }
      }
      return cached
    },
    async publish(state) {
      cached = mergeRoomState(cached, state)
      try { localStorage.setItem(storageKey, JSON.stringify(cached)) } catch { /* Local persistence may be disabled. */ }
      broadcast?.postMessage(cached)
      if (!supabase) return
      setStatus('syncing')
      if (channel) void channel.send({ type: 'broadcast', event: 'room-state', payload: state })
      try {
        const { error: rpcError } = await supabase.rpc('merge_room_state', { p_room_id: room, p_state: state })
        if (rpcError) {
          const { data, error: readError } = await supabase.from('rooms').select('state_json').eq('id', room).maybeSingle()
          if (readError) throw readError
          const merged = mergeRoomState(data?.state_json as RoomState ?? createRoomState(), state)
          const { error: writeError } = await supabase.from('rooms').upsert({ id: room, state_json: merged, updated_at: new Date().toISOString() })
          if (writeError) throw writeError
        }
        databaseAvailable = true
        setStatus(channelConnected ? 'realtime' : 'offline')
      } catch {
        databaseAvailable = false
        setStatus('offline')
      }
    },
    subscribe(callback) { listeners.add(callback); return () => { listeners.delete(callback) } },
    subscribePresence(callback) { presenceListeners.add(callback); callback({ ...presence }); return () => { presenceListeners.delete(callback) } },
    async track(playerId, month, cursor, typing = false) {
      if (channel) {
        try { await channel.track({ playerId, month, cursor, typing, onlineAt: new Date().toISOString() }) }
        catch { setStatus('offline') }
      }
      presence[playerId] = { online: true, month, cursor, typing }
      broadcast?.postMessage({ type: 'presence', playerId, month, cursor, typing, online: true })
      notifyPresence()
    },
    async uploadImage(dataUrl, roomName, month, id) {
      if (!supabase) return dataUrl
      try {
        const blob = await (await fetch(dataUrl)).blob()
        const path = `${roomName}/${month}/${id}.webp`
        const { error } = await supabase.storage.from('scrapbook-media').upload(path, blob, { contentType: 'image/webp', upsert: true })
        if (error) return dataUrl
        return supabase.storage.from('scrapbook-media').getPublicUrl(path).data.publicUrl
      } catch { return dataUrl }
    },
    close() {
      if (typeof window !== 'undefined') window.removeEventListener('storage', storageListener)
      let trackedId: string | null = null
      try { trackedId = sessionStorage.getItem(`year-in-motion:player:${room}`) } catch { /* The local demo can be ephemeral. */ }
      if (trackedId) broadcast?.postMessage({ type: 'presence', playerId: trackedId, online: false })
      broadcast?.close()
      if (channel && supabase) void supabase.removeChannel(channel)
    },
  }
}

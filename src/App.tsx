import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, Bookmark, Check, ChevronLeft, ChevronRight, CircleHelp, Coffee, Copy, Download, Heart, ImagePlus, Laptop, Link2, LockKeyhole, MousePointer2, Plane, Plus, RotateCcw, Sparkles, Star, StickyNote, Sun, Upload, Volume2, VolumeX, X } from 'lucide-react'
import { toPng } from 'html-to-image'
import questions from './data/questions.json'
import tarotDeck from './data/tarot.json'
import { moodTags, stickerPack } from './data/stickers'
import { prepareImage } from './lib/imagePrep'
import { createRoomState, createSyncAdapter, normalizeRoomState, type SyncAdapter, type SyncStatus } from './lib/syncAdapter'
import type { Category, DrawnCard, MoodTag, MonthData, Photo, RoomState, Sticker } from './types'
import './styles.css'

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const smallMonths = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const categoryLabels = { work_projects: 'WORK & PROJECTS', everyday_life: 'EVERYDAY LIFE', fun_picks: 'FUN PICKS' }
const iconMap = { plane: Plane, coffee: Coffee, laptop: Laptop, heart: Heart, star: Star, sparkles: Sparkles, bookmark: Bookmark, tape: StickyNote }
const makeId = () => crypto.randomUUID()
const freshMonth = (): MonthData => ({ unlocked: false, locked: false, cards: [], rerolls: 0, scores: {}, blindMode: true, notes: {}, tags: [], photos: [] })

type View = 'journey' | 'reveal' | 'tarot'
type PasteTarget = 'photo' | 'sticker' | 'tag'
type InviteRole = 'me' | 'partner'

function getRoomAndRole(search = window.location.search): { room: string; role: InviteRole } {
  const params = new URLSearchParams(search)
  const role = params.get('as') === 'partner' ? 'partner' : 'me'
  return { room: params.get('room')?.trim() || 'XB7W1I', role }
}

function buildInviteLinks(room: string): Record<InviteRole, string> {
  const publicBase = import.meta.env.VITE_PUBLIC_APP_URL?.replace(/\/$/, '')
  const baseUrl = publicBase || window.location.origin
  const pathname = publicBase ? '/' : window.location.pathname
  const build = (role: InviteRole) => {
    const url = new URL(pathname, baseUrl)
    url.searchParams.set('room', room)
    url.searchParams.set('as', role)
    return url.toString()
  }
  return { me: build('me'), partner: build('partner') }
}

export default function App() {
  const [[room, role]] = useState(() => {
    const identity = getRoomAndRole()
    const params = new URLSearchParams(window.location.search)
    if (!params.has('room') || !params.has('as')) {
      params.set('room', identity.room)
      params.set('as', identity.role)
      window.history.replaceState({}, '', `${window.location.pathname}?${params}`)
    }
    return [identity.room, identity.role] as const
  })
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local')
  const [presence, setPresence] = useState<Record<string, { online: boolean; month: number; cursor?: { x: number; y: number }; typing?: boolean }>>({})
  const [roomState, setRoomState] = useState<RoomState>(() => createRoomState())
  const [playerId, setPlayerId] = useState('')
  const [month, setMonth] = useState(1)
  const [view, setView] = useState<View>('journey')
  const [sound, setSound] = useState(false)
  const [nicknameOpen, setNicknameOpen] = useState(false)
  const [copiedRole, setCopiedRole] = useState<InviteRole | null>(null)
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; name: string } | null>(null)
    const [stickerFrame, setStickerFrame] = useState<Sticker['frame']>('polaroid')
  const [pasteTargetOpen, setPasteTargetOpen] = useState(false)
  const [tagTarget, setTagTarget] = useState<MoodTag>('Cozy')
  const [notice, setNotice] = useState('')
  const [scoreMode, setScoreMode] = useState<'self' | 'compare'>('self')
  const [chartMode, setChartMode] = useState<'both' | string>('both')
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null)
  const [activeTarot, setActiveTarot] = useState('')
  const [dragging, setDragging] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const adapterRef = useRef<SyncAdapter | null>(null)
  const roomRef = useRef(roomState)
  const canvasRef = useRef<HTMLDivElement>(null)
  const exportRef = useRef<HTMLDivElement>(null)
  const publishTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => { roomRef.current = roomState }, [roomState])

  useEffect(() => {
    const sync = createSyncAdapter(room)
    adapterRef.current = sync
    const unsubscribeStatus = sync.subscribeStatus(setSyncStatus)
    const identityKey = `year-in-motion:player:${room}:${role}`
    let localId: string | null = null
    try { localId = sessionStorage.getItem(identityKey) } catch { /* Use an ephemeral identity when browser storage is disabled. */ }
    if (!localId) {
      localId = makeId()
      try { sessionStorage.setItem(identityKey, localId) } catch { /* This visit can remain ephemeral. */ }
    }
    setPlayerId(localId)
    let active = true
    void sync.load().then(loaded => {
      if (!active) return
      const requestedName = role === 'me' ? 'Tài Ngân' : 'Huy Hoàng'
      const requestedColor = role === 'me' ? '#F6D6E0' : '#6BA8D8'
      const rolePlayer = Object.values(loaded.players).find(item => item.name === requestedName)
      const resolvedId = loaded.players[localId!]
        ? localId!
        : rolePlayer?.id ?? localId!
      const existing = loaded.players[resolvedId]
      setPlayerId(resolvedId)
      try { sessionStorage.setItem(identityKey, resolvedId) } catch { /* The role remains available in this visit. */ }
      const participants = Object.values(loaded.players).slice(0, 2)
      if (existing && participants.some(item => item.id === existing.id)) setRoomState(normalizeRoomState(loaded))
      else if (participants.length >= 2) {
        const assigned = rolePlayer ?? participants[role === 'me' ? 1 : 0]
        if (!assigned) return
        setPlayerId(assigned.id)
        try { sessionStorage.setItem(identityKey, assigned.id) } catch { /* The existing room role remains usable for this visit. */ }
        setRoomState(normalizeRoomState(loaded))
      } else {
        const newPlayer = { id: resolvedId, name: requestedName, color: requestedColor, online: true, month: 1 }
        const next = { ...loaded, players: { ...loaded.players, [resolvedId]: newPlayer } }
        setRoomState(next)
        void sync.publish(next)
      }
    })
    const unsubscribe = sync.subscribe(incoming => setRoomState(incoming))
    const unsubscribePresence = sync.subscribePresence(setPresence)
    return () => { active = false; unsubscribe(); unsubscribePresence(); unsubscribeStatus(); sync.close(); adapterRef.current = null }
  }, [room, role])

  const commit = useCallback((recipe: (previous: RoomState) => RoomState) => {
    setRoomState(previous => {
      const next = recipe(previous)
      roomRef.current = next
      if (publishTimer.current) clearTimeout(publishTimer.current)
      publishTimer.current = setTimeout(() => { void adapterRef.current?.publish(next) }, 220)
      return next
    })
  }, [])

  const participants = Object.values(roomState.players).slice(0, 2)
  const player = roomState.players[playerId]
  const otherPlayers = participants.filter(item => item.id !== playerId).slice(0, 1)
  const currentMonth = roomState.months[month] ?? freshMonth()
  const allMonths = Array.from({ length: 12 }, (_, i) => roomState.months[i + 1] ?? freshMonth())
  const ownScore = currentMonth.scores[playerId]
  const otherScore = otherPlayers[0] ? currentMonth.scores[otherPlayers[0].id] : undefined
  const bothScoresSubmitted = participants.length === 2 && participants.every(member => currentMonth.scores[member.id]?.submitted)
  const scoresRevealed = !currentMonth.blindMode || bothScoresSubmitted
  const visibleScores = participants.flatMap(member => {
    const score = currentMonth.scores[member.id]
    if (!score || score.career === null || score.life === null) return []
    if (member.id !== playerId && !scoresRevealed) return []
    return [{ member, score }]
  })
  const unlockedCount = allMonths.filter(item => item.unlocked || item.locked).length
  const syncLabel: Record<SyncStatus, string> = { realtime: 'Realtime', syncing: 'Syncing', local: 'Local demo', offline: 'Offline' }

  useEffect(() => {
    if (!playerId) return
    const existing = roomState.players[playerId]
    if (!existing) return
    void adapterRef.current?.track(playerId, month)
    if (existing.month !== month || !existing.online) commit(previous => ({ ...previous, players: { ...previous.players, [playerId]: { ...previous.players[playerId], month, online: true } } }))
  }, [playerId, month, roomState.players, commit])

  const updateMonth = useCallback((index: number, update: (value: MonthData) => MonthData) => {
    commit(previous => ({ ...previous, months: { ...previous.months, [index]: update(previous.months[index] ?? freshMonth()) } }))
  }, [commit])

  const announceTyping = () => {
    void adapterRef.current?.track(playerId, month, undefined, true)
    if (typingTimer.current) clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => { void adapterRef.current?.track(playerId, month, undefined, false) }, 1400)
  }

  const chime = () => {
    if (!sound) return
    const AudioContextClass = window.AudioContext
    if (!AudioContextClass) return
    const audio = new AudioContextClass()
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(660, audio.currentTime)
    oscillator.frequency.exponentialRampToValueAtTime(880, audio.currentTime + 0.14)
    gain.gain.setValueAtTime(0.035, audio.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.22)
    oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(); oscillator.stop(audio.currentTime + 0.23)
    oscillator.onended = () => { void audio.close() }
  }

  const drawCards = (reroll = false) => {
    const current = roomState.months[month] ?? freshMonth()
    if (current.cards.length && !reroll) return
    if (reroll && current.rerolls >= 1) return
    const available = questions.filter(item => !roomState.usedQuestionIds.includes(item.id))
    const pool = available.length >= 2 ? available : questions
    const categories = ['work_projects', 'everyday_life', 'fun_picks'].sort(() => Math.random() - 0.5)
    const picked: typeof questions = []
    for (const category of categories) {
      const options = pool.filter(item => item.category === category && !picked.some(card => card.id === item.id))
      if (options.length) picked.push(options[Math.floor(Math.random() * options.length)])
      if (picked.length === 2) break
    }
    while (picked.length < 2) {
      const options = pool.filter(item => !picked.some(card => card.id === item.id))
      const option = options[Math.floor(Math.random() * options.length)]
      if (!option) break
      picked.push(option)
    }
    const cards: DrawnCard[] = picked.map(item => ({ id: item.id, category: item.category as Category, question: item.question, hint: item.hint, note: '', notes: {} }))
    updateMonth(month, value => ({ ...value, unlocked: true, cards, rerolls: value.rerolls + (reroll ? 1 : 0) }))
    commit(previous => ({ ...previous, usedQuestionIds: [...new Set([...previous.usedQuestionIds, ...picked.map(card => card.id)])] }))
    chime()
  }

  const handleFile = async (file: File) => {
    try {
      const prepared = await prepareImage(file)
      setPendingImage({ dataUrl: prepared.dataUrl, name: prepared.name })
      setPasteTargetOpen(true)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not prepare that image.') }
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.items ?? []).find(item => item.type.startsWith('image/'))?.getAsFile()
      if (file) { event.preventDefault(); void handleFile(file) }
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        // Paste is handled at the window level so it works over the canvas and month view.
      }
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('paste', onPaste); window.removeEventListener('keydown', onKey) }
  }, [month])

  const attachImage = async (target: PasteTarget) => {
    if (!pendingImage) return
    const id = makeId()
    const imageUrl = await (adapterRef.current?.uploadImage(pendingImage.dataUrl, room, month, id) ?? pendingImage.dataUrl)
    const photo: Photo = { id, url: imageUrl, name: pendingImage.name }
    if (target === 'photo') updateMonth(month, value => ({ ...value, photos: [...value.photos, photo], unlocked: true }))
    if (target === 'tag') updateMonth(month, value => ({ ...value, tagPhotos: { ...value.tagPhotos, [tagTarget]: photo }, tags: value.tags.includes(tagTarget) ? value.tags : [...value.tags, tagTarget], unlocked: true }))
    if (target === 'sticker') commit(previous => ({ ...previous, stickers: [...previous.stickers, { id, kind: 'custom', image: imageUrl, frame: stickerFrame ?? 'polaroid', x: 55, y: 45, scale: 1, rotation: Math.round(Math.random() * 8 - 4), ownerId: playerId, monthIndex: month }] }))
    setPendingImage(null); setPasteTargetOpen(false)
  }

  const addSticker = (kind: string) => commit(previous => ({ ...previous, stickers: [...previous.stickers, { id: makeId(), kind, x: 50 + Math.random() * 15 - 7, y: 45 + Math.random() * 15 - 7, scale: 1, rotation: Math.round(Math.random() * 12 - 6), ownerId: playerId, monthIndex: month }] }))
  const updateSticker = (id: string, updater: (sticker: Sticker) => Sticker) => commit(previous => ({ ...previous, stickers: previous.stickers.map(item => item.id === id ? updater(item) : item) }))

  const addTag = (tag: MoodTag) => updateMonth(month, value => ({ ...value, unlocked: true, tags: value.tags.includes(tag) ? value.tags.filter(item => item !== tag) : [...value.tags, tag] }))
  const setScoreFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (scoreMode !== 'self' || !playerId) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = Math.max(1, Math.min(10, Math.round(((event.clientX - bounds.left) / bounds.width) * 9 + 1)))
    const y = Math.max(1, Math.min(10, Math.round((1 - (event.clientY - bounds.top) / bounds.height) * 9 + 1)))
    if (ownScore?.career === x && ownScore.life === y && !ownScore.submitted) return
    updateMonth(month, value => ({ ...value, unlocked: true, scores: { ...value.scores, [playerId]: { career: x, life: y, submitted: false, updatedAt: new Date().toISOString() } } }))
    void adapterRef.current?.track(playerId, month, { x, y })
  }

  const setScoreAxis = (axis: 'career' | 'life', scoreValue: number) => {
    if (!playerId) return
    const score = { career: ownScore?.career ?? null, life: ownScore?.life ?? null, submitted: false, updatedAt: new Date().toISOString() }
    score[axis] = scoreValue
    updateMonth(month, value => ({ ...value, unlocked: true, scores: { ...value.scores, [playerId]: score } }))
    void adapterRef.current?.track(playerId, month, {
      x: score.career ?? 0,
      y: score.life ?? 0,
    })
  }

  const submitScore = () => {
    if (ownScore?.career === null || ownScore?.career === undefined || ownScore.life === null) return
    updateMonth(month, value => ({ ...value, scores: { ...value.scores, [playerId]: { ...value.scores[playerId], submitted: true, updatedAt: new Date().toISOString() } } }))
    chime()
  }

  const copyInvite = async (inviteRole: InviteRole) => {
    const invite = buildInviteLinks(room)[inviteRole]
    try {
      await navigator.clipboard.writeText(invite)
      setCopiedRole(inviteRole)
      setTimeout(() => setCopiedRole(current => current === inviteRole ? null : current), 1800)
      if (new URLSearchParams(window.location.search).has('desktop') && !import.meta.env.VITE_PUBLIC_APP_URL) {
        setNotice('Đã copy link. Để mời thiết bị khác, hãy đặt VITE_PUBLIC_APP_URL thành địa chỉ web đã deploy rồi build lại app desktop.')
      }
    } catch { setNotice(`Không copy được tự động. Link ${inviteRole === 'me' ? 'Tài Ngân' : 'Huy Hoàng'}: ${invite}`) }
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ version: 1, room, state: roomState }, null, 2)], { type: 'application/json' })
    const anchor = document.createElement('a'); anchor.href = URL.createObjectURL(blob); anchor.download = `our-year-${room}.json`; anchor.click(); URL.revokeObjectURL(anchor.href)
  }
  const importJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const data = JSON.parse(await file.text()) as { state?: RoomState }
      if (!data.state?.months || !data.state?.players) throw new Error('This does not look like a Year in Motion backup.')
      const restored = normalizeRoomState(data.state)
      setRoomState(restored); void adapterRef.current?.publish(restored); setNotice('Your year is back in the room.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not import this file.') }
    event.target.value = ''
  }

  const exportPng = async () => {
    if (!exportRef.current) return
    try {
      const dataUrl = await toPng(exportRef.current, { pixelRatio: 2, cacheBust: true, backgroundColor: '#f3f9fd' })
      const anchor = document.createElement('a'); anchor.download = `our-${view === 'tarot' ? '2027' : '2026'}-in-motion.png`; anchor.href = dataUrl; anchor.click()
    } catch { setNotice('Export could not finish. Please try again.') }
  }

  const drawTarot = (slot: string) => {
    const taken = Object.values(roomState.tarot.cards)
    const options = tarotDeck.map((_, index) => index).filter(index => !taken.includes(index))
    if (!options.length) return
    const chosen = options[Math.floor(Math.random() * options.length)]
    commit(previous => ({ ...previous, tarot: { ...previous.tarot, cards: { ...previous.tarot.cards, [slot]: chosen } } }))
    setActiveTarot(slot); chime()
  }

  const takeDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault(); setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) void handleFile(file)
  }

  const changeMonth = (index: number) => {
    const value = Math.max(1, Math.min(12, index))
    setMonth(value)
    if (view === 'reveal') setHoveredMonth(value)
  }

  const averageFor = (item: MonthData, axis: 'career' | 'life') => {
    const scores = Object.values(item.scores).filter(score => score.submitted && score[axis] !== null)
    return scores.length ? scores.reduce((total, score) => total + (score[axis] ?? 0), 0) / scores.length : null
  }
  const scoreMeans = allMonths.map(item => ({ career: averageFor(item, 'career'), life: averageFor(item, 'life') }))
  const chartSeries = chartMode === 'both' ? [
    { key: 'career', label: 'Career & drive', color: '#6ba8d8' },
    { key: 'life', label: 'Life & warmth', color: '#83c7b6' },
  ] : [
    { key: 'career', label: `${roomState.players[chartMode]?.name ?? 'Player'} · Career`, color: roomState.players[chartMode]?.color ?? '#6ba8d8' },
    { key: 'life', label: `${roomState.players[chartMode]?.name ?? 'Player'} · Life`, color: '#83c7b6' },
  ]
  const highlights = useMemo(() => {
    const available = scoreMeans.map((item, index) => ({ ...item, index })).filter(item => item.career !== null || item.life !== null)
    if (!available.length) return []
    const top = (field: 'career' | 'life', title: string) => {
      const entry = available.filter(item => item[field] !== null).sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0))[0]
      return entry ? { title, month: monthNames[entry.index], symbol: field === 'career' ? '↗' : '☼' } : null
    }
    const aligned = available.filter(item => item.career !== null && item.life !== null).sort((a, b) => Math.abs((a.career ?? 0) - (a.life ?? 0)) - Math.abs((b.career ?? 0) - (b.life ?? 0)))[0]
    const peak = [...available].sort((a, b) => ((b.career ?? 0) + (b.life ?? 0)) - ((a.career ?? 0) + (a.life ?? 0)))[0]
    return [peak ? { title: 'Peak month', month: monthNames[peak.index], symbol: '✧' } : null, top('career', 'Highest drive'), top('life', 'Most peaceful'), aligned ? { title: 'Most aligned', month: monthNames[aligned.index], symbol: '♡' } : null].filter((item): item is { title: string; month: string; symbol: string } => item !== null)
  }, [scoreMeans])

  const openReveal = () => {
    if (unlockedCount < 12 && !window.confirm(`You've unlocked ${unlockedCount} of 12 months. Open your 2026 reveal anyway?`)) return
    setView('reveal')
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" onClick={event => { event.preventDefault(); setView('journey') }} aria-label="Our Year in Motion home">
          <span className="brand-mark"><Sun size={20} strokeWidth={1.6} /></span>
          <span className="brand-copy"><strong>2026: our year, in motion</strong><small>a little room for everything</small></span>
        </a>
        <div className="room-tools">
          <div className="room-invite"><span className="room-label">SHARED ROOM</span><span className="room-code">{room}</span><span className={`role-badge role-${role}`}>Bản của {role === 'me' ? 'Tài Ngân' : 'Huy Hoàng'}</span><button className={`invite-button ${role === 'me' ? 'current-role' : ''}`} onClick={() => void copyInvite('me')}><Link2 size={13} />{copiedRole === 'me' ? 'Đã copy!' : 'Copy link của tui'}</button><button className={`invite-button ${role === 'partner' ? 'current-role' : ''}`} onClick={() => void copyInvite('partner')}><Link2 size={13} />{copiedRole === 'partner' ? 'Đã copy!' : 'Copy link của bồ'}</button></div>
          <div className="presence-group"><span className={`live-dot ${presence[playerId]?.online ? 'online' : ''}`} title={presence[playerId]?.online ? 'You are online' : 'You are offline'} /><span className="presence-name">{player?.name ?? 'Huy Hoàng'} <i style={{ background: player?.color ?? '#6BA8D8' }} /></span><span className={`live-dot small ${presence[otherPlayers[0]?.id ?? '']?.online ? 'online' : ''}`} title={presence[otherPlayers[0]?.id ?? '']?.online ? 'Other participant online' : 'Other participant away'} /><span className="presence-name second"><i style={{ background: otherPlayers[0]?.color ?? '#F6D6E0' }} />{otherPlayers[0]?.name ?? 'Tài Ngân'}</span><span className="presence-month">{presence[otherPlayers[0]?.id ?? '']?.typing ? 'is jotting a note…' : `THIS MONTH · ${smallMonths[(presence[otherPlayers[0]?.id ?? '']?.month ?? month) - 1]}`}</span></div>
        </div>
        <div className="mobile-room-chip"><span className={`role-badge role-${role}`}>Bản của {role === 'me' ? 'Tài Ngân' : 'Huy Hoàng'}</span><button onClick={() => void copyInvite('me')} aria-label="Copy link của tui"><Copy size={12} />Tui</button><button onClick={() => void copyInvite('partner')} aria-label="Copy link của bồ"><Copy size={12} />Bồ</button></div>
        <div className="top-actions">
          <span className={`mode-badge sync-${syncStatus}`} title={syncStatus === 'local' ? 'This room is only syncing in this browser' : syncStatus === 'offline' ? 'Supabase is configured but currently unreachable' : undefined}><span />{syncLabel[syncStatus]}</span>
          <button className="icon-button sound-button" title={sound ? 'Turn sound off' : 'Turn sound on'} onClick={() => setSound(!sound)}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
          <button className="icon-button" title="Export JSON backup" onClick={exportJson}><ArrowDownToLine size={17} /></button>
          <button className="icon-button" title="Import JSON backup" onClick={() => importRef.current?.click()}><Upload size={17} /></button>
          <input ref={importRef} hidden type="file" accept="application/json,.json" onChange={importJson} />
          <button className="avatar-button" onClick={() => setNicknameOpen(true)} title="Edit your name and color">{player?.name?.slice(0, 1) ?? 'S'}</button>
        </div>
      </header>

      <div className="page-layout">
        <aside className="sidebar">
          <div className="sidebar-kicker">YOUR YEAR IN REVIEW</div>
          <nav className="main-nav" aria-label="Story sections">
            <button className={view === 'journey' ? 'nav-item active' : 'nav-item'} onClick={() => setView('journey')}><span className="nav-icon journey-icon">✳</span><span>Month by month</span><ChevronRight size={15} /></button>
            <button className={view === 'reveal' ? 'nav-item active' : 'nav-item'} onClick={openReveal}><span className="nav-icon reveal-icon">⌁</span><span>2026 year reveal</span><ChevronRight size={15} /></button>
            <button className={view === 'tarot' ? 'nav-item active' : 'nav-item'} onClick={() => setView('tarot')}><span className="nav-icon tarot-icon">✧</span><span>A little 2027 magic</span><ChevronRight size={15} /></button>
          </nav>
          <div className="sidebar-rule" />
          <div className="month-list-heading"><span>THE LITTLE CHAPTERS</span><span>{unlockedCount}/12</span></div>
          <div className="month-list">
            {monthNames.map((name, index) => {
              const data = allMonths[index]
              return <button key={name} className={`month-row ${month === index + 1 && view === 'journey' ? 'selected' : ''}`} onClick={() => { setView('journey'); changeMonth(index + 1) }}>
                <span className={`month-dot ${data.locked ? 'locked' : data.unlocked ? 'done' : ''}`}>{data.locked ? <Check size={11} /> : data.unlocked ? <span /> : null}</span>
                <span className="month-row-name">{name}</span>
                {data.photos[0] && <img className="month-thumb" src={data.photos[0].url} alt="" />}
                {data.tags.includes('Joyful') && <span className="tiny-heart">✧</span>}
              </button>
            })}
          </div>
          <div className="sidebar-note"><span className="note-sparkle">✳</span><p>A little space for the work, ordinary days, and bright spots worth keeping.</p><small>YOUR YEAR, AT YOUR PACE</small></div>
        </aside>

        <main className="main-content">
          <nav className="mobile-act-nav" aria-label="Story acts"><button className={view === 'journey' ? 'active' : ''} onClick={() => setView('journey')}>Our months</button><button className={view === 'reveal' ? 'active' : ''} onClick={openReveal}>2026 reveal</button><button className={view === 'tarot' ? 'active' : ''} onClick={() => setView('tarot')}>2027 tarot</button></nav>
          {view === 'journey' && <>
            <div className="mobile-month-strip">{smallMonths.map((name, index) => <button key={name} className={month === index + 1 ? 'current' : ''} onClick={() => changeMonth(index + 1)}>{name}<span className={allMonths[index].unlocked ? 'mini-done' : ''} /></button>)}</div>
            <div className="month-heading">
              <div><div className="eyebrow"><span className="eyebrow-star">✳</span> MONTH {String(month).padStart(2, '0')} <span className="eyebrow-divider">/</span> 12</div><h1>{monthNames[month - 1]} <em>in real life...</em></h1><p className="heading-subtitle">A little space to notice what took your time, energy, and attention.</p></div>
              <div className="month-arrows"><button className="round-arrow" onClick={() => changeMonth(month - 1)} disabled={month === 1} aria-label="Previous month"><ChevronLeft size={18} /></button><span>{String(month).padStart(2, '0')} <i>/ 12</i></span><button className="round-arrow" onClick={() => changeMonth(month + 1)} disabled={month === 12} aria-label="Next month"><ChevronRight size={18} /></button></div>
            </div>
            <div className="progress-track"><span style={{ width: `${(unlockedCount / 12) * 100}%` }} /></div>
            <div className="progress-caption"><span>{unlockedCount} of 12 little chapters opened</span><span>TAKE IT AT YOUR OWN PACE <span className="tiny-spark">✦</span></span></div>

            <div className="content-grid">
              <section className="panel cards-panel">
                <div className="section-heading"><div className="section-icon prompt-icon"><CircleHelp size={18} /></div><div><span className="section-label">A QUESTION TO REMEMBER</span><h2>Little things worth noticing</h2></div><span className="card-count">{currentMonth.cards.length ? '02 / 02' : '— / —'}</span></div>
                {currentMonth.cards.length === 0 ? <div className="draw-empty"><div className="card-stack"><span /><span /><span className="card-top">✳</span></div><p>Two quick prompts from work, everyday life, or fun.</p><button className="button-primary" onClick={() => drawCards()}><Sparkles size={15} /> Pick this month’s prompts</button></div> : <>
                  <div className="question-grid">{currentMonth.cards.map((card, index) => <article className={`question-card question-${index + 1}`} key={card.id}><div className="question-card-top"><span className={`category-pill ${card.category}`}>{categoryLabels[card.category]}</span><span className="question-number">0{index + 1}</span></div><p>{card.question}</p>{card.hint && <small className="question-hint">Think of: {card.hint}</small>}<textarea aria-label={`Note for prompt ${index + 1} from ${player?.name ?? 'you'}`} placeholder={`A quick note from ${player?.name ?? 'you'}…`} value={card.notes?.[playerId] ?? ''} onChange={event => { announceTyping(); updateMonth(month, value => ({ ...value, cards: value.cards.map(item => item.id === card.id ? { ...item, notes: { ...item.notes, [playerId]: event.target.value } } : item) })) }} /></article>)}</div>
                  <div className="deck-footer"><span><span className="green-check">✓</span> Your cards are here to stay</span><button className="text-button" disabled={currentMonth.rerolls >= 1} onClick={() => drawCards(true)}><RotateCcw size={13} /> {currentMonth.rerolls ? 'Reroll used' : 'One gentle re-draw'}</button></div>
                </>}
              </section>

              <section className="panel score-panel">
                <div className="section-heading"><div className="section-icon score-icon"><MousePointer2 size={18} /></div><div><span className="section-label">TWO INDEPENDENT CHECK-INS</span><h2>How did this month feel?</h2></div><button className="help-button" title="Chấm riêng trước. Khi cả hai chốt điểm, mình sẽ cùng xem kết quả."><CircleHelp size={16} /></button></div>
                <div className="score-controls"><div className="score-mode-tabs" role="group" aria-label="Chọn chế độ chấm điểm"><button className={scoreMode === 'self' ? 'selected' : ''} onClick={() => setScoreMode('self')}>Chấm của tôi</button><button className={scoreMode === 'compare' ? 'selected' : ''} onClick={() => setScoreMode('compare')}>So sánh 2 người</button></div><button className={`blind-toggle ${currentMonth.blindMode ? 'enabled' : ''}`} aria-pressed={Boolean(currentMonth.blindMode)} onClick={() => updateMonth(month, value => ({ ...value, blindMode: !value.blindMode }))}><span>{currentMonth.blindMode ? '◉' : '◎'}</span> Blind Mode {currentMonth.blindMode ? 'ON' : 'OFF'}</button></div>
                <div className="score-legend"><span><i style={{ background: player?.color ?? '#6ba8d8' }} /> {player?.name ?? 'Tôi'}<small>{ownScore?.career !== null && ownScore?.career !== undefined && ownScore.life !== null ? ` ${ownScore.career} · ${ownScore.life}` : ' chưa chấm'}{ownScore?.submitted ? ' · đã chốt' : ''}</small></span>{otherPlayers.map(other => <span key={other.id}><i style={{ background: other.color }} /> {other.name}<small>{!scoresRevealed && currentMonth.blindMode ? ' · đang ẩn' : otherScore?.career !== null && otherScore?.career !== undefined && otherScore.life !== null ? ` ${otherScore.career} · ${otherScore.life}${otherScore.submitted ? ' · đã chốt' : ' · bản nháp'}` : ' · chưa chấm'}</small></span>)}</div>
                <div className="score-layout"><div className="axis-y"><span>Life & Warmth</span><div className="axis-ticks-y" aria-hidden="true">{[10, 8, 6, 4, 2].map(tick => <span key={tick} style={{ top: `${((10 - tick) / 9) * 100}%` }}>{tick}</span>)}<small>1</small></div></div><div className="score-plot"><div className="axis-ticks-x" aria-hidden="true">{[2, 4, 6, 8, 10].map(tick => <span key={tick} style={{ left: `${((tick - 1) / 9) * 100}%` }}>{tick}</span>)}</div><div className={`score-plane ${scoreMode === 'compare' ? 'read-only' : ''}`} role="application" aria-label={scoreMode === 'self' ? 'Chấm career and life của tôi, thang điểm từ 1 đến 10' : 'So sánh career and life, thang điểm từ 1 đến 10'} onPointerDown={scoreMode === 'self' ? setScoreFromPointer : undefined} onPointerMove={scoreMode === 'self' ? event => { if (event.buttons & 1) setScoreFromPointer(event) } : undefined}>
                  <svg className="plane-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g>{[2, 4, 6, 8, 10].map(tick => <line key={`x-${tick}`} x1={((tick - 1) / 9) * 100} y1="0" x2={((tick - 1) / 9) * 100} y2="100" />)}{[2, 4, 6, 8, 10].map(tick => <line key={`y-${tick}`} x1="0" y1={((10 - tick) / 9) * 100} x2="100" y2={((10 - tick) / 9) * 100} />)}</g></svg>
                  <span className="plane-corner top-left">10 · full</span><span className="plane-corner top-right">10 · breakthrough</span><span className="plane-corner bottom-left">1 · drained</span><span className="plane-corner bottom-right">1 · stuck</span>
                  {visibleScores.length === 2 && <svg className="delta-line" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1={((visibleScores[0].score.career! - 1) / 9) * 100} y1={(1 - (visibleScores[0].score.life! - 1) / 9) * 100} x2={((visibleScores[1].score.career! - 1) / 9) * 100} y2={(1 - (visibleScores[1].score.life! - 1) / 9) * 100} /></svg>}
                  {visibleScores.map(({ member, score }, index) => <span key={member.id} className={`score-marker-wrap ${index === 1 ? 'marker-second' : ''} ${score.career! >= 8 ? 'marker-near-right' : ''}`} style={{ left: `${((score.career! - 1) / 9) * 100}%`, top: `${(1 - (score.life! - 1) / 9) * 100}%` }} title={`${member.name}: Career ${score.career}, Life ${score.life}`}><span className="score-marker" style={{ background: member.color }} /><span className="score-coordinate">{score.career}, {score.life}</span></span>)}
                  {scoreMode === 'self' && (!ownScore || ownScore.career === null || ownScore.life === null) && <span className="plane-hint">click or drag here · sliders below for exact scores</span>}
                  {scoreMode === 'compare' && currentMonth.blindMode && !bothScoresSubmitted && <span className="plane-hint">Blind Mode · scores appear when both are chốt</span>}
                </div><div className="axis-x"><span>Career & Drive</span><span>1 · slow / stuck</span><span>10 · breakthrough</span></div></div></div>
                <div className="score-sliders"><label><span><b>Career & Drive</b><strong>{ownScore?.career ?? '—'} <small>/ 10</small></strong></span><input type="range" min="1" max="10" step="1" value={ownScore?.career ?? 5} disabled={scoreMode !== 'self'} aria-label="Career & Drive score from 1 to 10" onChange={event => setScoreAxis('career', Number(event.target.value))} /><small className="slider-help">1 · slow / stuck <i>10 · breakthrough</i></small></label><label><span><b>Life & Warmth</b><strong>{ownScore?.life ?? '—'} <small>/ 10</small></strong></span><input type="range" min="1" max="10" step="1" value={ownScore?.life ?? 5} disabled={scoreMode !== 'self'} aria-label="Life & Warmth score from 1 to 10" onChange={event => setScoreAxis('life', Number(event.target.value))} /><small className="slider-help">1 · drained / tense <i>10 · full / peaceful</i></small></label></div>
                <div className="score-actions">{scoreMode === 'self' ? <button className="score-submit" disabled={ownScore?.career === null || ownScore?.career === undefined || ownScore.life === null} onClick={submitScore}>{ownScore?.submitted ? <><Check size={13} /> Đã chốt điểm · Chốt lại</> : <>Chốt điểm <ArrowRight size={13} /></>}</button> : <span className="score-status">{bothScoresSubmitted ? 'Cả hai đã chốt — cùng xem nhé.' : `${participants.filter(member => currentMonth.scores[member.id]?.submitted).length}/2 người đã chốt`}</span>}</div>
                <div className="alignment-row"><span className="alignment-stars">✳</span>{visibleScores.length === 2 ? <><span>Độ lệch {Math.hypot(visibleScores[0].score.career! - visibleScores[1].score.career!, visibleScores[0].score.life! - visibleScores[1].score.life!).toFixed(1)} điểm</span><b>{Math.max(0, Math.round((1 - Math.hypot(visibleScores[0].score.career! - visibleScores[1].score.career!, visibleScores[0].score.life! - visibleScores[1].score.life!) / Math.sqrt(162)) * 100))}% đồng điệu</b></> : <span>{currentMonth.blindMode && !bothScoresSubmitted ? 'Mỗi người chấm riêng — điểm sẽ mở khi cả hai chốt.' : 'Hai góc nhìn làm nên một bức tranh trọn vẹn.'}</span>}</div>
              </section>
            </div>

            <section className="panel scrapbook-panel">
              <div className="scrapbook-head"><div className="section-heading"><div className="section-icon scrapbook-icon"><ImagePlus size={18} /></div><div><span className="section-label">THE SCRAPBOOK CORNER</span><h2>Little pieces of this month</h2></div></div><button className="button-outline upload-button" onClick={() => fileRef.current?.click()}><Plus size={15} /> Add a photo</button><input ref={fileRef} hidden type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void handleFile(file); event.target.value = '' }} /></div>
              <div className={`scrapbook-body ${dragging ? 'dragging' : ''}`} ref={canvasRef} onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={takeDrop}>
                <div className="photo-area">
                  {currentMonth.photos.slice(0, 3).map((photo, index) => <figure className={`polaroid photo-${index + 1}`} key={photo.id}><img src={photo.url} alt={photo.name || `Memory from ${monthNames[month - 1]}`} /><figcaption>{photo.name || 'a little moment'}</figcaption><button className="remove-photo" onClick={() => updateMonth(month, value => ({ ...value, photos: value.photos.filter(item => item.id !== photo.id) }))} aria-label="Remove photo"><X size={12} /></button></figure>)}
                  {currentMonth.photos.length === 0 && <button className="photo-placeholder" onClick={() => fileRef.current?.click()}><span className="upload-symbol"><ImagePlus size={22} /></span><strong>A tiny moment, saved</strong><small>Drop a photo, paste, or browse</small><span className="paste-tip">⌘ V <i>works from anywhere</i></span></button>}
                </div>
                <div className="sticker-layer" aria-label="Sticker canvas">{roomState.stickers.filter(sticker => sticker.monthIndex === month).map(sticker => {
                  const StickerIcon = iconMap[sticker.kind as keyof typeof iconMap] ?? Star
                  return <div className={`placed-sticker ${sticker.kind === 'custom' ? `frame-${sticker.frame ?? 'polaroid'}` : `sticker-${sticker.kind}`}`} key={sticker.id} style={{ left: `${sticker.x}%`, top: `${sticker.y}%`, transform: `translate(-50%, -50%) rotate(${sticker.rotation}deg) scale(${sticker.scale})` }} onPointerDown={event => {
                    if ((event.target as HTMLElement).closest('button')) return
                    event.preventDefault(); event.stopPropagation()
                    const rect = canvasRef.current?.getBoundingClientRect(); if (!rect) return
                    const startX = event.clientX; const startY = event.clientY; const originX = sticker.x; const originY = sticker.y
                    ;(event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId)
                    const move = (moveEvent: globalThis.PointerEvent) => {
                      const x = Math.max(4, Math.min(96, originX + (moveEvent.clientX - startX) / rect.width * 100))
                      const y = Math.max(8, Math.min(92, originY + (moveEvent.clientY - startY) / rect.height * 100))
                      updateSticker(sticker.id, current => ({ ...current, x, y }))
                      void adapterRef.current?.track(playerId, month, { x: Math.round(x), y: Math.round(y) })
                    }
                    const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end) }
                    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end)
                  }}>
                    {sticker.image ? <img src={sticker.image} alt="Custom scrapbook sticker" /> : <StickerIcon size={30} strokeWidth={1.5} />}
                    <div className="sticker-controls"><button onClick={() => updateSticker(sticker.id, value => ({ ...value, scale: Math.max(.6, value.scale - .1) }))} aria-label="Make sticker smaller">−</button><button onClick={() => updateSticker(sticker.id, value => ({ ...value, scale: Math.min(1.6, value.scale + .1) }))} aria-label="Make sticker larger">+</button><button onClick={() => commit(previous => ({ ...previous, stickers: previous.stickers.filter(item => item.id !== sticker.id) }))} aria-label="Delete sticker"><X size={11} /></button></div>
                  </div>
                })}</div>
                {dragging && <div className="drop-overlay"><Upload size={20} /> Drop a little memory here</div>}
                <div className="scrapbook-caption">the in-between moments are the ones we keep <span>♡</span></div>
              </div>
              <div className="scrapbook-bottom"><div className="sticker-tools"><span className="tool-caption">LEAVE A LITTLE MARK</span>{stickerPack.map(sticker => { const Icon = iconMap[sticker.icon as keyof typeof iconMap]; return <button key={sticker.id} title={sticker.label} className={`sticker-tool tone-${sticker.tone}`} onClick={() => addSticker(sticker.id)}><Icon size={15} /></button> })}<span className="tool-divider" /><button className="sticker-tool custom-sticker-button" onClick={() => { setPendingImage(null); fileRef.current?.click() }} title="Add a custom sticker"><Plus size={15} /></button></div>
                <div className="tag-tools"><span className="tool-caption">THIS MONTH FELT</span>{moodTags.map(tag => <button key={tag} className={`mood-tag ${currentMonth.tags.includes(tag) ? 'chosen' : ''}`} onClick={() => addTag(tag)}>{tag}{currentMonth.tagPhotos?.[tag] && <img src={currentMonth.tagPhotos[tag]?.url} alt="" />}</button>)}</div></div>
              {Object.entries(currentMonth.tagPhotos ?? {}).map(([tag, photo]) => photo && <span className="tag-photo-note" key={tag}><img src={photo.url} alt="" /> {tag}</span>)}
            </section>

            <div className="month-footer"><div className="lock-progress"><span className="lock-icon"><LockKeyhole size={15} /></span><span><b>{unlockedCount}/12</b> months unlocked <i>· one chapter at a time</i></span></div><button className={`button-primary lock-button ${currentMonth.locked ? 'is-locked' : ''}`} onClick={() => { updateMonth(month, value => ({ ...value, unlocked: true, locked: !value.locked })); if (!currentMonth.locked) chime() }}>{currentMonth.locked ? <><Check size={15} /> Chapter tucked away</> : <><LockKeyhole size={14} /> Lock this little month <span>→</span></>}</button></div>
            <div className="next-step-note">Nothing has to be perfect to be worth remembering <span>♡</span></div>
          </>}

          {view === 'reveal' && <div className="reveal-view" ref={exportRef}>
            <div className="reveal-topline"><span className="eyebrow"><span className="eyebrow-star">✳</span> ACT TWO <span className="eyebrow-divider">/</span> LOOKING BACK</span><button className="button-outline export-button" onClick={() => void exportPng()}><Download size={15} /> Export keepsake</button></div>
            <div className="reveal-title"><div><h1>2026, <em>in little waves.</em></h1><p>Not every month was easy. Every month left something worth noticing.</p></div><span className="reveal-flower">✳</span></div>
            <div className="highlight-row">{highlights.length ? highlights.map(item => <div className="highlight-pill" key={item.title}><span>{item.symbol}</span><div><small>{item.title}</small><b>{item.month}</b></div></div>) : <div className="empty-highlight">Your little highlights will bloom as you add monthly check-ins.</div>}<div className="highlight-pill peak"><span>✧</span><div><small>OUR WHOLE YEAR</small><b>{unlockedCount} chapters</b></div></div></div>
            <section className="panel chart-panel"><div className="chart-heading"><div><span className="section-label">THE YEAR, AT A GLANCE</span><h2>A little up, a little down, always moving.</h2></div><div className="chart-toggle"><button className={chartMode === 'both' ? 'selected' : ''} onClick={() => setChartMode('both')}>Trung bình 2 người</button>{participants.map(item => <button key={item.id} className={chartMode === item.id ? 'selected' : ''} onClick={() => setChartMode(item.id)}>{item.name}</button>)}</div></div>
              <div className="chart-legend">{chartSeries.map(item => <span key={item.key}><i style={{ background: item.color }} />{item.label}</span>)}</div>
              <div className="chart-wrap"><div className="chart-y-label">10 <span>JOY & DRIVE</span> 1</div><svg className="year-chart" viewBox="0 0 720 245" role="img" aria-label="Career and life scores across 2026"><g className="chart-guides">{[0, 1, 2, 3, 4].map((line, index) => <g key={line}><line x1="42" x2="705" y1={20 + index * 47} y2={20 + index * 47} /><text x="18" y={24 + index * 47}>{10 - index * 2}</text></g>)}</g>{chartSeries.map(series => {
                const values = chartMode === 'both' ? scoreMeans.map(item => item[series.key as 'career' | 'life']) : allMonths.map(item => {
                  const score = item.scores[chartMode]
                  return score?.submitted ? score[series.key as 'career' | 'life'] : null
                })
                const points = values.map((value, index) => `${48 + index * 59.5},${value === null ? 215 : 215 - (value - 1) * 21.5}`).join(' ')
                return <g key={series.key}><polyline className="chart-line" points={points} style={{ stroke: series.color }} />{values.map((value, index) => value === null ? null : <circle key={index} cx={48 + index * 59.5} cy={215 - (value - 1) * 21.5} r={hoveredMonth === index + 1 ? 6 : 4} fill={series.color} onMouseEnter={() => setHoveredMonth(index + 1)} onClick={() => { changeMonth(index + 1); setView('journey') }} />)}</g>
              })}{smallMonths.map((item, index) => <text key={item} className={`chart-month ${hoveredMonth === index + 1 ? 'active' : ''}`} x={48 + index * 59.5} y="239" onMouseEnter={() => setHoveredMonth(index + 1)} onClick={() => { changeMonth(index + 1); setView('journey') }}>{item}</text>)}</svg></div>
              {hoveredMonth && <div className="chart-popover"><div className="chart-popover-photo">{allMonths[hoveredMonth - 1]?.photos[0] ? <img src={allMonths[hoveredMonth - 1].photos[0].url} alt="" /> : <span>✳</span>}</div><div className="chart-popover-copy"><b>{monthNames[hoveredMonth - 1]}</b><span>Career {scoreMeans[hoveredMonth - 1]?.career?.toFixed(1) ?? '—'} · Life {scoreMeans[hoveredMonth - 1]?.life?.toFixed(1) ?? '—'}</span><div className="chart-popover-tags">{allMonths[hoveredMonth - 1]?.tags.slice(0, 2).map(tag => <i key={tag}>{tag}</i>)}</div><p>{allMonths[hoveredMonth - 1]?.cards[0]?.question ?? 'A little chapter, waiting to be opened.'}</p><button onClick={() => { changeMonth(hoveredMonth); setView('journey') }}>Open chapter <ArrowRight size={13} /></button></div></div>}
            </section>
            <section className="collage-section"><div className="collage-title"><div><span className="section-label">TWELVE LITTLE SNAPSHOTS</span><h2>Small pieces of this year</h2></div><span>2026 <i>✧</i></span></div><div className="collage-grid">{allMonths.map((item, index) => <button className="collage-card" key={index} onClick={() => { changeMonth(index + 1); setView('journey') }}><div className={`collage-photo collage-tone-${index % 4}`}>{item.photos[0] ? <img src={item.photos[0].url} alt="" /> : <span>{['✳', '♡', '☼', '✧'][index % 4]}</span>}{item.tags[0] && <small>{item.tags[0]}</small>}</div><span className="collage-month">{monthNames[index]}</span><span className="collage-memory">{Object.values(item.cards[0]?.notes ?? {})[0] || (item.unlocked ? 'a chapter opened' : 'a little space, waiting')}</span></button>)}</div></section>
            <div className="reveal-bottom"><span>every little wave brought you here <b>✧</b></span><button className="button-primary" onClick={() => setView('tarot')}>A peek at 2027 <ArrowRight size={15} /></button></div>
          </div>}

          {view === 'tarot' && <div className="tarot-view" ref={exportRef}>
            <div className="reveal-topline"><span className="eyebrow"><span className="eyebrow-star">✧</span> ACT THREE <span className="eyebrow-divider">/</span> A SOFT LOOK AHEAD</span><button className="button-outline export-button" onClick={() => void exportPng()}><Download size={15} /> Save our 2027 note</button></div>
            <div className="tarot-title"><span className="tarot-orbit">✧</span><div><h1>For the year <em>unfolding.</em></h1><p>No predictions. Just a little permission to dream out loud.</p></div><span className="tarot-orbit orbit-right">✳</span></div>
            <div className="tarot-spread">{[
              { key: 'career', title: 'CAREER & AMBITION', subtitle: 'where we want to grow' },
              { key: 'life', title: 'LIFE & ENERGY', subtitle: 'how we want to feel' },
              { key: 'fun', title: 'JOY & CURIOSITY', subtitle: 'what you want more of' },
            ].map(slot => {
              const cardIndex = roomState.tarot.cards[slot.key]
              const card = cardIndex === undefined ? null : tarotDeck[cardIndex]
              const flipped = cardIndex !== undefined
              return <div className="tarot-column" key={slot.key}><div className="tarot-category"><span>{slot.title}</span><small>{slot.subtitle}</small></div><button className={`tarot-card ${flipped ? 'flipped' : ''}`} onClick={() => { if (flipped) { setActiveTarot(activeTarot === slot.key ? '' : slot.key); chime() } else drawTarot(slot.key) }} aria-label={flipped ? `Reveal ${slot.title} card` : `Draw ${slot.title} card`}><span className="tarot-card-inner"><span className="tarot-card-back"><i>✧</i><b>YEAR<br />IN MOTION</b><small>2027 · A LITTLE MAGIC</small></span><span className="tarot-card-front"><span className="tarot-symbol">{card?.symbol}</span><b>{card?.title}</b><small>{slot.title}</small><span className="tarot-card-hint">{activeTarot === slot.key ? '✧' : 'tap to turn over'}</span></span></span></button>{card && <div className={`tarot-reading ${activeTarot === slot.key ? 'open' : ''}`}><p>{card[slot.key as 'career' | 'life' | 'fun']}</p><div className="micro-dare"><span>✳ A TINY 2027 DARE</span><b>{card.dare}</b></div></div>}{!flipped && <button className="draw-tarot" onClick={() => drawTarot(slot.key)}><Sparkles size={14} /> Pull a card</button>}</div>
            })}</div>
            <section className="personal-pulls"><div className="personal-heading"><span className="section-label">AND ONE JUST FOR YOU, IF YOU’D LIKE</span><p>A tiny note for each of your own little journeys.</p></div><div className="personal-grid">{participants.map(member => {
              const slot = `personal:${member.id}`
              const cardIndex = roomState.tarot.cards[slot]
              const card = cardIndex === undefined ? null : tarotDeck[cardIndex]
              return <div className="personal-card-wrap" key={member.id}><span className="personal-name"><i style={{ background: member.color }} />{member.name}</span><button className={`personal-card ${activeTarot === slot ? 'revealed' : ''}`} onClick={() => { if (card) { setActiveTarot(activeTarot === slot ? '' : slot); chime() } else drawTarot(slot) }}>{card ? <><span>{activeTarot === slot ? card.symbol : '✧'}</span><b>{activeTarot === slot ? card.title : 'Your card is waiting'}</b><small>{activeTarot === slot ? card.life : 'tap to turn over'}</small></> : <><span>✧</span><b>Pull a little card</b><small>just for {member.name}</small></>}</button>{card && activeTarot === slot && <div className="personal-dare">A tiny dare: {card.dare}</div>}</div>
            })}</div></section>
            <section className="keep-board"><div className="board-heading"><span className="section-label">A SMALL NOTE TO YOUR FUTURE SELF</span><h2>Keep <i>·</i> Drop <i>·</i> Try</h2><p>Three small things to carry into 2027.</p></div><div className="board-columns">{(['keep', 'drop', 'try'] as const).map((key, index) => <label className={`board-column board-${key}`} key={key}><span>{['KEEP CLOSE', 'GENTLY LET GO', 'MAKE ROOM FOR'][index]}</span><textarea placeholder={['What felt good for you?', 'What can stay in 2026?', 'What sounds exciting?'][index]} value={roomState.tarot.board[key]} onChange={event => { announceTyping(); commit(previous => ({ ...previous, tarot: { ...previous.tarot, board: { ...previous.tarot.board, [key]: event.target.value } } })) }} /></label>)}</div></section>
            <div className="tarot-footer"><span>Whatever comes next, make room for what matters <b>✧</b></span><button className="button-outline" onClick={() => setView('journey')}><ArrowLeft size={14} /> Back to the months</button></div>
          </div>}
        </main>
      </div>

      {nicknameOpen && <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setNicknameOpen(false) }}><section className="nickname-modal"><button className="modal-close" onClick={() => setNicknameOpen(false)} aria-label="Close"><X size={17} /></button><span className="modal-spark">✳</span><h2>Your little corner</h2><p>Pick the name and color that feel like you.</p><input maxLength={18} value={player?.name ?? ''} onChange={event => commit(previous => ({ ...previous, players: { ...previous.players, [playerId]: { ...previous.players[playerId], name: event.target.value } } }))} placeholder="A name you love" /><div className="color-options">{[{ color: '#F6D6E0', label: 'Tài Ngân' }, { color: '#6BA8D8', label: 'Huy Hoàng' }, { color: '#E2A8B9', label: 'Coral' }, { color: '#73B8A5', label: 'Mint' }].map(option => <button key={option.color} title={option.label} className={player?.color === option.color ? 'selected' : ''} style={{ background: option.color }} onClick={() => commit(previous => ({ ...previous, players: { ...previous.players, [playerId]: { ...previous.players[playerId], color: option.color } } }))} />)}</div><button className="button-primary modal-done" onClick={() => setNicknameOpen(false)}>That’s me <Check size={15} /></button></section></div>}
      {pasteTargetOpen && pendingImage && <div className="modal-scrim paste-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setPasteTargetOpen(false) }}><section className="paste-modal"><button className="modal-close" onClick={() => setPasteTargetOpen(false)} aria-label="Close"><X size={17} /></button><span className="section-label">A LITTLE SOMETHING TO KEEP</span><h2>Where should this memory go?</h2><div className="paste-preview"><img src={pendingImage.dataUrl} alt="Preview of your selected memory" /><span>{pendingImage.name || 'Pasted image'}</span></div><div className="paste-options"><button onClick={() => void attachImage('photo')}><ImagePlus size={17} /><b>Month photo</b><small>Pin it to this chapter</small></button><button onClick={() => void attachImage('sticker')}><Star size={17} /><b>Little sticker</b><small>Place it on the canvas</small></button><button onClick={() => void attachImage('tag')}><Bookmark size={17} /><b>Tag memory</b><small>Add it to a feeling</small></button></div><div className="frame-select"><span>If you make a sticker:</span>{(['polaroid', 'circle', 'tape'] as const).map(frame => <button key={frame} className={stickerFrame === frame ? 'selected' : ''} onClick={() => setStickerFrame(frame)}>{frame === 'tape' ? 'Washi crop' : frame}</button>)}</div><div className="tag-select">For your tag: <select value={tagTarget} onChange={event => setTagTarget(event.target.value as MoodTag)}>{moodTags.map(tag => <option key={tag}>{tag}</option>)}</select></div><button className="text-button paste-cancel" onClick={() => { setPendingImage(null); setPasteTargetOpen(false) }}>Maybe later</button></section></div>}
      {notice && <div className="notice-toast" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14} /></button></div>}
    </div>
  )
}

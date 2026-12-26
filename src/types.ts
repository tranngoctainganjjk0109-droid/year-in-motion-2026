export type Category = 'work_projects' | 'everyday_life' | 'fun_picks'
export type MoodTag = 'Milestone' | 'Busy' | 'Cozy' | 'Plot Twist' | 'Recharge' | 'Joyful'

export interface Question { id: string; category: Category; question: string; hint: string }
export interface DrawnCard { id: string; question: string; hint?: string; category: Category; note: string; notes?: Record<string, string> }
export interface Score { career: number | null; life: number | null; submitted: boolean; updatedAt: string }
export interface Photo { id: string; url: string; name: string }
export interface MonthData {
  unlocked: boolean
  locked: boolean
  cards: DrawnCard[]
  rerolls: number
  scores: Record<string, Score>
  blindMode?: boolean
  notes: Record<string, string>
  tags: MoodTag[]
  photos: Photo[]
  tagPhotos?: Partial<Record<MoodTag, Photo>>
}
export interface Sticker {
  id: string; kind: string; x: number; y: number; scale: number; rotation: number;
  ownerId: string; monthIndex: number; image?: string; frame?: 'polaroid' | 'circle' | 'tape'
}
export interface Player { id: string; name: string; color: string; online?: boolean; month?: number }
export interface TarotState { cards: Record<string, number>; board: { keep: string; drop: string; try: string } }
export interface RoomState {
  players: Record<string, Player>
  months: Record<number, MonthData>
  stickers: Sticker[]
  tarot: TarotState
  usedQuestionIds: string[]
}
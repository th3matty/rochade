import type { CardState, ReviewLog } from './scheduler'

/**
 * Training without a connection: a copy of the cards that are or will soon be due is kept in the
 * browser, and every review goes into an outbox first and is sent from there. The pure functions
 * work on plain values; the storage functions read and write this browser's localStorage.
 */

/** What the copy needs of a card: its id, what it shows, and its schedule. */
export type StoredCard = CardState & { id: string; kind: string; ref_id: string; fen: string; answer: string; lead_fen: string | null; lead_uci: string | null } & CardOrigin

/** Where a card from a game came from; kept with the copy so that training can say it without a connection. */
export type CardOrigin = {
  /** The move that was played instead of the answer. */
  played?: string | null
  /** Other moves that are accepted as the answer. */
  also?: string[] | null
  /** The game in the library the card was made from. */
  game_id?: string | null
  online_game_id?: string | null
  /** The fetched game the card was made from: its site, its page there, and when it was played. */
  game?: { site: 'chesscom' | 'lichess'; url: string; at: string } | null
}

/** A review that has been made but not yet confirmed by the server. `id` becomes the id of the log entry, so sending it twice stores it once. */
export type OutboxEntry = { id: string; card_id: string; state: CardState; log: ReviewLog }

/** The cards that are due at `now`, oldest first, at most `limit`. */
export function dueCards<Card extends { due: string }>(cards: Card[], now: Date, limit: number): Card[] {
  const time = now.getTime()
  return cards
    .filter((card) => new Date(card.due).getTime() <= time)
    .sort((a, b) => new Date(a.due).getTime() - new Date(b.due).getTime())
    .slice(0, limit)
}

/**
 * Cards as they stand once the outbox is applied: the server's copy does not know the reviews
 * still waiting to be sent, so their schedule is laid over it. Later entries win.
 */
export function withPending<Card extends CardState & { id: string }>(cards: Card[], outbox: OutboxEntry[]): Card[] {
  if (outbox.length === 0) return cards
  const latest = new Map(outbox.map((entry) => [entry.card_id, entry.state]))
  return cards.map((card) => (latest.has(card.id) ? { ...card, ...latest.get(card.id)! } : card))
}

/** When the next card that is not yet due becomes due, as an ISO time; null when none of the cards lies ahead. */
export function nextDue(cards: { due: string }[], now: Date): string | null {
  const time = now.getTime()
  let next: string | null = null
  for (const card of cards) {
    const due = new Date(card.due).getTime()
    if (due > time && (next === null || due < new Date(next).getTime())) next = card.due
  }
  return next
}

/** How many of the cards are due at `now`, by what they were made from. */
export function dueByKind(cards: { due: string; kind: string }[], now: Date): Record<'repertoire' | 'exercise' | 'game', number> {
  const counts = { repertoire: 0, exercise: 0, game: 0 }
  for (const card of dueCards(cards, now, Number.POSITIVE_INFINITY)) {
    if (card.kind in counts) counts[card.kind as keyof typeof counts] += 1
  }
  return counts
}

// --- storage ---

const cardsKey = (userId: string) => `rochade.cards.${userId}`
const outboxKey = (userId: string) => `rochade.outbox.${userId}`

function readList<Item>(key: string): Item[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? (value as Item[]) : []
  } catch {
    return []
  }
}

/** Null when this browser has never stored the cards of this account. */
export function readStoredCards(userId: string): StoredCard[] | null {
  return localStorage.getItem(cardsKey(userId)) === null ? null : readList<StoredCard>(cardsKey(userId))
}

export function storeCards(userId: string, cards: StoredCard[]): void {
  try {
    localStorage.setItem(cardsKey(userId), JSON.stringify(cards))
  } catch {
    // Storage is full or switched off: training still works with a connection.
  }
}

export function readOutbox(userId: string): OutboxEntry[] {
  return readList<OutboxEntry>(outboxKey(userId))
}

const listeners = new Set<() => void>()

/** Lets the page follow the outbox, e.g. to say how many reviews wait to be sent. */
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function writeOutbox(userId: string, entries: OutboxEntry[]): void {
  localStorage.setItem(outboxKey(userId), JSON.stringify(entries))
  for (const listener of listeners) listener()
}

/** The account whose session this browser holds, read without the network. Null when signed out. */
export function storedUserId(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null
  try {
    // The key the Supabase client itself uses for the session.
    const key = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
    const session = JSON.parse(localStorage.getItem(key) ?? 'null') as { user?: { id?: unknown } } | null
    return typeof session?.user?.id === 'string' ? session.user.id : null
  } catch {
    return null
  }
}

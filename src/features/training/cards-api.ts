import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { requireSupabase } from '@/lib/supabase'
import { dueByKind, dueCards, nextDue, readOutbox, readStoredCards, storeCards, storedUserId, subscribeOutbox, withPending, writeOutbox, type CardOrigin, type OutboxEntry, type StoredCard } from './offline-cards'
import { newCardState, review, type CardState, type Rating } from './scheduler'

/** The cards and review_logs tables. */

export type CardKind = 'repertoire' | 'exercise' | 'game'

export type Card = CardState & {
  id: string
  /** What the card was made from. */
  kind: CardKind
  ref_id: string
  /** The position to solve. */
  fen: string
  /** The move that solves it, in SAN. */
  answer: string
  /** The position before the opponent's last move, and that move in UCI. */
  lead_fen: string | null
  lead_uci: string | null
} & CardOrigin

/**
 * `game_id` is set for a card made from a mistake in a library game, so the card goes when the
 * game does. `online_game_id` is the line of a fetched game the card came from.
 */
export type NewCard = Pick<Card, 'ref_id' | 'fen' | 'answer' | 'lead_fen' | 'lead_uci'> & { game_id?: string; online_game_id?: string; /** The move played instead of the answer, for a card from a game. */ played?: string; /** Other moves about as good as the answer. */ also?: string[] }

const CARD_COLUMNS =
  'id, kind, ref_id, fen, answer, lead_fen, lead_uci, due, stability, difficulty, scheduled_days, learning_steps, state, reps, lapses, last_review'
/** The answers of a database that does not have a column yet: PostgREST's and Postgres' own. */
const NO_COLUMN = new Set(['PGRST204', '42703'])
/** Where a card from a game came from. */
const ORIGIN_COLUMNS = 'played, also, game_id, online_game_id'
/** False once the database has said that it does not have these columns. */
let originKnown = true
// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000
/** More than one sitting needs; the rest is due again when the page is opened next. */
export const SESSION_SIZE = 200

async function learnedRefs(): Promise<Set<string>> {
  const refs = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('cards')
      .select('ref_id')
      .eq('kind', 'repertoire')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const row of data as { ref_id: string }[]) refs.add(row.ref_id)
    if (data.length < PAGE) return refs
  }
}

/** Ids of the repertoire moves that already have a card. */
export function useLearnedRefs() {
  return useQuery({ queryKey: ['cards', 'refs'], queryFn: learnedRefs })
}

/** Adds new cards, due at once, and returns how many were new. A card that already exists keeps its schedule. */
export async function insertCards(kind: CardKind, cards: NewCard[]): Promise<number> {
  if (cards.length === 0) return 0
  const now = new Date()
  const rows = cards.map((card) => ({ kind, ...card, ...newCardState(now) }))
  // Cards of one request differ in what they carry (one has other good moves, the next has none).
  // A field a card leaves out takes the column's default; null would be refused where the column
  // does not allow it, and the whole request with it.
  const upsert = (list: object[]) => requireSupabase().from('cards').upsert(list, { onConflict: 'user_id,kind,ref_id', ignoreDuplicates: true, defaultToNull: false }).select('id')
  let { data, error } = await upsert(rows)
  // A database that cannot keep the move that was played or the other good moves yet takes the cards without them.
  if (error && NO_COLUMN.has(error.code) && rows.some((row) => row.played !== undefined || row.also !== undefined)) ({ data, error } = await upsert(rows.map(({ played: _played, also: _also, ...row }) => row)))
  if (error) throw error
  return data!.length
}

/**
 * A card by its id, for training it whether it is due or not, followed by the other cards of
 * the same fetched game, so that the session goes on through the game. Each says whether it is
 * due. Empty when the card is gone.
 */
export async function fetchCardWithGame(id: string): Promise<{ card: Card; due: boolean }[]> {
  const one = await requireSupabase().from('cards').select('*').eq('id', id).maybeSingle()
  if (one.error) throw one.error
  if (!one.data) return []
  let rows = [one.data as Record<string, unknown>]
  if (typeof rows[0].online_game_id === 'string') {
    const all = await requireSupabase().from('cards').select('*').eq('online_game_id', rows[0].online_game_id).order('id')
    if (all.error) throw all.error
    // In the order the game line shows them, starting with the card asked for.
    const others = all.data as Record<string, unknown>[]
    const at = others.findIndex((row) => row.id === id)
    if (at >= 0) rows = [...others.slice(at), ...others.slice(0, at)]
  }
  const now = Date.now()
  // Only what training needs: the rest of the row must not travel back with the schedule.
  const keys = `${CARD_COLUMNS}, ${ORIGIN_COLUMNS}`.split(', ')
  return rows.map((row) => {
    const card = Object.fromEntries(keys.filter((key) => key in row).map((key) => [key, row[key]])) as unknown as Card
    return { card, due: new Date(card.due).getTime() <= now }
  })
}

/** Removes one card; its review history goes with it. */
export async function deleteCard(id: string): Promise<void> {
  const { error } = await requireSupabase().from('cards').delete().eq('id', id)
  if (error) throw error
}

export function useCreateCards(kind: CardKind = 'repertoire') {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (cards: NewCard[]) => insertCards(kind, cards),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cards'] }),
  })
}

/** Cards due within this many days are copied to the browser, so training works for that long without a connection. */
const OFFLINE_DAYS = 14
const OFFLINE_LIMIT = 3000
/** How long the server may take before the copy in the browser is used instead, in milliseconds. */
const SERVER_WAIT = 4000

/** The signed-in account, also without a connection. */
async function currentUser(): Promise<string | null> {
  // The stored session answers at once; the client would first try to renew one that has run out.
  const stored = storedUserId(import.meta.env.VITE_SUPABASE_URL as string | undefined)
  if (stored) return stored
  const { data } = await requireSupabase().auth.getSession()
  return data.session?.user.id ?? null
}

/** A request that never reached the server, as opposed to one the server refused. */
function isNetworkError(error: { code?: string } | null): boolean {
  return error !== null && !error.code
}

/**
 * Sends the reviews that wait in the outbox, oldest first. Stops at the first one that cannot
 * be reached over the network and keeps it and the rest for the next try. A review the server
 * refuses (its card is gone) is dropped: it can never be stored. Returns how many were sent.
 */
export async function flushOutbox(userId: string): Promise<number> {
  const supabase = requireSupabase()
  let sent = 0
  for (;;) {
    const [entry, ...rest] = readOutbox(userId)
    if (!entry) return sent
    const updated = await supabase.from('cards').update(entry.state).eq('id', entry.card_id)
    if (isNetworkError(updated.error)) return sent
    // The log carries its own id, so a review that is sent twice is stored once.
    const logged = updated.error ? updated : await supabase.from('review_logs').upsert({ id: entry.id, card_id: entry.card_id, ...entry.log }, { onConflict: 'id', ignoreDuplicates: true })
    if (isNetworkError(logged.error)) return sent
    writeOutbox(userId, rest)
    if (!logged.error) sent += 1
  }
}

/** The cards that are or will soon be due, fetched and copied to the browser; null without a connection. */
async function refreshStoredCards(userId: string): Promise<StoredCard[] | null> {
  const until = new Date(Date.now() + OFFLINE_DAYS * 86_400_000).toISOString()
  const cards: StoredCard[] = []
  for (let from = 0; from < OFFLINE_LIMIT; from += PAGE) {
    const page = (columns: string) => requireSupabase().from('cards').select(columns).lte('due', until).order('due').order('id').range(from, from + PAGE - 1)
    let { data, error } = await page(originKnown ? `${CARD_COLUMNS}, ${ORIGIN_COLUMNS}` : CARD_COLUMNS)
    // A database that does not keep where a card came from yet gives the cards without it.
    if (error && originKnown && NO_COLUMN.has(error.code)) {
      originKnown = false
      ;({ data, error } = await page(CARD_COLUMNS))
    }
    if (isNetworkError(error)) return null
    if (error) throw error
    cards.push(...(data as unknown as StoredCard[]))
    if (data!.length < PAGE) break
  }
  const lines = cards.some((card) => card.online_game_id) ? await fetchedGames() : new Map<string, NonNullable<StoredCard['game']>>()
  const withGames = cards.map((card) => (card.online_game_id && lines.has(card.online_game_id) ? { ...card, game: lines.get(card.online_game_id) } : card))
  storeCards(userId, withGames)
  return withGames
}

/** The fetched games by the id of their line. Without them training only lacks the link to the game. */
async function fetchedGames(): Promise<Map<string, NonNullable<StoredCard['game']>>> {
  const { data, error } = await requireSupabase().from('online_games').select('id, site:source, url, at:played_at').limit(1000)
  if (error) return new Map()
  return new Map((data as unknown as ({ id: string } & NonNullable<StoredCard['game']>)[]).map(({ id, ...game }) => [id, game]))
}

/**
 * The cards as they stand now: from the server when it can be reached, otherwise from the copy
 * in this browser. Reviews still waiting to be sent are laid over either. Throws when there is
 * neither a connection nor a copy.
 */
async function loadCards(): Promise<{ cards: StoredCard[]; offline: boolean }> {
  const userId = await currentUser()
  if (!userId) throw new Error('Not signed in')
  const stored = readStoredCards(userId)
  if (navigator.onLine) {
    const online = (async () => {
      await flushOutbox(userId)
      return refreshStoredCards(userId)
    })()
    // A browser can report a connection that carries nothing. With a copy at hand, the server
    // gets a few seconds; after that the copy answers and the server's answer updates it later.
    const fresh = stored ? await Promise.race([online, new Promise<null>((resolve) => setTimeout(() => resolve(null), SERVER_WAIT))]) : await online
    if (fresh) return { cards: withPending(fresh, readOutbox(userId)), offline: false }
  }
  if (!stored) throw new Error('No connection, and no cards are stored in this browser yet')
  return { cards: withPending(stored, readOutbox(userId)), offline: true }
}

export type DueCards = {
  /** Every card that is due, oldest first; a session takes the first `SESSION_SIZE` of its kind. */
  cards: Card[]
  /** True when the cards come from the copy in this browser. */
  offline: boolean
  /** When the next card becomes due, if one does within the days the browser keeps a copy of. */
  next: string | null
  /** Whether the account has any card at all; null when that cannot be told without a connection. */
  hasCards: boolean | null
}

/** Whether the account has a card that the loaded ones do not show: one due further ahead. */
async function hasAnyCard(): Promise<boolean | null> {
  const { count, error } = await requireSupabase().from('cards').select('id', { count: 'exact', head: true })
  return error || count === null ? null : count > 0
}

/** The cards that are due now, oldest first, and what lies ahead when none is. */
export function useDueCards() {
  return useQuery({
    queryKey: ['cards', 'due'],
    queryFn: async (): Promise<DueCards> => {
      const { cards, offline } = await loadCards()
      const now = new Date()
      const hasCards = cards.length > 0 ? true : offline ? null : await hasAnyCard()
      return { cards: dueCards(cards, now, Number.POSITIVE_INFINITY) as Card[], offline, next: nextDue(cards, now), hasCards }
    },
    // Runs without a connection too: the copy in the browser answers then.
    networkMode: 'always',
    retry: false,
    // A training session works on the cards it started with.
    staleTime: Infinity,
    gcTime: 0,
  })
}

export function useDueCount() {
  return useQuery({
    queryKey: ['cards', 'count'],
    queryFn: async () => {
      const { count, error } = await requireSupabase()
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .lte('due', new Date().toISOString())
      if (error) throw error
      return count ?? 0
    },
  })
}

/**
 * Reschedules a card after a review. The review goes into the outbox first and is sent from
 * there, so it is kept when there is no connection and sent when there is one again.
 */
export function useReviewCard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ card, rating }: { card: Card; rating: Rating }) => {
      const userId = await currentUser()
      if (!userId) throw new Error('Not signed in')
      const { id, kind: _kind, ref_id: _ref, fen: _fen, answer: _answer, lead_fen: _leadFen, lead_uci: _leadUci, played: _played, also: _also, game_id: _gameId, online_game_id: _lineId, game: _game, ...state } = card
      const next = review(state, rating, new Date())
      const entry: OutboxEntry = { id: crypto.randomUUID(), card_id: id, state: next.card, log: next.log }
      writeOutbox(userId, [...readOutbox(userId), entry])
      const stored = readStoredCards(userId)
      if (stored) storeCards(userId, withPending(stored, [entry]))
      if (navigator.onLine) await flushOutbox(userId)
    },
    // Runs without a connection too: the outbox holds the review.
    networkMode: 'always',
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cards', 'count'] }),
  })
}

/** How many reviews wait in this browser to be sent. */
export function useOutboxCount(): number {
  const userId = storedUserId(import.meta.env.VITE_SUPABASE_URL as string | undefined)
  return useSyncExternalStore(subscribeOutbox, () => (userId ? readOutbox(userId).length : 0))
}

/** Sends waiting reviews when the app starts and whenever the connection comes back. Mount once. */
export function useOutboxSync(): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    let running = false
    async function sync() {
      if (running || !navigator.onLine) return
      running = true
      try {
        const userId = await currentUser()
        if (userId && readOutbox(userId).length > 0 && (await flushOutbox(userId)) > 0) await queryClient.invalidateQueries({ queryKey: ['cards'] })
      } finally {
        running = false
      }
    }
    void sync()
    const onOnline = () => void sync()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [queryClient])
}

export type DueByKind = Record<CardKind, number>

/** How many cards are due now, by what they were made from. Without a connection the copy in this browser is counted. */
export function useDueByKind() {
  return useQuery({
    queryKey: ['cards', 'count', 'kinds'],
    queryFn: async (): Promise<DueByKind> => dueByKind((await loadCards()).cards, new Date()),
    networkMode: 'always',
    retry: false,
    // Counted afresh at every visit: a number from before the last training session is not shown.
    gcTime: 0,
  })
}

/**
 * When each learned repertoire move is due, by the id of the move. Under the key of the counts,
 * so a review brings it up to date; counted afresh at every visit like them.
 */
export function useRepertoireDues() {
  return useQuery({
    queryKey: ['cards', 'count', 'repertoire-dues'],
    queryFn: async () => {
      const dues = new Map<string, string>()
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await requireSupabase().from('cards').select('ref_id, due').eq('kind', 'repertoire').order('id').range(from, from + PAGE - 1)
        if (error) throw error
        for (const row of data as { ref_id: string; due: string }[]) dues.set(row.ref_id, row.due)
        if (data.length < PAGE) return dues
      }
    },
    gcTime: 0,
  })
}

/** The cards made from one game's mistakes, as the ids of the moves they stand for. */
export function useGameCardRefs(gameId: string | undefined) {
  return useQuery({
    queryKey: ['cards', 'game', gameId],
    enabled: gameId !== undefined,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('cards').select('ref_id').eq('kind', 'game').eq('game_id', gameId!)
      if (error) throw error
      return new Set((data as { ref_id: string }[]).map((row) => row.ref_id))
    },
  })
}

/** The times of the reviews of the last `days` days, as ISO strings, oldest first. */
export function useReviewTimes(days: number) {
  return useQuery({
    queryKey: ['cards', 'reviews', days],
    queryFn: async () => {
      const since = new Date(Date.now() - days * 86_400_000).toISOString()
      const times: string[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await requireSupabase()
          .from('review_logs')
          .select('reviewed_at')
          .gte('reviewed_at', since)
          .order('reviewed_at')
          .order('id')
          .range(from, from + PAGE - 1)
        if (error) throw error
        for (const row of data as { reviewed_at: string }[]) times.push(row.reviewed_at)
        if (data.length < PAGE) return times
      }
    },
  })
}

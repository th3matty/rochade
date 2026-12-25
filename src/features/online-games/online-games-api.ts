import { useQuery } from '@tanstack/react-query'
import { insertCards, type NewCard } from '@/features/training/cards-api'
import { requireSupabase } from '@/lib/supabase'
import type { OnlineGame } from './chesscom'
import type { OwnMarks } from './game-cards'
import { MOST_GAME_CARDS, roomForCards, type HeldCard } from './limits'

/** The lines of the games fetched from Chess.com and Lichess: listing them, adding new ones, recording a review. */

/** What a review found in the own moves, and how many new cards came of it. Null for a game its site no longer returns. */
export type ReviewOutcome = (OwnMarks & { cards: number }) | null

export type OnlineGameLine = Omit<OnlineGame, 'player'> & {
  id: string
  /** Null for a game fetched before the name was kept with it. */
  player: string | null
  /** Null while the game waits for its review; undefined where the database cannot record reviews yet. */
  reviewedAt?: string | null
  inaccuracies?: number | null
  mistakes?: number | null
  blunders?: number | null
  cards?: number | null
}

export const ONLINE_GAMES_KEY = ['online-games']

const LINE_COLUMNS = 'id, source, url, playedAt:played_at, timeClass:time_class, timeControl:time_control, result, eco, opening, myColor:my_color'
const REVIEW_COLUMNS = 'player, reviewedAt:reviewed_at, inaccuracies, mistakes, blunders, cards'
// More lines than an account may hold (the limit is 500), and what Supabase returns at most.
const MOST = 1000
const INSERT_BATCH = 200
/** The answers of a database that does not have the table yet: PostgREST's and Postgres' own. */
const NO_TABLE = new Set(['PGRST205', '42P01'])
/** The same for a column. */
const NO_COLUMN = new Set(['PGRST204', '42703'])

export async function listOnlineGames(): Promise<OnlineGameLine[]> {
  const list = (columns: string) => requireSupabase().from('online_games').select(columns).order('played_at', { ascending: false }).order('id').limit(MOST)
  let { data, error } = await list(`${LINE_COLUMNS}, ${REVIEW_COLUMNS}`)
  // Before the migration for reviews is applied the lines are listed without them.
  if (error && NO_COLUMN.has(error.code)) ({ data, error } = await list(LINE_COLUMNS))
  // Before the table's migration is applied the list is empty rather than an error.
  if (error && NO_TABLE.has(error.code)) return []
  if (error) throw error
  return data as unknown as OnlineGameLine[]
}

export function useOnlineGames() {
  return useQuery({ queryKey: ONLINE_GAMES_KEY, queryFn: listOnlineGames })
}

/** Stores the lines that are new and returns them; a game already there is left as it is. */
export async function addOnlineGames(games: OnlineGame[]): Promise<{ id: string; url: string }[]> {
  const added: { id: string; url: string }[] = []
  let withPlayer = true
  for (let from = 0; from < games.length; from += INSERT_BATCH) {
    const rows = () =>
      games.slice(from, from + INSERT_BATCH).map((game) => ({
        source: game.source,
        url: game.url,
        played_at: game.playedAt,
        time_class: game.timeClass,
        time_control: game.timeControl,
        result: game.result,
        eco: game.eco,
        opening: game.opening,
        my_color: game.myColor,
        ...(withPlayer ? { player: game.player } : {}),
      }))
    const insert = () => requireSupabase().from('online_games').upsert(rows(), { onConflict: 'user_id,source,url', ignoreDuplicates: true }).select('id, url')
    let { data, error } = await insert()
    // A database without the column for the name takes the lines without it.
    if (error && withPlayer && NO_COLUMN.has(error.code)) {
      withPlayer = false
      ;({ data, error } = await insert())
    }
    if (error) throw error
    added.push(...data!)
  }
  return added
}

/** Records that a game is reviewed and what was found. Returns the fields as the list holds them. */
export async function saveReview(id: string, outcome: ReviewOutcome): Promise<Pick<OnlineGameLine, 'reviewedAt' | 'inaccuracies' | 'mistakes' | 'blunders' | 'cards'>> {
  const fields = { inaccuracies: outcome?.inaccuracies ?? null, mistakes: outcome?.mistakes ?? null, blunders: outcome?.blunders ?? null, cards: outcome?.cards ?? null }
  const reviewedAt = new Date().toISOString()
  const { error } = await requireSupabase().from('online_games').update({ reviewed_at: reviewedAt, ...fields }).eq('id', id)
  if (error) throw error
  return { reviewedAt, ...fields }
}

/** How many ids one request names; an address must stay short enough for the server. */
const ID_BATCH = 100

function batches(ids: string[]): string[][] {
  return Array.from({ length: Math.ceil(ids.length / ID_BATCH) }, (_, index) => ids.slice(index * ID_BATCH, (index + 1) * ID_BATCH))
}

/** How many cards came from the given game lines. */
export async function countGameCards(ids: string[]): Promise<number> {
  let cards = 0
  for (const batch of batches(ids)) {
    const { count, error } = await requireSupabase().from('cards').select('id', { count: 'exact', head: true }).in('online_game_id', batch)
    if (error) throw error
    cards += count ?? 0
  }
  return cards
}

/**
 * Removes game lines together with the cards made from them; the review history of a card goes
 * with the card. Cards first, so that a removal that is cut short can simply be run again.
 * Returns how many cards went.
 */
export async function removeOnlineGames(ids: string[]): Promise<number> {
  let cards = 0
  for (const batch of batches(ids)) {
    const removed = await requireSupabase().from('cards').delete().in('online_game_id', batch).select('id')
    if (removed.error) throw removed.error
    cards += removed.data.length
    const { error } = await requireSupabase().from('online_games').delete().in('id', batch)
    if (error) throw error
  }
  return cards
}

/**
 * Removes game lines and nothing else: their cards stay and only lose the link to the game
 * (the database clears it). For the lines the limit pushes out.
 */
export async function dropOnlineGames(ids: string[]): Promise<void> {
  for (const batch of batches(ids)) {
    const { error } = await requireSupabase().from('online_games').delete().in('id', batch)
    if (error) throw error
  }
}

/** The cards that came from online games: made from a game, but not from one in the library. */
const onlineCards = (columns: string, options?: { count: 'exact'; head: true }) => requireSupabase().from('cards').select(columns, options).eq('kind', 'game').is('game_id', null)

/** How many cards from online games the account holds. */
export async function countOnlineCards(): Promise<number> {
  const { count, error } = await onlineCards('id', { count: 'exact', head: true })
  if (error) throw error
  return count ?? 0
}

export const ONLINE_CARD_COUNT_KEY = ['cards', 'count', 'online']

export function useOnlineCardCount() {
  return useQuery({ queryKey: ONLINE_CARD_COUNT_KEY, queryFn: countOnlineCards })
}

type HeldRow = HeldCard & { ref_id: string; online_game_id: string | null }

async function heldOnlineCards(): Promise<HeldRow[]> {
  const held: HeldRow[] = []
  for (let from = 0; ; from += MOST) {
    const { data, error } = await onlineCards('id, ref_id, reps, scheduled_days, due, online_game_id').order('id').range(from, from + MOST - 1)
    if (error) throw error
    held.push(...(data as unknown as HeldRow[]))
    if (data.length < MOST) return held
  }
}

/** One after the other: two games recorded at the same time would each count the room for itself. */
let turn: Promise<unknown> = Promise.resolve()

/**
 * Adds the cards a fetched game gave, within the limit on cards from online games. When they
 * do not fit, the cards known best are removed first (see `roomForCards`); new cards that still
 * find no room are left out. Returns how many cards were new, and the other game lines that
 * lost cards with the number each has left.
 */
export function addGameCards(cards: NewCard[]): Promise<{ added: number; lines: { id: string; cards: number }[] }> {
  const work = async () => {
    if (cards.length === 0) return { added: 0, lines: [] }
    // Most of the time there is room and one small question settles it.
    if ((await countOnlineCards()) + cards.length <= MOST_GAME_CARDS) return { added: await insertCards('game', cards), lines: [] }
    const held = await heldOnlineCards()
    const known = new Set(held.map((card) => card.ref_id))
    // A position that already has a card needs no room.
    const fresh = cards.filter((card) => !known.has(card.ref_id))
    const { remove, take } = roomForCards(held, fresh.length)
    for (const batch of batches(remove)) {
      const { error } = await requireSupabase().from('cards').delete().in('id', batch)
      if (error) throw error
    }
    // The lines of the removed cards count one card less each.
    const gone = new Set(remove)
    const touched = new Set(held.flatMap((card) => (gone.has(card.id) && card.online_game_id ? [card.online_game_id] : [])))
    const lines = [...touched].map((id) => ({ id, cards: held.filter((card) => card.online_game_id === id && !gone.has(card.id)).length }))
    for (const line of lines) await saveCardCount(line.id, line.cards)
    return { added: await insertCards('game', fresh.slice(0, take)), lines }
  }
  const mine = turn.then(work, work)
  turn = mine.catch(() => undefined)
  return mine
}

/** A card as its game line shows it. `played` is null for a card made before the move was kept. */
export type LineCard = { id: string; fen: string; answer: string; played: string | null; lead_uci: string | null; due: string }

export const lineCardsKey = (id: string) => ['cards', 'line', id]

/** The cards made from one game line. */
export async function listLineCards(id: string): Promise<LineCard[]> {
  const list = (columns: string) => requireSupabase().from('cards').select(columns).eq('online_game_id', id).order('id')
  let { data, error } = await list('id, fen, answer, played, lead_uci, due')
  // Before the migration for the played move is applied the cards are listed without it.
  if (error && NO_COLUMN.has(error.code)) ({ data, error } = await list('id, fen, answer, lead_uci, due'))
  if (error) throw error
  return (data as unknown as LineCard[]).map((card) => ({ ...card, played: card.played ?? null }))
}

/** Sets how many cards a line counts, after one of them was removed. */
export async function saveCardCount(id: string, cards: number): Promise<void> {
  const { error } = await requireSupabase().from('online_games').update({ cards }).eq('id', id)
  if (error) throw error
}

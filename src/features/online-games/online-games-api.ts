import { useQuery } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import type { OnlineGame } from './chesscom'
import type { OwnMarks } from './game-cards'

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

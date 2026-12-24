import { useQuery } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import type { OnlineGame } from './chesscom'

/** The lines of the games fetched from Chess.com and Lichess: listing them and adding new ones. */

export type OnlineGameLine = OnlineGame & { id: string }

export const ONLINE_GAMES_KEY = ['online-games']

const COLUMNS = 'id, source, url, playedAt:played_at, timeClass:time_class, timeControl:time_control, result, eco, opening, myColor:my_color'
// More lines than an account may hold (the limit is 500), and what Supabase returns at most.
const MOST = 1000
const INSERT_BATCH = 200
/** The answers of a database that does not have the table yet: PostgREST's and Postgres' own. */
const NO_TABLE = new Set(['PGRST205', '42P01'])

async function listOnlineGames(): Promise<OnlineGameLine[]> {
  const { data, error } = await requireSupabase().from('online_games').select(COLUMNS).order('played_at', { ascending: false }).order('id').limit(MOST)
  // Before the table's migration is applied the list is empty rather than an error.
  if (error && NO_TABLE.has(error.code)) return []
  if (error) throw error
  return data as unknown as OnlineGameLine[]
}

export function useOnlineGames() {
  return useQuery({ queryKey: ONLINE_GAMES_KEY, queryFn: listOnlineGames })
}

/** Stores the lines that are new and returns how many; a game already there is left as it is. */
export async function addOnlineGames(games: OnlineGame[]): Promise<number> {
  let added = 0
  for (let from = 0; from < games.length; from += INSERT_BATCH) {
    const rows = games.slice(from, from + INSERT_BATCH).map((game) => ({
      source: game.source,
      url: game.url,
      played_at: game.playedAt,
      time_class: game.timeClass,
      time_control: game.timeControl,
      result: game.result,
      eco: game.eco,
      opening: game.opening,
      my_color: game.myColor,
    }))
    const { data, error } = await requireSupabase().from('online_games').upsert(rows, { onConflict: 'user_id,source,url', ignoreDuplicates: true }).select('id')
    if (error) throw error
    added += data.length
  }
  return added
}

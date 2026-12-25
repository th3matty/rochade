import { useQuery } from '@tanstack/react-query'
import type { Site } from '@/features/online-games/chesscom'
import { requireSupabase } from '@/lib/supabase'
import { readEvals, type Evals } from './ground'
import { unpackReport, type Report, type StoredReport } from './report'

/** The opening_reports table: one summary per account, replaced when the report is built again. */

export type OpeningReport = {
  report: Report
  /** A position reached less often than this was left out. */
  least: number
  /** How many games of each site were counted. */
  games: Record<Site, number>
  builtAt: string
  /** What the engine found so far; null while the database cannot keep evaluations yet. */
  evals: Evals | null
  /** The account the report belongs to, to address its row. */
  owner: string
}

export const OPENING_REPORT_KEY = ['opening-report']

/** The answers of a database that does not have the table yet: PostgREST's and Postgres' own. */
const NO_TABLE = new Set(['PGRST205', '42P01'])
const NO_COLUMN = new Set(['PGRST204', '42703'])
const COLUMNS = 'owner:user_id, white, black, least, chesscom:chesscom_games, lichess:lichess_games, builtAt:built_at'

/** The report of the account; null when none is built yet, `false` when the database cannot keep one yet. */
export async function loadReport(): Promise<OpeningReport | null | false> {
  const read = (columns: string) => requireSupabase().from('opening_reports').select(columns).maybeSingle()
  let { data, error } = await read(`${COLUMNS}, evals`)
  // A database that cannot keep evaluations yet gives the report without them.
  const plain = error !== null && NO_COLUMN.has(error.code)
  if (plain) ({ data, error } = await read(COLUMNS))
  if (error && NO_TABLE.has(error.code)) return false
  if (error) throw error
  if (!data) return null
  const row = data as unknown as { owner: string; white: unknown; black: unknown; least: number; chesscom: number; lichess: number; builtAt: string; evals?: unknown }
  return { report: unpackReport(row), least: row.least, games: { chesscom: row.chesscom, lichess: row.lichess }, builtAt: row.builtAt, evals: plain ? null : readEvals(row.evals), owner: row.owner }
}

export function useOpeningReport() {
  return useQuery({ queryKey: OPENING_REPORT_KEY, queryFn: loadReport, staleTime: Infinity })
}

/** Stores the report in place of the one before. */
export async function saveReport(stored: StoredReport, least: number, games: Record<Site, number>): Promise<void> {
  const { error } = await requireSupabase()
    .from('opening_reports')
    .upsert({ white: stored.white, black: stored.black, least, chesscom_games: games.chesscom, lichess_games: games.lichess, built_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw error
}

/** Stores the evaluations in place of those before; the report itself stays as it is. */
export async function saveEvals(owner: string, evals: Evals): Promise<void> {
  const { error } = await requireSupabase().from('opening_reports').update({ evals }).eq('user_id', owner)
  if (error) throw error
}

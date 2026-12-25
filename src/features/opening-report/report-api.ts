import { useQuery } from '@tanstack/react-query'
import type { Site } from '@/features/online-games/chesscom'
import { requireSupabase } from '@/lib/supabase'
import { unpackReport, type Report, type StoredReport } from './report'

/** The opening_reports table: one summary per account, replaced when the report is built again. */

export type OpeningReport = {
  report: Report
  /** A position reached less often than this was left out. */
  least: number
  /** How many games of each site were counted. */
  games: Record<Site, number>
  builtAt: string
}

export const OPENING_REPORT_KEY = ['opening-report']

/** The answers of a database that does not have the table yet: PostgREST's and Postgres' own. */
const NO_TABLE = new Set(['PGRST205', '42P01'])

/** The report of the account; null when none is built yet, `false` when the database cannot keep one yet. */
export async function loadReport(): Promise<OpeningReport | null | false> {
  const { data, error } = await requireSupabase().from('opening_reports').select('white, black, least, chesscom:chesscom_games, lichess:lichess_games, builtAt:built_at').maybeSingle()
  if (error && NO_TABLE.has(error.code)) return false
  if (error) throw error
  if (!data) return null
  const row = data as unknown as { white: unknown; black: unknown; least: number; chesscom: number; lichess: number; builtAt: string }
  return { report: unpackReport(row), least: row.least, games: { chesscom: row.chesscom, lichess: row.lichess }, builtAt: row.builtAt }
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

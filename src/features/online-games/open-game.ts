import { useQuery } from '@tanstack/react-query'
import { readAccountText } from '@/features/account/account-sync'
import type { PlyEval } from '@/features/analysis/review'
import { fetchGamePgn, type MonthCache } from './chesscom'
import { fetchLichessEvals, fetchLichessPgn } from './lichess'
import { useOnlineGames, type OnlineGameLine } from './online-games-api'

/**
 * A fetched game opened in the viewer. Its moves are not stored, so they are read again from
 * its site; a Lichess game brings the site's analysis along where it has one.
 */

/** The PGN of a game, read again from its site; null when the site no longer returns it. */
export async function readOnlinePgn(game: OnlineGameLine, months: MonthCache): Promise<string | null> {
  if (game.source === 'lichess') return fetchLichessPgn(game.url)
  const player = game.player ?? readAccountText('chesscom')
  return player ? fetchGamePgn(player, game, months) : null
}

export type OpenedGame = { line: OnlineGameLine; pgn: string; evals: PlyEval[] | null }

async function open(line: OnlineGameLine): Promise<OpenedGame | null> {
  const pgn = await readOnlinePgn(line, new Map())
  if (!pgn) return null
  // Without the analysis the game still opens; it can be reviewed here.
  const evals = line.source === 'lichess' ? await fetchLichessEvals(line.url).catch(() => null) : null
  return { line, pgn, evals }
}

/**
 * The fetched game with the line `id`. `status` says how far it is: 'gone' when its site no
 * longer returns it, 'unknown' when there is no such line.
 */
export function useOpenedGame(id: string | undefined): { status: 'off' | 'loading' | 'ready' | 'gone' | 'unknown' | 'failed'; game: OpenedGame | null; line: OnlineGameLine | null } {
  const lines = useOnlineGames()
  const line = id === undefined ? null : (lines.data?.find((item) => item.id === id) ?? null)
  const opened = useQuery({
    // Not under the key of the lines: a change to them must not read the game again.
    queryKey: ['opened-game', id],
    queryFn: () => open(line!),
    enabled: line !== null,
    // What a site returns for a finished game does not change while the app is open.
    staleTime: Infinity,
    retry: false,
  })
  if (id === undefined) return { status: 'off', game: null, line: null }
  if (lines.isError || opened.isError) return { status: 'failed', game: null, line }
  if (lines.isPending) return { status: 'loading', game: null, line }
  if (!line) return { status: 'unknown', game: null, line }
  if (opened.isPending) return { status: 'loading', game: null, line }
  return opened.data ? { status: 'ready', game: opened.data, line } : { status: 'gone', game: null, line }
}

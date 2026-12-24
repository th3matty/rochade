import type { QueryClient } from '@tanstack/react-query'
import { fetchLatestGames, listArchives, TooManyRequests, UnknownPlayer, type FetchChoice, type Range, type Site } from './chesscom'
import { fetchLichessGames, type FetchedGame } from './lichess'
import { addOnlineGames, ONLINE_GAMES_KEY, type OnlineGameLine } from './online-games-api'
import { recordAnalysed } from './review-queue'

/** One fetch from one site: reading the games, storing the lines that are new, and recording the reviews Lichess brings along. */

export type FetchRequest = {
  site: Site
  username: string
  /** Without it the latest games are taken. */
  range?: Range
  /** Chess.com: the player's list of months when it is already known. */
  months?: string[]
}
export type FetchOutcome = { found: number; added: number }
/** `unknown`: the site does not know the name. `busy`: it answered "too many requests". `fetch`: it could not be read. `store`: the games were read but could not be kept. */
export type FetchFailure = 'unknown' | 'busy' | 'fetch' | 'store'
export type FetchResult = { site: Site; outcome?: FetchOutcome; failure?: FetchFailure }

/** Whether blitz games are taken from a site; remembered on this device from one fetch to the next. */
const blitzKey = (site: Site) => `rochade.fetch.blitz.${site}`
export const readBlitz = (site: Site) => localStorage.getItem(blitzKey(site)) === '1'
export const saveBlitz = (site: Site, blitz: boolean) => localStorage.setItem(blitzKey(site), blitz ? '1' : '0')

/** When the newest and the oldest game known from a site ended. The list holds the games newest first. */
export function knownSpan(games: OnlineGameLine[] | undefined, site: Site): { newest?: string; oldest?: string } {
  const known = (games ?? []).filter((game) => game.source === site)
  return { newest: known.at(0)?.playedAt, oldest: known.at(-1)?.playedAt }
}

/**
 * Runs one fetch. Games already known are left as they are. `onProgress` is told the Chess.com
 * month in work (null for Lichess) and the games found so far. A fetch that is stopped through
 * `signal` gives no result.
 */
export async function fetchGames(
  queryClient: QueryClient,
  { site, username, range, months }: FetchRequest,
  choice: FetchChoice,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (month: string | null, found: number) => void },
): Promise<FetchResult | null> {
  let games: FetchedGame[]
  try {
    if (site === 'lichess') {
      games = await fetchLichessGames(username, choice, { ...range, signal, onProgress: (found) => onProgress(null, found) })
    } else {
      const lines = await fetchLatestGames(username, months ?? (await listArchives(username, { signal })), choice, { ...range, signal, onProgress })
      games = lines.map((game) => ({ game }))
    }
  } catch (error) {
    if (signal.aborted) return null
    if (!(error instanceof UnknownPlayer)) console.warn('Fetching the games failed.', error)
    return { site, failure: error instanceof UnknownPlayer ? 'unknown' : error instanceof TooManyRequests ? 'busy' : 'fetch' }
  }
  let added: { id: string; url: string }[] = []
  try {
    added = await addOnlineGames(games.map((item) => item.game))
    // A new game that Lichess has analysed is recorded as reviewed before the list shows it.
    const found = new Map(games.map((item) => [item.game.url, item.found]))
    await recordAnalysed(queryClient, added.flatMap(({ id, url }) => (found.get(url) ? [{ id, found: found.get(url)! }] : [])))
    return { site, outcome: { found: games.length, added: added.length } }
  } catch (error) {
    console.warn('Storing the fetched games failed.', error)
    return { site, failure: 'store' }
  } finally {
    if (added.length > 0) await queryClient.invalidateQueries({ queryKey: ONLINE_GAMES_KEY })
  }
}

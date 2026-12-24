import type { Color } from '@/features/board/position'
import { openingName } from '@/features/games/pgn-import'

/**
 * The latest games of a Chess.com username, read from the site's public API in the browser.
 * No login is needed. The site asks for one request at a time, so the months are read one
 * after the other. A browser may send no request headers of its own here (they fail the
 * site's cross-origin check); `cache: 'no-cache'` lets the browser revalidate its own copy.
 */

export type TimeClass = 'rapid' | 'daily' | 'blitz' | 'classical' | 'correspondence'

/** What is kept of a fetched game: one line, without the moves. */
export type OnlineGame = {
  source: Site
  /** The game on its site. */
  url: string
  /** When the game ended, as an ISO time. */
  playedAt: string
  timeClass: TimeClass
  /** As in PGN: "600", "900+10", "1/86400". */
  timeControl: string | null
  result: '1-0' | '0-1' | '1/2-1/2'
  eco: string | null
  opening: string | null
  myColor: Color
  /** The name the game was fetched under, in lower case. */
  player: string
}

/** How many games, counted over all chosen time controls, and whether blitz is one of them. */
export type FetchChoice = { count: number; blitz: boolean }

/** The fields of a game in the API's answer that are read here. */
export type ChesscomGame = {
  url?: string
  pgn?: string
  time_control?: string
  time_class?: string
  rules?: string
  end_time?: number
  white?: { username?: string; result?: string }
  black?: { username?: string; result?: string }
  /** A link to the opening's page, not an ECO code. */
  eco?: string
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>
type Options = { fetcher?: Fetcher; signal?: AbortSignal }

/** The site does not know the name. */
export class UnknownPlayer extends Error {}
/** The site answered "too many requests"; both sites ask to wait a minute then. */
export class TooManyRequests extends Error {}

export const SITE_NAME = { chesscom: 'Chess.com', lichess: 'Lichess' } as const
export type Site = keyof typeof SITE_NAME

const API = 'https://api.chess.com/pub/player'
const GAME_PAGE = 'https://www.chess.com/'
/** Letters, digits, "_" and "-"; anything else cannot be a name there and is not sent. */
const NAME = /^[a-z0-9_-]{1,50}$/
const DRAWN = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

function cleanName(username: string): string {
  const name = username.trim().toLowerCase()
  if (!NAME.test(name)) throw new UnknownPlayer(username)
  return name
}

async function read(url: string, { fetcher = fetch, signal }: Options): Promise<unknown> {
  signal?.throwIfAborted()
  const response = await fetcher(url, { cache: 'no-cache', signal })
  if (response.status === 404) throw new UnknownPlayer(url)
  if (response.status === 429) throw new TooManyRequests(url)
  if (!response.ok) throw new Error(`Chess.com answered ${response.status} for ${url}`)
  return response.json()
}

/** The months in which the player finished games, as "YYYY/MM", newest first. */
export async function listArchives(username: string, options: Options = {}): Promise<string[]> {
  const name = cleanName(username)
  const body = (await read(`${API}/${name}/games/archives`, options)) as { archives?: unknown }
  const prefix = `${API}/${name}/games/`
  const months: string[] = []
  for (const url of Array.isArray(body.archives) ? body.archives : []) {
    // Only the month is taken from the answer; the address asked later is built here.
    const month = typeof url === 'string' && url.toLowerCase().startsWith(prefix) ? url.slice(prefix.length) : ''
    if (/^\d{4}\/\d{2}$/.test(month)) months.push(month)
  }
  return months.sort().reverse()
}

function result(game: ChesscomGame): OnlineGame['result'] | null {
  if (game.white?.result === 'win') return '1-0'
  if (game.black?.result === 'win') return '0-1'
  return DRAWN.has(game.white?.result ?? '') ? '1/2-1/2' : null
}

/** "Italian Game Giuoco Pianissimo 4...Nf6 5.d3" or "Reti Opening Kings Indian Attack...6.Nbd2 Be7" without the moves at the end. */
function opening(ecoUrl: string | undefined): string | null {
  const name = openingName({ opening: null, ecoUrl: ecoUrl ?? null })
  return name?.replace(/(\.{3}|\s+)\d+\..*$/, '').slice(0, 120) || null
}

function line(game: ChesscomGame, name: string, classes: Set<string>): OnlineGame | null {
  if (game.rules !== 'chess' || !classes.has(game.time_class ?? '')) return null
  if (!game.url?.startsWith(GAME_PAGE) || typeof game.end_time !== 'number') return null
  const [white, black] = [game.white?.username?.toLowerCase(), game.black?.username?.toLowerCase()]
  const outcome = result(game)
  if (outcome === null || (white === name) === (black === name)) return null
  return {
    source: 'chesscom',
    url: game.url,
    playedAt: new Date(game.end_time * 1000).toISOString(),
    timeClass: game.time_class as TimeClass,
    timeControl: game.time_control ?? null,
    result: outcome,
    eco: game.pgn?.match(/\[ECO "([A-E]\d\d)"\]/)?.[1] ?? null,
    opening: opening(game.eco),
    myColor: white === name ? 'white' : 'black',
    player: name,
  }
}

/**
 * The newest `count` games over the chosen time controls, newest first. `months` comes from
 * `listArchives`. Rapid and daily always count, blitz when chosen; bullet and variants never.
 * `onProgress` is told the month about to be read and how many games are found so far.
 */
export async function fetchLatestGames(
  username: string,
  months: string[],
  choice: FetchChoice,
  options: Options & { onProgress?: (month: string, found: number) => void } = {},
): Promise<OnlineGame[]> {
  const name = cleanName(username)
  const classes = new Set(choice.blitz ? ['rapid', 'daily', 'blitz'] : ['rapid', 'daily'])
  const found: OnlineGame[] = []
  for (const month of months) {
    if (found.length >= choice.count) break
    options.onProgress?.(month, found.length)
    const body = (await read(`${API}/${name}/games/${month}`, options)) as { games?: ChesscomGame[] }
    const lines = (Array.isArray(body.games) ? body.games : []).map((game) => line(game, name, classes)).filter((game) => game !== null)
    found.push(...lines.sort((a, b) => (a.playedAt < b.playedAt ? 1 : -1)))
  }
  return found.slice(0, choice.count)
}

/** The months already read while looking for games, so that games of one month cost one request. */
export type MonthCache = Map<string, ChesscomGame[]>

const monthOf = (date: Date) => `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`

/**
 * The PGN of one game, read again from the site: Chess.com serves a game only as part of the
 * month of one of its players. Null when the site no longer returns the game. The month is the
 * one the game ended in; where the site draws the line between two months differently, the
 * months beside it are tried.
 */
export async function fetchGamePgn(player: string, game: { url: string; playedAt: string }, cache: MonthCache, options: Options = {}): Promise<string | null> {
  const name = cleanName(player)
  const ended = new Date(game.playedAt)
  const beside = (months: number) => monthOf(new Date(Date.UTC(ended.getUTCFullYear(), ended.getUTCMonth() + months, 1)))
  for (const month of [monthOf(ended), beside(-1), beside(1)]) {
    let games = cache.get(month)
    if (!games) {
      try {
        const body = (await read(`${API}/${name}/games/${month}`, options)) as { games?: ChesscomGame[] }
        games = Array.isArray(body.games) ? body.games : []
      } catch (error) {
        // A month the site does not have holds no games; any other failure is one.
        if (!(error instanceof UnknownPlayer)) throw error
        games = []
      }
      // Two months are enough for games read newest first; a month can weigh megabytes.
      if (cache.size >= 2) cache.delete(cache.keys().next().value!)
      cache.set(month, games)
    }
    const found = games.find((item) => item.url === game.url)
    if (found) return typeof found.pgn === 'string' && found.pgn ? found.pgn : null
  }
  return null
}

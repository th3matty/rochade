import type { Mark, PlyEval } from '@/features/analysis/review'
import type { Score } from '@/features/engine/uci'
import { TooManyRequests, UnknownPlayer, type FetchChoice, type OnlineGame, type Range, type TimeClass } from './chesscom'
import { chooseCards, readGameLine, type Found, type GameLine } from './game-cards'

/**
 * The latest games of a Lichess username, read from the site's public export in the browser.
 * No login is needed. One request returns them all, newest first, one JSON object per line,
 * and with the site's own analysis where a game has one. The site asks for one request at a
 * time and, after "too many requests", for a minute's wait.
 */

/** The fields of a game in the export's answer that are read here. */
export type LichessGame = {
  id?: string
  variant?: string
  speed?: string
  lastMoveAt?: number
  status?: string
  winner?: 'white' | 'black'
  players?: Partial<Record<'white' | 'black', { user?: { name?: string; id?: string } }>>
  opening?: { eco?: string; name?: string }
  /** SAN, separated by spaces. */
  moves?: string
  clock?: { initial?: number; increment?: number }
  daysPerTurn?: number
  /** One entry per move: the evaluation after it for White, and for a judged move the better one. */
  analysis?: { eval?: number; mate?: number; best?: string; judgment?: { name?: string } }[]
}

/** A game line, and for a game Lichess has analysed what its analysis finds in the own moves. */
export type FetchedGame = { game: OnlineGame; found?: Found }

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>
type Options = { fetcher?: Fetcher; signal?: AbortSignal }

const SITE = 'https://lichess.org'
/** Letters, digits, "_" and "-"; anything else cannot be a name there and is not sent. */
const NAME = /^[a-z0-9_-]{2,30}$/
const GAME_ID = /^[A-Za-z0-9]{8}$/
const SPEEDS = ['rapid', 'classical', 'correspondence']
/** Games that never came to a result. */
const NO_RESULT = new Set(['created', 'started', 'aborted', 'noStart', 'unknownFinish'])
const MARKS: Record<string, Mark> = { Inaccuracy: 'inaccuracy', Mistake: 'mistake', Blunder: 'blunder' }

async function read(url: string, { fetcher = fetch, signal }: Options, accept?: string): Promise<Response> {
  signal?.throwIfAborted()
  // "Accept" is one of the few headers a browser may send across origins without asking first.
  const response = await fetcher(url, { signal, ...(accept ? { headers: { Accept: accept } } : {}) })
  if (response.status === 404) throw new UnknownPlayer(url)
  if (response.status === 429) throw new TooManyRequests(url)
  if (!response.ok) throw new Error(`Lichess answered ${response.status} for ${url}`)
  return response
}

function timeControl(game: LichessGame): string | null {
  if (typeof game.clock?.initial === 'number') return `${game.clock.initial}+${game.clock.increment ?? 0}`
  return typeof game.daysPerTurn === 'number' ? `1/${game.daysPerTurn * 86_400}` : null
}

function line(game: LichessGame, name: string, speeds: Set<string>): OnlineGame | null {
  if (game.variant !== 'standard' || !speeds.has(game.speed ?? '') || NO_RESULT.has(game.status ?? '')) return null
  if (!GAME_ID.test(game.id ?? '') || typeof game.lastMoveAt !== 'number') return null
  const [white, black] = [game.players?.white?.user?.id, game.players?.black?.user?.id]
  if ((white === name) === (black === name)) return null
  return {
    source: 'lichess',
    url: `${SITE}/${game.id}`,
    playedAt: new Date(game.lastMoveAt).toISOString(),
    timeClass: game.speed as TimeClass,
    timeControl: timeControl(game),
    result: game.winner === 'white' ? '1-0' : game.winner === 'black' ? '0-1' : '1/2-1/2',
    eco: /^[A-E]\d\d$/.test(game.opening?.eco ?? '') ? game.opening!.eco! : null,
    opening: game.opening?.name?.slice(0, 120) || null,
    myColor: white === name ? 'white' : 'black',
    player: name,
  }
}

/**
 * The analysis of Lichess as one evaluation per position, starting position first, with the
 * site's better move and its mark for each move. Null for a game without analysis.
 */
function readAnalysis(game: LichessGame): { line: GameLine; evals: PlyEval[]; marks: (Mark | null)[] } | null {
  const analysis = Array.isArray(game.analysis) ? game.analysis : []
  const line = analysis.length > 0 && game.moves ? readGameLine(game.moves) : null
  if (!line) return null
  // Lichess does not evaluate the starting position; an entry without a number keeps the one before.
  const evals: PlyEval[] = [{ score: { type: 'cp', value: 0 } }]
  const marks: (Mark | null)[] = []
  analysis.slice(0, line.moves.length).forEach((entry, index) => {
    const score: Score = typeof entry.mate === 'number' ? { type: 'mate', value: entry.mate } : typeof entry.eval === 'number' ? { type: 'cp', value: entry.eval } : evals[index].score
    evals.push({ score })
    evals[index].best = typeof entry.best === 'string' ? entry.best : undefined
    marks.push(MARKS[entry.judgment?.name ?? ''] ?? null)
  })
  return { line, evals, marks }
}

/**
 * What the analysis of Lichess finds in the own moves: its marks, and for mistakes and
 * blunders its better move. Which of them become cards is decided as for a game reviewed here.
 */
function analysed(game: LichessGame, myColor: OnlineGame['myColor']): Found | undefined {
  const read = readAnalysis(game)
  return read ? chooseCards(read.line, read.evals, myColor, read.marks) : undefined
}

/**
 * The newest `choice.count` games over the chosen speeds, newest first, in one request. Rapid,
 * classical and correspondence always count, blitz when chosen; bullet and variants never.
 * `onProgress` is told how many games are read so far. With `after` or `before` the request
 * names the moment, so the site sends only games that ended later, or earlier.
 */
export async function fetchLichessGames(username: string, choice: FetchChoice, options: Options & Range & { onProgress?: (found: number) => void } = {}): Promise<FetchedGame[]> {
  const name = username.trim().toLowerCase()
  if (!NAME.test(name)) throw new UnknownPlayer(username)
  const speeds = choice.blitz ? [...SPEEDS, 'blitz'] : SPEEDS
  const allowed = new Set(speeds)
  // The site counts in milliseconds and takes both ends as part of the span.
  const span = (options.after ? `&since=${new Date(options.after).getTime() + 1}` : '') + (options.before ? `&until=${new Date(options.before).getTime() - 1}` : '')
  const response = await read(`${SITE}/api/games/user/${name}?max=${choice.count}&perfType=${speeds.join(',')}&opening=true&evals=true${span}`, options, 'application/x-ndjson')

  const found: FetchedGame[] = []
  const take = (text: string) => {
    if (!text.trim()) return
    const raw = JSON.parse(text) as LichessGame
    const game = line(raw, name, allowed)
    if (!game) return
    const review = analysed(raw, game.myColor)
    found.push(review ? { game, found: review } : { game })
    options.onProgress?.(found.length)
  }
  await eachLine(response, take)
  return found.slice(0, choice.count)
}

/** Hands on the lines of an answer as they arrive: the games come one by one, about 25 a second. */
async function eachLine(response: Response, take: (text: string) => void): Promise<void> {
  const reader = response.body?.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  for (let done = !reader; !done; ) {
    const piece = await reader!.read()
    done = piece.done
    const lines = (rest + decoder.decode(piece.value, { stream: !done })).split('\n')
    rest = done ? '' : lines.pop()!
    lines.forEach(take)
  }
}

/**
 * The whole history of a name over the chosen speeds, in one request that can run for minutes:
 * each game is handed to `onGame` with its moves (SAN, separated by spaces) as it arrives,
 * newest first. Nothing is kept here.
 */
export async function readLichessHistory(username: string, blitz: boolean, onGame: (game: OnlineGame, moves: string) => void, options: Options = {}): Promise<void> {
  const name = username.trim().toLowerCase()
  if (!NAME.test(name)) throw new UnknownPlayer(username)
  const speeds = blitz ? [...SPEEDS, 'blitz'] : SPEEDS
  const allowed = new Set(speeds)
  const response = await read(`${SITE}/api/games/user/${name}?perfType=${speeds.join(',')}&moves=true&opening=false&evals=false&clocks=false`, options, 'application/x-ndjson')
  await eachLine(response, (text) => {
    if (!text.trim()) return
    const raw = JSON.parse(text) as LichessGame
    const game = line(raw, name, allowed)
    if (game && typeof raw.moves === 'string') onGame(game, raw.moves)
  })
}

function gameId(url: string): string | null {
  const id = url.startsWith(`${SITE}/`) ? url.slice(SITE.length + 1) : ''
  return GAME_ID.test(id) ? id : null
}

/** The analysis Lichess has of one game, one evaluation per position; null when it has none. */
export async function fetchLichessEvals(url: string, options: Options = {}): Promise<PlyEval[] | null> {
  const id = gameId(url)
  if (!id) return null
  try {
    const game = (await (await read(`${SITE}/game/export/${id}?evals=true&clocks=false`, options, 'application/json')).json()) as LichessGame
    return readAnalysis(game)?.evals ?? null
  } catch (error) {
    if (error instanceof UnknownPlayer) return null
    throw error
  }
}

/** The PGN of one game, read again from the site. Null when the site no longer returns the game. */
export async function fetchLichessPgn(url: string, options: Options = {}): Promise<string | null> {
  const id = gameId(url)
  if (!id) return null
  try {
    return (await (await read(`${SITE}/game/export/${id}?clocks=false&evals=false`, options)).text()) || null
  } catch (error) {
    if (error instanceof UnknownPlayer) return null
    throw error
  }
}

import { Chess } from 'chessops/chess'
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen'
import { makeSanAndPlay, parseSan } from 'chessops/san'
import { makeSquare } from 'chessops/util'
import { whiteShare, type Score } from '@/features/engine/uci'
import { played, reached, type MoveRow, type PositionRow, type Report, type ReportColor } from './report'

/**
 * Pure logic of what the moves of the opening report cost: which positions the engine looks at,
 * how its evaluations are kept, and where the usual move loses ground.
 */

/** The engine looks at the positions reached at least this often. */
export const EVAL_REACHED = 3
/** The usual move loses ground when it costs at least this many points: what the review calls an inaccuracy. */
export const LOSES_GROUND = 5
/** What the evaluations of one account may weigh when stored, in bytes of JSON. The database refuses more than 500,000. */
export const MOST_EVAL_BYTES = 400_000

/**
 * The evaluation of a position: the engine's move there in SAN without the signs for check, what
 * the position is worth to the player after it in centipawns, and then, for every other own move
 * that was played there, the move and what the position is worth after it:
 * ["c5", 20, "Nf6", -45, "e5", 12].
 */
export type PositionEval = [best: string, cp: number, ...others: (string | number)[]]
/** The evaluations by `evalKey` of the position, so that they stay when the report is built again. */
export type Evals = Record<string, PositionEval>

/** A short name for a position: 53 bits of its key, written in base 36. Two of 10,000 positions share one with a chance of one in a hundred million. */
export function evalKey(epd: string): string {
  let high = 0xdeadbeef
  let low = 0x41c6ce57
  for (let index = 0; index < epd.length; index += 1) {
    const code = epd.charCodeAt(index)
    high = Math.imul(high ^ code, 2654435761)
    low = Math.imul(low ^ code, 1597334677)
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909)
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909)
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36)
}

/** A score as one number of centipawns: a mate counts as 100 pawns for the side that gives it. */
export function centipawns(score: Score): number {
  if (score.type === 'mate') return score.value > 0 ? 10_000 : -10_000
  return Math.max(-9_999, Math.min(9_999, Math.round(score.value)))
}

/** The evaluations from their stored form; entries that are not as expected are left out. */
export function readEvals(stored: unknown): Evals {
  const evals: Evals = {}
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return evals
  for (const [key, entry] of Object.entries(stored)) {
    if (!Array.isArray(entry) || entry.length < 2 || entry.length % 2 !== 0) continue
    if (entry.every((item, index) => (index % 2 === 0 ? typeof item === 'string' : Number.isFinite(item)))) evals[key] = entry as PositionEval
  }
  return evals
}

/** What an own move is worth to the player in centipawns; undefined for a move the engine did not look at. */
function worth(entry: PositionEval, san: string): number | undefined {
  if (entry[0] === san) return entry[1]
  for (let index = 2; index < entry.length; index += 2) if (entry[index] === san) return entry[index + 1] as number
  return undefined
}

/**
 * What a move costs against the engine's move, in points: hundredths of the evaluation bar, as
 * the game review counts them. Never below zero. Null for a move the engine did not look at.
 */
export function costOf(entry: PositionEval, san: string): number | null {
  const mine = worth(entry, san)
  if (mine === undefined) return null
  const share = (value: number) => whiteShare({ type: 'cp', value })
  return Math.max(0, Math.round((share(entry[1]) - share(mine)) * 100))
}

/** A move played from a position: where it leads, and the move as the repertoire and the cards write it. */
export type Step = { fen: string; san: string; uci: string; after: string }

export const epdOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

function load(fen: string): Chess | null {
  const setup = parseFen(fen)
  if (setup.isErr) return null
  const position = Chess.fromSetup(setup.value)
  return position.isErr ? null : position.value
}

function step(position: Chess, san: string): Step | null {
  const move = parseSan(position, san)
  if (!move || !('from' in move)) return null
  const fen = makeFen(position.toSetup())
  // Castling is written as the king's two squares, as the board gives it.
  const castles = /^O-O(-O)?/.exec(san)
  const to = castles ? `${castles[1] ? 'c' : 'g'}${makeSquare(move.from)[1]}` : makeSquare(move.to)
  const uci = `${makeSquare(move.from)}${to}${move.promotion ? move.promotion[0].replace('k', 'n') : ''}`
  const written = makeSanAndPlay(position, move)
  return { fen, san: written, uci, after: makeFen(position.toSetup()) }
}

/** Plays a move given in SAN, with or without the signs for check; null when it cannot be played. */
export function stepSan(fen: string, san: string): Step | null {
  const position = load(fen)
  return position ? step(position, san) : null
}

/** The moves of a path ("e4 c5 Nf3") one by one from the starting position; null when one cannot be played. */
export function stepsOf(path: string): Step[] | null {
  const position = Chess.default()
  const steps: Step[] = []
  for (const san of path ? path.split(' ') : []) {
    const next = step(position, san)
    if (!next) return null
    steps.push(next)
  }
  return steps
}

/** A position of the report the engine looks at. */
export type Spot = { color: ReportColor; row: PositionRow; fen: string; epd: string; key: string }

/** The positions reached at least `least` times, of both colours, most reached first. */
export function spotsOf(report: Report, least = EVAL_REACHED): Spot[] {
  const spots: Spot[] = []
  for (const color of ['white', 'black'] as const) {
    for (const row of report[color]) {
      if (reached(row) < least) continue
      const fen = stepsOf(row[0])?.at(-1)?.after ?? (row[0] ? null : INITIAL_FEN)
      if (fen) spots.push({ color, row, fen, epd: epdOf(fen), key: evalKey(epdOf(fen)) })
    }
  }
  // The sort keeps White before Black and each colour's own order among positions reached equally often.
  return spots.sort((a, b) => reached(b.row) - reached(a.row))
}

/** Whether the engine still has to look at a position: it has no evaluation, or an own move was played since that it does not cover. */
export function unevaluated(spot: Spot, evals: Evals): boolean {
  const entry = evals[spot.key]
  return !entry || spot.row[1].some((move) => worth(entry, move[0]) === undefined)
}

/** A position where the usual move loses ground. */
export type Ground = Spot & { usual: MoveRow; cost: number; better: string }

/**
 * The positions of one colour where the move played most often costs at least `LOSES_GROUND`
 * points, the heaviest first: the cost weighted by how often the position was reached.
 */
export function losingGround(spots: Spot[], evals: Evals, color: ReportColor): Ground[] {
  const found: Ground[] = []
  for (const spot of spots) {
    const entry = evals[spot.key]
    const usual = spot.row[1].at(0)
    if (spot.color !== color || !entry || !usual) continue
    const cost = costOf(entry, usual[0])
    if (cost !== null && cost >= LOSES_GROUND) found.push({ ...spot, usual, cost, better: entry[0] })
  }
  const weight = (ground: Ground) => ground.cost * reached(ground.row)
  return found.sort((a, b) => weight(b) - weight(a) || reached(b.row) - reached(a.row) || played(b.usual) - played(a.usual))
}

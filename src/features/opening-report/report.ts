import { Chess } from 'chessops/chess'
import { makeFen } from 'chessops/fen'
import { parseSan } from 'chessops/san'

/**
 * Pure logic of the opening report: counting, over many games, the positions of the opening in
 * which it was the player's turn, the moves played there and how the games ended. Only the
 * summary is kept; the games themselves are read and forgotten.
 */

export type ReportColor = 'white' | 'black'
/** What the count needs of a game: the moves of its main line from the usual starting position, in SAN. */
export type ReportGame = { moves: string[]; myColor: ReportColor; result: '1-0' | '0-1' | '1/2-1/2' }

/** How far into a game the report looks: the player's first twelve moves. */
export const REPORT_MOVES = 12
/** A position reached less often is not kept. */
export const MIN_REACHED = 2
/** What the summary of one account may weigh when stored, both colours together, in bytes of JSON. */
export const MOST_BYTES = 900_000

/** An own move in a position: the move in SAN, and the games it was played in by how they ended for the player. */
export type MoveRow = [san: string, wins: number, draws: number, losses: number]
/**
 * A position: the moves that led to it, in SAN with spaces between (the way it was reached
 * first; the same position reached by other moves is counted with it), and the own moves there,
 * most played first.
 */
export type PositionRow = [path: string, moves: MoveRow[]]
/** The positions of each colour, most reached first. */
export type Report = Record<ReportColor, PositionRow[]>

export const played = (move: MoveRow) => move[1] + move[2] + move[3]
export const reached = (row: PositionRow) => row[1].reduce((sum, move) => sum + played(move), 0)
/** The share of the points the player made, from 0 to 1: a win counts one, a draw a half. */
export const score = (wins: number, draws: number, losses: number) => (wins + draws / 2) / Math.max(1, wins + draws + losses)

/** What makes two positions the same: pieces, side to move, castling rights and the en passant square when a capture there is possible. */
function keyOf(position: Chess): string {
  return makeFen(position.toSetup()).split(' ').slice(0, 4).join(' ')
}

/** The key of the position a path of moves leads to, as the count uses it; null when a move cannot be played. */
export function positionAfter(path: string): { key: string; fen: string } | null {
  const position = Chess.default()
  for (const san of path ? path.split(' ') : []) {
    const move = parseSan(position, san)
    if (!move) return null
    position.play(move)
  }
  return { key: keyOf(position), fen: makeFen(position.toSetup()) }
}

/**
 * The first moves of the main line of a PGN as written, without comments, variations, move
 * numbers and marks. Null for a game that does not start from the usual position.
 */
export function openingMoves(pgn: string, plies = REPORT_MOVES * 2): string[] | null {
  if (/\[(SetUp|FEN) "/.test(pgn)) return null
  const text = pgn
    .replace(/^\s*\[.*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;.*$/gm, ' ')
  const moves: string[] = []
  let depth = 0
  for (const token of text.split(/\s+/)) {
    if (moves.length >= plies) break
    // A variation in brackets is not part of the game.
    for (const sign of token) depth += sign === '(' ? 1 : sign === ')' ? -1 : 0
    if (depth > 0 || token.includes(')')) continue
    const san = token.replace(/^\d+\.+/, '').replace(/[!?]+$/, '')
    if (!san || san.startsWith('$') || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) continue
    moves.push(san)
  }
  return moves
}

type Tally = { path: string; reached: number; moves: Map<string, [number, number, number]> }

/** Counts games one by one; `report()` gives the summary of what was counted so far. */
export class ReportCounter {
  private readonly tallies: Record<ReportColor, Map<string, Tally>> = { white: new Map(), black: new Map() }
  /** The games that were counted. */
  games = 0

  /** Counts one game. A move that cannot be played ends the game there; what came before it counts. */
  add(game: ReportGame): void {
    const position = Chess.default()
    const tallies = this.tallies[game.myColor]
    const outcome = game.result === '1/2-1/2' ? 1 : (game.result === '1-0') === (game.myColor === 'white') ? 0 : 2
    const path: string[] = []
    let counted = false
    for (const san of game.moves.slice(0, REPORT_MOVES * 2)) {
      const move = parseSan(position, san)
      if (!move) break
      if (position.turn === game.myColor) {
        const key = keyOf(position)
        let tally = tallies.get(key)
        if (!tally) tallies.set(key, (tally = { path: path.join(' '), reached: 0, moves: new Map() }))
        // Written as the game has it, but without the signs for check: the same move is one move.
        const name = san.replace(/[+#]$/, '')
        let counts = tally.moves.get(name)
        if (!counts) tally.moves.set(name, (counts = [0, 0, 0]))
        counts[outcome] += 1
        tally.reached += 1
        counted = true
      }
      position.play(move)
      path.push(san.replace(/[+#]$/, ''))
    }
    if (counted) this.games += 1
  }

  /** The positions reached at least `least` times, most reached first; of two reached equally often the one nearer the start. */
  report(least = MIN_REACHED): Report {
    const rows = (color: ReportColor): PositionRow[] =>
      [...this.tallies[color].values()]
        .filter((tally) => tally.reached >= least)
        .sort((a, b) => b.reached - a.reached || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
        .map((tally) => [tally.path, [...tally.moves].map(([san, counts]): MoveRow => [san, ...counts]).sort((a, b) => played(b) - played(a) || (a[0] < b[0] ? -1 : 1))])
    return { white: rows('white'), black: rows('black') }
  }

  /**
   * The summary that fits into `most` bytes, as it is stored: when the positions reached twice
   * make it too heavy, only those reached three times are kept, and so on. `least` says where it ended.
   */
  fitted(most = MOST_BYTES): { stored: StoredReport; least: number; bytes: number } {
    for (let least = MIN_REACHED; ; least += 1) {
      const report = this.report(least)
      const stored = packReport(report)
      const bytes = storedBytes(stored)
      if (bytes <= most || report.white.length + report.black.length === 0) return { stored, least, bytes }
    }
  }
}

/**
 * A position as it is stored. The positions are put in the order of their paths, where one
 * mostly continues the one before: so a path is written as the number of moves it shares with
 * the path before it, and the moves that follow. That is less than half of writing each out.
 */
export type StoredRow = [shared: number, rest: string, moves: MoveRow[]]
export type StoredReport = Record<ReportColor, StoredRow[]>

const split = (path: string) => (path ? path.split(' ') : [])

export function packReport(report: Report): StoredReport {
  const pack = (rows: PositionRow[]): StoredRow[] => {
    let before: string[] = []
    return [...rows]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([path, moves]) => {
        const plies = split(path)
        let shared = 0
        while (shared < plies.length && shared < before.length && plies[shared] === before[shared]) shared += 1
        before = plies
        return [shared, plies.slice(shared).join(' '), moves]
      })
  }
  return { white: pack(report.white), black: pack(report.black) }
}

/** The report from its stored form, the positions most reached first again. Rows that are not as expected are left out. */
export function unpackReport(stored: { white?: unknown; black?: unknown }): Report {
  const unpack = (rows: unknown): PositionRow[] => {
    let before: string[] = []
    const out: PositionRow[] = []
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(row) || typeof row[0] !== 'number' || typeof row[1] !== 'string' || !Array.isArray(row[2])) continue
      before = [...before.slice(0, row[0]), ...split(row[1])]
      const moves = (row[2] as unknown[]).filter((move): move is MoveRow => Array.isArray(move) && typeof move[0] === 'string' && move.slice(1, 4).every((count) => Number.isInteger(count) && (count as number) >= 0) && move.length === 4)
      if (moves.length > 0) out.push([before.join(' '), moves])
    }
    return out.sort((a, b) => reached(b) - reached(a) || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))
  }
  return { white: unpack(stored.white), black: unpack(stored.black) }
}

/** What a summary weighs as the JSON that is stored. SAN and digits are one byte each. */
export function storedBytes(stored: StoredReport): number {
  return JSON.stringify(stored.white).length + JSON.stringify(stored.black).length
}

import { INITIAL_FEN } from 'chessops/fen'
import type { BookRow } from '@/features/repertoire/repertoire-api'
import { buildBook, type RepertoireBook } from '@/features/repertoire/repertoire-check'
import { EVAL_REACHED, epdOf, stepsOf } from './ground'
import { played, reached, type MoveRow, type PositionRow } from './report'

/** Pure logic of where the games of the opening report leave the repertoire, and where it ends. */

/** The repertoires of one colour: their moves by the position they are played from, and every position they have, with a repertoire that has it. */
export type RepertoireLines = { book: RepertoireBook; positions: Map<string, string> }

export function linesOf(rows: BookRow[]): RepertoireLines {
  const positions = new Map<string, string>()
  for (const row of rows) for (const epd of [row.from_epd, row.to_epd]) if (!positions.has(epd)) positions.set(epd, row.repertoire_id)
  return { book: buildBook(rows), positions }
}

/** Games keep reaching a position when they reached it at least this often. */
export const KEEPS_REACHING = EVAL_REACHED

export type RepertoireMark =
  /** Own moves here were not the repertoire's: `moves` are those moves, `times` how often they were played, `expected` what the repertoire has. */
  | { kind: 'left'; times: number; moves: MoveRow[]; expected: string[]; repertoireId: string; at: string }
  /** The repertoire has no move here although games keep reaching the position. `at` is the last position on the way that the repertoire has. */
  | { kind: 'ends'; repertoireId: string; at: string }

const plain = (san: string) => san.replace(/[+#]$/, '')

/**
 * What the repertoire says to a position of the report. `at` is the position (as EPD) to open
 * the repertoire editor on. Positions are matched whatever move order reached them. Null when
 * every own move was the repertoire's, or when the repertoire never came near the position.
 */
export function markOf(row: PositionRow, lines: RepertoireLines): RepertoireMark | null {
  const steps = stepsOf(row[0])
  if (!steps) return null
  const here = epdOf(steps.at(-1)?.after ?? INITIAL_FEN)
  const book = lines.book.get(here)
  if (book && book.length > 0) {
    const expected = book.map((move) => plain(move.san))
    const moves = row[1].filter((move) => !expected.includes(move[0]))
    if (moves.length === 0) return null
    return { kind: 'left', times: moves.reduce((sum, move) => sum + played(move), 0), moves, expected, repertoireId: book[0].repertoireId, at: here }
  }
  if (reached(row) < KEEPS_REACHING) return null
  // The repertoire ends here when it has this position, or had the one before the opponent's last move.
  const before = steps.length > 0 ? epdOf(steps.at(-1)!.fen) : null
  const at = lines.positions.has(here) ? here : before !== null && lines.positions.has(before) ? before : null
  return at === null ? null : { kind: 'ends', repertoireId: lines.positions.get(at)!, at }
}

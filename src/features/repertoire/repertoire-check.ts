import type { Color } from '@/features/board/position'

/** Pure logic of the repertoire check: where a game leaves the repertoire, and who left it. */

export type BookMove = { san: string; repertoireId: string }

/** The repertoire's moves by the position they are played from (as EPD), across all repertoires of one colour. */
export type RepertoireBook = Map<string, BookMove[]>

export function buildBook(rows: { repertoire_id: string; from_epd: string; san: string }[]): RepertoireBook {
  const book: RepertoireBook = new Map()
  for (const row of rows) {
    const moves = book.get(row.from_epd) ?? []
    if (!moves.some((move) => move.san === row.san)) moves.push({ san: row.san, repertoireId: row.repertoire_id })
    book.set(row.from_epd, moves)
  }
  return book
}

/** One move of the game: the position it was played from, the move, and who played it. */
export type GameStep = { epd: string; san: string; turn: Color }

export type RepertoireCheck =
  /** The repertoire has nothing for the game's starting position. */
  | { status: 'none' }
  /** Every move of the game is in the repertoire. */
  | { status: 'inBook'; followed: number }
  /** The repertoire stops: it has no move in the position before move `index`. */
  | { status: 'ends'; index: number; followed: number }
  /** Move `index` is not in the repertoire, which has `expected` in that position. */
  | { status: 'left'; index: number; followed: number; by: 'you' | 'opponent'; expected: string[]; repertoireId: string; epd: string }

/**
 * Follows the game through the repertoire of `color`. Positions are matched whatever move order
 * reached them, so a transposition stays in the repertoire. `index` counts the game's moves from 0.
 */
export function checkRepertoire(steps: GameStep[], color: Color, book: RepertoireBook): RepertoireCheck {
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    const moves = book.get(step.epd)
    if (!moves || moves.length === 0) return index === 0 ? { status: 'none' } : { status: 'ends', index, followed: index }
    if (moves.some((move) => move.san === step.san)) continue
    return {
      status: 'left',
      index,
      followed: index,
      by: step.turn === color ? 'you' : 'opponent',
      expected: moves.map((move) => move.san),
      repertoireId: moves[0].repertoireId,
      epd: step.epd,
    }
  }
  return steps.length > 0 && book.size > 0 ? { status: 'inBook', followed: steps.length } : { status: 'none' }
}

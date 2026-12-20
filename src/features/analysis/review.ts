import type { PositionView } from '@/features/board/position'
import { whiteShare, type Score } from '@/features/engine/uci'

/** Full-game review: one evaluation per position of the main line, and the moves that lost ground. */

export type PlyEval = {
  /** From White's point of view. */
  score: Score
  /** The engine's preferred move in this position, in UCI notation. Missing when the game is over. */
  best?: string
}

export type Mark = 'inaccuracy' | 'mistake' | 'blunder'

export type ReviewSummary = Record<'white' | 'black', Record<Mark, number>>

/**
 * How much of the mover's winning share a move must give up to earn each mark.
 * The share is the evaluation bar's scale (0 to 1), so a blunder moves the bar by 15 points or more.
 */
const THRESHOLDS: [Mark, number][] = [
  ['blunder', 0.15],
  ['mistake', 0.1],
  ['inaccuracy', 0.05],
]

export const MARK_GLYPH: Record<Mark, string> = { inaccuracy: '?!', mistake: '?', blunder: '??' }

/**
 * The evaluation of a position where the game has ended, which the engine cannot search.
 * Null while there are legal moves. A checkmate counts as mate for the side that delivered it.
 */
export function terminalScore(view: PositionView): Score | null {
  if (view.dests.size > 0) return null
  if (!view.inCheck) return { type: 'cp', value: 0 }
  return { type: 'mate', value: view.turn === 'white' ? -1 : 1 }
}

/**
 * One entry per move: `marks[i]` judges the move from position `i` to position `i + 1`.
 * `firstPly` is the ply of the first move (odd for White), so games starting with Black work.
 */
export function markMoves(evals: PlyEval[], firstPly: number): (Mark | null)[] {
  const marks: (Mark | null)[] = []
  for (let index = 0; index + 1 < evals.length; index++) {
    const whiteMoved = (firstPly + index) % 2 === 1
    const before = whiteShare(evals[index].score)
    const after = whiteShare(evals[index + 1].score)
    const lost = whiteMoved ? before - after : after - before
    marks.push(THRESHOLDS.find(([, threshold]) => lost >= threshold)?.[0] ?? null)
  }
  return marks
}

export function summarize(marks: (Mark | null)[], firstPly: number): ReviewSummary {
  const empty = () => ({ inaccuracy: 0, mistake: 0, blunder: 0 })
  const summary: ReviewSummary = { white: empty(), black: empty() }
  marks.forEach((mark, index) => {
    if (mark) summary[(firstPly + index) % 2 === 1 ? 'white' : 'black'][mark] += 1
  })
  return summary
}

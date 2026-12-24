import { ROOT, type GameTree } from '@/features/analysis/game-tree'
import type { PlyEval } from '@/features/analysis/review'
import { lineToSan } from '@/features/board/position'

/** Pure logic for turning a reviewed mistake into a review card. */

export type MistakeCard = {
  ref_id: string
  game_id: string
  /** The position before the mistake, and the engine's move there in SAN. */
  fen: string
  answer: string
  /** The move that was played instead. */
  played: string
  /** The position one move earlier and the opponent's move from it, so a drill can play it out. */
  lead_fen: string | null
  lead_uci: string | null
}

/**
 * A stable id for "this move of this game", shaped like the ids the cards table expects: the
 * game's id with its last group replaced by the half-move number. The same mistake therefore
 * always maps to the same card.
 */
export function mistakeRef(gameId: string, ply: number): string {
  return `${gameId.slice(0, 24)}${ply.toString(16).padStart(12, '0')}`
}

/**
 * The card for the move that led to `mainline[index]`. `mainline` holds the node ids of the
 * game's main line from the starting position, `evals` the review of those positions. Null when
 * the review has no better move to offer there, or when it is the move that was played.
 */
export function mistakeCard(gameId: string, tree: GameTree, mainline: number[], evals: PlyEval[], index: number): MistakeCard | null {
  if (index < 1 || index >= mainline.length) return null
  const played = tree.nodes[mainline[index]]
  const before = tree.nodes[mainline[index - 1]]
  const best = evals[index - 1]?.best
  if (!best) return null
  const answer = lineToSan(before.fen, [best]).at(0)
  if (!answer || !played.san || answer === played.san) return null
  const lead = index >= 2 ? tree.nodes[mainline[index - 2]] : null
  return {
    ref_id: mistakeRef(gameId, played.ply),
    game_id: gameId,
    fen: before.fen,
    answer,
    played: played.san,
    lead_fen: lead ? lead.fen : null,
    lead_uci: lead && before.from && before.to && before.id !== ROOT ? `${before.from}${before.to}` : null,
  }
}

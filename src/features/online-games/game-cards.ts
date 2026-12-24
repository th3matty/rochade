import { markMoves, type Mark, type PlyEval } from '@/features/analysis/review'
import { lineToSan, parsePgnTree, type Color } from '@/features/board/position'
import { whiteShare, type Score } from '@/features/engine/uci'

/** Pure logic for the review of a fetched game: its main line, and which own mistakes become cards. */

export type GameLine = {
  /** The positions of the main line, starting position first. */
  fens: string[]
  /** The moves between them: `moves[i]` leads from `fens[i]` to `fens[i + 1]`. */
  moves: { san: string; uci: string }[]
  /** Ply of the first move: 1 when White starts, 2 when Black does. */
  firstPly: number
}

/** The main line of a PGN; null when it has no legal move to show. */
export function readGameLine(pgn: string): GameLine | null {
  const game = parsePgnTree(pgn)
  if ('error' in game) return null
  const line: GameLine = { fens: [game.start], moves: [], firstPly: game.start.split(' ')[1] === 'b' ? 2 : 1 }
  for (let move = game.moves.at(0); move; move = move.children.at(0)) {
    const promotion = move.san.match(/=([QRBN])/)?.[1].toLowerCase() ?? ''
    line.fens.push(move.fen)
    line.moves.push({ san: move.san, uci: `${move.from}${move.to}${promotion}` })
  }
  return line.moves.length > 0 ? line : null
}

/**
 * A position counts as decided when the side to move holds at least this share of the
 * evaluation bar (about +4.3 pawns), or no more than what is left of it. A mistake made there
 * changes little that training could mend, so it gets no card. The exception is a blunder in a
 * won position: giving a won game away is worth a card.
 */
export const DECIDED_SHARE = 0.85

export type CardChoice = {
  /** What makes two positions the same: pieces, side to move, castling rights and en passant square. */
  position: string
  /** The position before the mistake and the engine's move there, in SAN. */
  fen: string
  answer: string
  /** The move that was played instead. */
  played: string
  /** Other moves about as good as the answer; training accepts them too. */
  also: string[]
  /** The position one move earlier and the opponent's move from it. */
  lead_fen: string | null
  lead_uci: string | null
}

export type OwnMarks = { inaccuracies: number; mistakes: number; blunders: number }
/** What a review finds in the moves of one side. */
export type Found = { marks: OwnMarks; cards: CardChoice[] }

/** The same position reached in two games, or twice in one, is one card. */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ')
}

/**
 * Judges the moves of `myColor` from the evaluations of the main line (one per position).
 * A mistake or blunder becomes a card unless the position was decided before the move (a
 * blunder from a won position still counts), the engine has no other move to offer, or the
 * position already gave a card in this game. `judged` gives the marks of an analysis made
 * elsewhere, one per move; without it the moves are marked from the evaluations.
 */
export function chooseCards(line: GameLine, evals: PlyEval[], myColor: Color, judged: (Mark | null)[] = markMoves(evals, line.firstPly)): Found {
  const marks: OwnMarks = { inaccuracies: 0, mistakes: 0, blunders: 0 }
  const cards: CardChoice[] = []
  const seen = new Set<string>()
  judged.forEach((mark, index) => {
    const whiteMoved = (line.firstPly + index) % 2 === 1
    if (!mark || whiteMoved !== (myColor === 'white')) return
    marks[mark === 'inaccuracy' ? 'inaccuracies' : mark === 'mistake' ? 'mistakes' : 'blunders'] += 1
    if (mark === 'inaccuracy') return
    const white = whiteShare(evals[index].score)
    const mine = whiteMoved ? white : 1 - white
    if (mine <= 1 - DECIDED_SHARE || (mine >= DECIDED_SHARE && mark !== 'blunder')) return
    const best = evals[index].best
    const answer = best ? lineToSan(line.fens[index], [best]).at(0) : undefined
    if (!answer || answer === line.moves[index].san) return
    const position = positionKey(line.fens[index])
    if (seen.has(position)) return
    seen.add(position)
    cards.push({ position, fen: line.fens[index], answer, played: line.moves[index].san, also: [], lead_fen: index > 0 ? line.fens[index - 1] : null, lead_uci: index > 0 ? line.moves[index - 1].uci : null })
  })
  return { marks, cards }
}

/** How many lines the engine searches in a card's position to find the moves that are as good. */
export const ALSO_LINES = 4
/** A move counts as about as good as the best when it keeps the mover's share of the evaluation bar within this much of it. */
export const ALSO_MARGIN = 0.02
/** What the cards table takes at most. */
const ALSO_MOST = 5

/**
 * The moves about as good as the best in a card's position, in SAN, from the engine's lines
 * there (first choice first, each scored for the side to move). The card's answer is not among
 * them, and neither is the move that was played: it was judged a mistake.
 */
export function alsoGood(fen: string, lines: { score: Score; pv: string[] }[], answer: string, played: string | null): string[] {
  const best = lines.at(0)
  if (!best) return []
  const also: string[] = []
  for (const line of lines) {
    // The share of the bar is the mover's here, as the scores are the mover's.
    if (whiteShare(best.score) - whiteShare(line.score) > ALSO_MARGIN) continue
    const san = line.pv.length > 0 ? lineToSan(fen, [line.pv[0]]).at(0) : undefined
    if (san && san !== answer && san !== played && !also.includes(san)) also.push(san)
  }
  return also.slice(0, ALSO_MOST)
}

/**
 * The id a card from a fetched game is stored under, shaped like the ids the cards table
 * expects. It comes from the position alone, so the same position from another game finds the
 * card that is already there.
 */
export async function positionRef(position: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`online-game|${position}`))
  const hex = Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

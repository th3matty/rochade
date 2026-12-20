import { Chess } from 'chessops/chess'
import { chessgroundDests } from 'chessops/compat'
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen'
import { parseComment, parsePgn, startingPosition, type Node, type PgnNodeData } from 'chessops/pgn'
import { makeSanAndPlay, parseSan } from 'chessops/san'
import { makeSquare, parseSquare, parseUci } from 'chessops/util'

/** Chess rules for the UI, on top of chessops. Positions travel as FEN strings. */

export { INITIAL_FEN }

export type Color = 'white' | 'black'

export type PositionView = {
  fen: string
  turn: Color
  inCheck: boolean
  /** Legal destinations per origin square, in the shape the board expects. */
  dests: Map<string, string[]>
}

function load(fen: string): Chess | null {
  const setup = parseFen(fen)
  if (setup.isErr) return null
  const position = Chess.fromSetup(setup.value)
  return position.isErr ? null : position.value
}

/** Null when the FEN is malformed or the position is illegal (e.g. both kings in check). */
export function viewPosition(fen: string): PositionView | null {
  const position = load(fen)
  if (!position) return null
  return {
    fen: makeFen(position.toSetup()),
    turn: position.turn,
    inCheck: position.isCheck(),
    dests: chessgroundDests(position) as Map<string, string[]>,
  }
}

export type PromotionPiece = 'queen' | 'rook' | 'bishop' | 'knight'

/**
 * Plays a move given as two squares and returns the new FEN and the move in SAN, or null if illegal.
 * `promotion` is the piece a pawn becomes on the last rank; it is ignored for every other move.
 */
export function playMove(
  fen: string,
  from: string,
  to: string,
  promotion: PromotionPiece = 'queen',
): { fen: string; san: string } | null {
  const position = load(fen)
  const fromSquare = parseSquare(from)
  const toSquare = parseSquare(to)
  if (!position || fromSquare === undefined || toSquare === undefined) return null
  const isPawn = position.board.get(fromSquare)?.role === 'pawn'
  const lastRank = to.endsWith('8') || to.endsWith('1')
  const move = { from: fromSquare, to: toSquare, promotion: isPawn && lastRank ? promotion : undefined }
  if (!position.isLegal(move)) return null
  const san = makeSanAndPlay(position, move)
  return { fen: makeFen(position.toSetup()), san }
}

/** Turns an engine line in UCI notation into SAN, stopping at the first move that does not fit. */
export function lineToSan(fen: string, uciMoves: string[]): string[] {
  const position = load(fen)
  if (!position) return []
  const sans: string[] = []
  for (const uci of uciMoves) {
    const move = parseUci(uci)
    if (!move || !position.isLegal(move)) break
    sans.push(makeSanAndPlay(position, move))
  }
  return sans
}

export type GameStep = { fen: string; san: string; from: string; to: string }

/** A move in a parsed game. `children[0]` continues the line; the rest are alternatives to it. */
export type ParsedMove = GameStep & {
  /** Comments written before the move (at the start of a variation) and after it, without engine tags. */
  before: string[]
  comments: string[]
  /** Numeric annotation glyphs: 1 is "!", 2 is "?", and so on. */
  nags: number[]
  children: ParsedMove[]
}

export type ParsedGame = {
  start: string
  /** First moves from the starting position: the main line first, then alternatives. */
  moves: ParsedMove[]
  /** Comments before the first move. */
  comments: string[]
  white?: string
  black?: string
  result?: string
}

export type PgnFailure = { error: 'empty' } | { error: 'illegal'; san: string; ply: number }

class IllegalSan extends Error {
  readonly san: string
  readonly ply: number

  constructor(san: string, ply: number) {
    super(san)
    this.san = san
    this.ply = ply
  }
}

/** Keeps the words of a comment and drops tags such as [%clk 0:05:00] or [%eval 0.3]. */
function commentTexts(comments: string[] | undefined): string[] {
  return (comments ?? []).map((comment) => parseComment(comment).text.trim()).filter(Boolean)
}

function readMoves(node: Node<PgnNodeData>, position: Chess, ply: number): ParsedMove[] {
  return node.children.map((child) => {
    const move = parseSan(position, child.data.san)
    if (!move) throw new IllegalSan(child.data.san, ply)
    const after = position.clone()
    const from = 'from' in move ? makeSquare(move.from) : makeSquare(move.to)
    // chessops encodes castling as king-takes-rook; the board marks the king's real destination.
    const castle = child.data.san.startsWith('O-O')
    const to = castle ? `${child.data.san.startsWith('O-O-O') ? 'c' : 'g'}${from[1]}` : makeSquare(move.to)
    const san = makeSanAndPlay(after, move)
    return {
      fen: makeFen(after.toSetup()),
      san,
      from,
      to,
      before: commentTexts(child.data.startingComments),
      comments: commentTexts(child.data.comments),
      nags: child.data.nags ?? [],
      children: readMoves(child, after, ply + 1),
    }
  })
}

/**
 * Reads the first game in a PGN as a tree: main line, variations, comments and annotation glyphs.
 * Unfinished games (result "*") are fine. `ply` in a failure counts half-moves from the start of the game.
 */
export function parsePgnTree(pgn: string): ParsedGame | PgnFailure {
  const game = parsePgn(pgn).at(0)
  if (!game) return { error: 'empty' }
  const setup = startingPosition(game.headers)
  if (setup.isErr) return { error: 'empty' }
  const position = setup.value as Chess
  let moves: ParsedMove[]
  try {
    moves = readMoves(game.moves, position, 1)
  } catch (error) {
    if (error instanceof IllegalSan) return { error: 'illegal', san: error.san, ply: error.ply }
    throw error
  }
  if (moves.length === 0) return { error: 'empty' }
  const header = (name: string) => {
    const value = game.headers.get(name)
    return value && value !== '?' ? value : undefined
  }
  return {
    start: makeFen(position.toSetup()),
    moves,
    comments: commentTexts(game.comments),
    white: header('White'),
    black: header('Black'),
    result: header('Result'),
  }
}

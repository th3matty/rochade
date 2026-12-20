import { Chess } from 'chessops/chess'
import { chessgroundDests } from 'chessops/compat'
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen'
import { parsePgn, startingPosition } from 'chessops/pgn'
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

/**
 * Plays a move given as two squares and returns the new FEN and the move in SAN, or null if illegal.
 * Pawns reaching the last rank promote to a queen.
 */
export function playMove(fen: string, from: string, to: string): { fen: string; san: string } | null {
  const position = load(fen)
  const fromSquare = parseSquare(from)
  const toSquare = parseSquare(to)
  if (!position || fromSquare === undefined || toSquare === undefined) return null
  const isPawn = position.board.get(fromSquare)?.role === 'pawn'
  const lastRank = to.endsWith('8') || to.endsWith('1')
  const move = { from: fromSquare, to: toSquare, promotion: isPawn && lastRank ? ('queen' as const) : undefined }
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

export type ParsedGame = {
  start: string
  steps: GameStep[]
  white?: string
  black?: string
  result?: string
}

export type PgnFailure = { error: 'empty' } | { error: 'illegal'; san: string; ply: number }

/**
 * Reads the main line of the first game in a PGN. Variations and comments are skipped for now.
 * Unfinished games (result "*") are fine.
 */
export function parsePgnMainline(pgn: string): ParsedGame | PgnFailure {
  const game = parsePgn(pgn).at(0)
  if (!game) return { error: 'empty' }
  const setup = startingPosition(game.headers)
  if (setup.isErr) return { error: 'empty' }
  const position = setup.value
  const start = makeFen(position.toSetup())
  const steps: GameStep[] = []
  for (const node of game.moves.mainline()) {
    const move = parseSan(position, node.san)
    if (!move) return { error: 'illegal', san: node.san, ply: steps.length + 1 }
    const from = 'from' in move ? makeSquare(move.from) : makeSquare(move.to)
    // chessops encodes castling as king-takes-rook; the board marks the king's real destination.
    const castle = node.san.startsWith('O-O')
    const to = castle ? `${node.san.startsWith('O-O-O') ? 'c' : 'g'}${from[1]}` : makeSquare(move.to)
    const san = makeSanAndPlay(position, move)
    steps.push({ fen: makeFen(position.toSetup()), san, from, to })
  }
  if (steps.length === 0) return { error: 'empty' }
  const header = (name: string) => {
    const value = game.headers.get(name)
    return value && value !== '?' ? value : undefined
  }
  return { start, steps, white: header('White'), black: header('Black'), result: header('Result') }
}

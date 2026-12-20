import { useMemo, useReducer } from 'react'
import {
  INITIAL_FEN,
  parsePgnMainline,
  playMove,
  viewPosition,
  type GameStep,
  type PositionView,
} from '@/features/board/position'

type Players = { white?: string; black?: string; result?: string }

type State = {
  start: string
  steps: GameStep[]
  /** Number of moves played on the board: 0 is the starting position, steps.length the end. */
  cursor: number
  players: Players
}

type Action =
  | { type: 'move'; from: string; to: string }
  | { type: 'goto'; cursor: number }
  | { type: 'load'; start: string; steps: GameStep[]; players: Players }

const EMPTY: State = { start: INITIAL_FEN, steps: [], cursor: 0, players: {} }

function fenAt(state: State, cursor: number): string {
  return cursor === 0 ? state.start : (state.steps.at(cursor - 1)?.fen ?? state.start)
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'move': {
      const next = state.steps.at(state.cursor)
      // Replaying the game's own next move just steps forward.
      if (next && next.from === action.from && next.to === action.to) return { ...state, cursor: state.cursor + 1 }
      const result = playMove(fenAt(state, state.cursor), action.from, action.to)
      if (!result) return state
      // A different move replaces the rest of the line until variations exist.
      const steps = [...state.steps.slice(0, state.cursor), { ...result, from: action.from, to: action.to }]
      return { ...state, steps, cursor: steps.length }
    }
    case 'goto':
      return { ...state, cursor: Math.max(0, Math.min(state.steps.length, action.cursor)) }
    case 'load':
      return { start: action.start, steps: action.steps, cursor: 0, players: action.players }
  }
}

export type LoadResult = { ok: true } | { ok: false; reason: 'invalid' } | { ok: false; reason: 'illegal'; san: string; ply: number }

/** A single line of moves with a cursor. Variations arrive with the game viewer. */
export function useGame() {
  const [state, dispatch] = useReducer(reducer, EMPTY)
  const fen = fenAt(state, state.cursor)
  // Every FEN in the state came from viewPosition, playMove or the PGN reader, so it is valid here.
  const view = useMemo(() => viewPosition(fen) as PositionView, [fen])
  const last = state.cursor > 0 ? state.steps.at(state.cursor - 1) : undefined
  const lastMove = useMemo<[string, string] | undefined>(() => (last ? [last.from, last.to] : undefined), [last])

  return {
    view,
    lastMove,
    steps: state.steps,
    cursor: state.cursor,
    players: state.players,
    move: (from: string, to: string) => dispatch({ type: 'move', from, to }),
    goTo: (cursor: number) => dispatch({ type: 'goto', cursor }),
    reset: () => dispatch({ type: 'load', ...EMPTY }),
    /** Accepts a FEN (one position) or a PGN (a game with its moves). */
    load: (input: string): LoadResult => {
      const text = input.trim()
      const position = viewPosition(text)
      if (position) {
        dispatch({ type: 'load', start: position.fen, steps: [], players: {} })
        return { ok: true }
      }
      const game = parsePgnMainline(text)
      if ('error' in game) {
        return game.error === 'illegal' ? { ok: false, reason: 'illegal', san: game.san, ply: game.ply } : { ok: false, reason: 'invalid' }
      }
      const { start, steps, ...players } = game
      dispatch({ type: 'load', start, steps, players })
      return { ok: true }
    },
  }
}

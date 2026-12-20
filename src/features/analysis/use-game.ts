import { useMemo, useReducer } from 'react'
import { INITIAL_FEN, parsePgnTree, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { addMove, emptyTree, lineEnd, ROOT, sibling, treeFromGame, type GameTree } from './game-tree'

type Players = { white?: string; black?: string; result?: string }

type State = {
  tree: GameTree
  /** Id of the node whose position is on the board. */
  cursor: number
  players: Players
  /** Counts loaded games, so results computed for one game are not shown for the next. */
  version: number
  /** Id of the library game this tree was loaded from, if any. */
  sourceId?: string
}

type Action =
  | { type: 'move'; from: string; to: string; promotion?: PromotionPiece }
  | { type: 'goto'; cursor: number }
  | { type: 'step'; to: 'previous' | 'next' | 'first' | 'last' | 'variationBefore' | 'variationAfter' }
  | { type: 'load'; tree: GameTree; players: Players; sourceId?: string }

const EMPTY: State = { tree: emptyTree(INITIAL_FEN), cursor: ROOT, players: {}, version: 0 }

function reducer(state: State, action: Action): State {
  const { tree, cursor } = state
  switch (action.type) {
    case 'move': {
      const result = addMove(tree, cursor, action.from, action.to, action.promotion)
      return result ? { ...state, ...result } : state
    }
    case 'goto':
      return tree.nodes[action.cursor] ? { ...state, cursor: action.cursor } : state
    case 'step': {
      const node = tree.nodes[cursor]
      const target = {
        previous: node.parent ?? cursor,
        next: node.children.at(0) ?? cursor,
        first: ROOT,
        last: lineEnd(tree, cursor),
        variationBefore: sibling(tree, cursor, -1),
        variationAfter: sibling(tree, cursor, 1),
      }[action.to]
      return { ...state, cursor: target }
    }
    case 'load':
      return { tree: action.tree, cursor: ROOT, players: action.players, version: state.version + 1, sourceId: action.sourceId }
  }
}

export type LoadResult = { ok: true } | { ok: false; reason: 'invalid' } | { ok: false; reason: 'illegal'; san: string; ply: number }

/** A game as a move tree with a cursor. Moves played on the board that leave the game become variations. */
export function useGame() {
  const [state, dispatch] = useReducer(reducer, EMPTY)
  const node = state.tree.nodes[state.cursor]
  // Every FEN in the tree came from viewPosition, playMove or the PGN reader, so it is valid here.
  const view = useMemo(() => viewPosition(node.fen) as PositionView, [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(
    () => (node.from && node.to ? [node.from, node.to] : undefined),
    [node.from, node.to],
  )

  return {
    view,
    lastMove,
    tree: state.tree,
    cursor: state.cursor,
    atStart: node.parent === null,
    atEnd: node.children.length === 0,
    players: state.players,
    version: state.version,
    sourceId: state.sourceId,
    move: (from: string, to: string, promotion?: PromotionPiece) => dispatch({ type: 'move', from, to, promotion }),
    goTo: (cursor: number) => dispatch({ type: 'goto', cursor }),
    step: (to: Extract<Action, { type: 'step' }>['to']) => dispatch({ type: 'step', to }),
    reset: () => dispatch({ type: 'load', tree: EMPTY.tree, players: {} }),
    /** Accepts a FEN (one position) or a PGN (a game with its moves). `sourceId` names the library game it came from. */
    load: (input: string, sourceId?: string): LoadResult => {
      const text = input.trim()
      const position = viewPosition(text)
      if (position) {
        dispatch({ type: 'load', tree: emptyTree(position.fen), players: {} })
        return { ok: true }
      }
      const game = parsePgnTree(text)
      if ('error' in game) {
        return game.error === 'illegal' ? { ok: false, reason: 'illegal', san: game.san, ply: game.ply } : { ok: false, reason: 'invalid' }
      }
      const { white, black, result } = game
      dispatch({ type: 'load', tree: treeFromGame(game), players: { white, black, result }, sourceId })
      return { ok: true }
    },
  }
}

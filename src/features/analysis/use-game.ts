import { useMemo, useReducer } from 'react'
import { INITIAL_FEN, parsePgnTree, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { addMove, emptyTree, moveUp, onMainLine, removeFrom, ROOT, stepFrom, treeFromGame, variationStart, type GameTree, type TreeStep } from './game-tree'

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
  /** Id of the line of the fetched game this tree was read from, if any. Such a game is not stored. */
  onlineId?: string
  /** Counts the changes made to the tree since it was loaded: moves added, lines removed or reordered. */
  edits: number
}

type Action =
  | { type: 'move'; from: string; to: string; promotion?: PromotionPiece }
  | { type: 'goto'; cursor: number }
  | { type: 'step'; to: TreeStep }
  | { type: 'remove' }
  | { type: 'promote' }
  | { type: 'load'; tree: GameTree; players: Players; sourceId?: string; onlineId?: string }

const EMPTY: State = { tree: emptyTree(INITIAL_FEN), cursor: ROOT, players: {}, version: 0, edits: 0 }

/** The game as played is not to be changed: only what was added to it can be removed. */
function canRemove(tree: GameTree, cursor: number): boolean {
  return cursor !== ROOT && !onMainLine(tree, cursor)
}

/** The variation the cursor is in can move up, but never ahead of the game as played. */
function promotable(tree: GameTree, cursor: number): number | null {
  const start = variationStart(tree, cursor)
  if (start === null) return null
  const choices = tree.nodes[tree.nodes[start].parent!].children
  const index = choices.indexOf(start)
  return index > 1 || (index === 1 && !onMainLine(tree, choices[0])) ? start : null
}

function reducer(state: State, action: Action): State {
  const { tree, cursor } = state
  switch (action.type) {
    case 'move': {
      const result = addMove(tree, cursor, action.from, action.to, action.promotion)
      // A move that is already in the tree is only followed.
      return result ? { ...state, ...result, edits: state.edits + (result.tree === tree ? 0 : 1) } : state
    }
    case 'remove': {
      const result = canRemove(tree, cursor) ? removeFrom(tree, cursor) : null
      return result ? { ...state, ...result, edits: state.edits + 1 } : state
    }
    case 'promote': {
      const start = promotable(tree, cursor)
      const moved = start === null ? null : moveUp(tree, start)
      return moved ? { ...state, tree: moved, edits: state.edits + 1 } : state
    }
    case 'goto':
      return tree.nodes[action.cursor] ? { ...state, cursor: action.cursor } : state
    case 'step':
      return { ...state, cursor: stepFrom(tree, cursor, action.to) }
    case 'load':
      return { tree: action.tree, cursor: ROOT, players: action.players, version: state.version + 1, sourceId: action.sourceId, onlineId: action.onlineId, edits: 0 }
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
    onlineId: state.onlineId,
    edits: state.edits,
    /** Whether the move under the cursor was added to the game and can be removed with what follows it. */
    canRemove: canRemove(state.tree, state.cursor),
    /** Whether the variation under the cursor can move one place up. */
    canPromote: promotable(state.tree, state.cursor) !== null,
    removeFromHere: () => dispatch({ type: 'remove' }),
    promote: () => dispatch({ type: 'promote' }),
    move: (from: string, to: string, promotion?: PromotionPiece) => dispatch({ type: 'move', from, to, promotion }),
    goTo: (cursor: number) => dispatch({ type: 'goto', cursor }),
    step: (to: TreeStep) => dispatch({ type: 'step', to }),
    reset: () => dispatch({ type: 'load', tree: EMPTY.tree, players: {} }),
    /** Accepts a FEN (one position) or a PGN (a game with its moves). `sourceId` names the library game it came from, `onlineId` the line of a fetched game. */
    load: (input: string, sourceId?: string, onlineId?: string): LoadResult => {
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
      dispatch({ type: 'load', tree: treeFromGame(game), players: { white, black, result }, sourceId, onlineId })
      return { ok: true }
    },
  }
}

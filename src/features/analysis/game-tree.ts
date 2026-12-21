import { playMove, type ExportMove, type ParsedGame, type ParsedMove, type PromotionPiece, type Shape } from '@/features/board/position'

/**
 * A game as a tree of positions. Node 0 is the starting position; every other node is the position
 * after one move. `children[0]` continues the line, further children are variations.
 * Trees are never mutated: adding a move returns a new tree.
 */

export type TreeNode = {
  id: number
  parent: number | null
  children: number[]
  fen: string
  /** Half-moves since the start of the game: 1 after White's first move, 2 after Black's. */
  ply: number
  /** The move that led here; missing on the root. */
  san?: string
  from?: string
  to?: string
  before: string[]
  comments: string[]
  nags: number[]
  /** Arrows and circles drawn on the position; only moves read from a PGN have them. */
  shapes?: Shape[]
}

export type GameTree = { nodes: TreeNode[] }

export const ROOT = 0

/** Half-moves played before this position, read from the FEN's side to move and move number. */
function plyOfFen(fen: string): number {
  const fields = fen.split(' ')
  const fullmoves = Number(fields[5]) || 1
  return (fullmoves - 1) * 2 + (fields[1] === 'b' ? 1 : 0)
}

export function emptyTree(fen: string): GameTree {
  return { nodes: [{ id: ROOT, parent: null, children: [], fen, ply: plyOfFen(fen), before: [], comments: [], nags: [] }] }
}

export function treeFromGame(game: ParsedGame): GameTree {
  const tree = emptyTree(game.start)
  const { nodes } = tree
  nodes[ROOT].comments = game.comments
  const add = (moves: ParsedMove[], parent: TreeNode) => {
    for (const move of moves) {
      const { children, ...data } = move
      const node: TreeNode = { ...data, id: nodes.length, parent: parent.id, children: [], ply: parent.ply + 1 }
      nodes.push(node)
      parent.children.push(node.id)
      add(children, node)
    }
  }
  add(game.moves, nodes[ROOT])
  return tree
}

/**
 * Plays a move from the position at `at`. A move already in the tree is followed; a new one becomes
 * the continuation, or a variation when the position already has one. Null when the move is illegal.
 */
export function addMove(
  tree: GameTree,
  at: number,
  from: string,
  to: string,
  promotion?: PromotionPiece,
): { tree: GameTree; cursor: number } | null {
  const parent = tree.nodes[at]
  const played = playMove(parent.fen, from, to, promotion)
  if (!played) return null
  // The notation tells promotions to different pieces apart, which the two squares do not.
  const existing = parent.children.find((id) => tree.nodes[id].san === played.san)
  if (existing !== undefined) return { tree, cursor: existing }
  const id = tree.nodes.length
  const node: TreeNode = { ...played, id, parent: at, children: [], from, to, ply: parent.ply + 1, before: [], comments: [], nags: [] }
  const nodes = tree.nodes.map((other) => (other.id === at ? { ...other, children: [...other.children, id] } : other))
  nodes.push(node)
  return { tree: { nodes }, cursor: id }
}

/** Whether the move belongs to the game as it was played: the line that takes the first choice in every position. */
export function onMainLine(tree: GameTree, id: number): boolean {
  for (let node = tree.nodes[id]; node.parent !== null; node = tree.nodes[node.parent]) {
    if (tree.nodes[node.parent].children[0] !== node.id) return false
  }
  return true
}

/** The move with which the line through `id` leaves another line: going back, the nearest move that is not the first choice in its position. Null on the main line. */
export function variationStart(tree: GameTree, id: number): number | null {
  for (let node = tree.nodes[id]; node.parent !== null; node = tree.nodes[node.parent]) {
    if (tree.nodes[node.parent].children[0] !== node.id) return node.id
  }
  return null
}

/**
 * Removes a move and everything that follows it. A node's id is its place in the list, so the
 * remaining nodes are numbered anew; the cursor goes to the move before. Null for the starting position.
 */
export function removeFrom(tree: GameTree, id: number): { tree: GameTree; cursor: number } | null {
  const first = tree.nodes[id]
  if (!first || first.parent === null) return null
  const gone = new Set<number>()
  const mark = (node: number) => {
    gone.add(node)
    for (const child of tree.nodes[node].children) mark(child)
  }
  mark(id)
  const kept = tree.nodes.filter((node) => !gone.has(node.id))
  const renumbered = new Map(kept.map((node, index) => [node.id, index]))
  const nodes = kept.map((node) => ({
    ...node,
    id: renumbered.get(node.id)!,
    parent: node.parent === null ? null : renumbered.get(node.parent)!,
    children: node.children.filter((child) => !gone.has(child)).map((child) => renumbered.get(child)!),
  }))
  return { tree: { nodes }, cursor: renumbered.get(first.parent)! }
}

/** Moves a move one place up among the choices in its position. Null when it is the first choice already. */
export function moveUp(tree: GameTree, id: number): GameTree | null {
  const parent = tree.nodes[id]?.parent
  if (parent === null || parent === undefined) return null
  const children = [...tree.nodes[parent].children]
  const index = children.indexOf(id)
  if (index < 1) return null
  ;[children[index - 1], children[index]] = [children[index], children[index - 1]]
  return { nodes: tree.nodes.map((node) => (node.id === parent ? { ...node, children } : node)) }
}

/** The tree's moves in the shape the PGN writer takes. */
export function exportMoves(tree: GameTree, from: number = ROOT): ExportMove[] {
  return tree.nodes[from].children.map((id) => {
    const { san, before, comments, nags, shapes } = tree.nodes[id]
    return { san: san ?? '', before, comments, nags, shapes: shapes ?? [], children: exportMoves(tree, id) }
  })
}

/** The end of the line that continues from `id`. */
export function lineEnd(tree: GameTree, id: number): number {
  let node = tree.nodes[id]
  while (node.children.length > 0) node = tree.nodes[node.children[0]]
  return node.id
}

/** The next variation at the same point (`step` 1) or the previous one (-1); `id` itself when there is none. */
export function sibling(tree: GameTree, id: number, step: 1 | -1): number {
  const parent = tree.nodes[id].parent
  if (parent === null) return id
  const siblings = tree.nodes[parent].children
  return siblings[siblings.indexOf(id) + step] ?? id
}

export type TreeStep = 'previous' | 'next' | 'first' | 'last' | 'variationBefore' | 'variationAfter'

/** Where a navigation step from `id` leads; `id` itself when there is nowhere to go. */
export function stepFrom(tree: GameTree, id: number, to: TreeStep): number {
  const node = tree.nodes[id]
  switch (to) {
    case 'previous':
      return node.parent ?? id
    case 'next':
      return node.children.at(0) ?? id
    case 'first':
      return ROOT
    case 'last':
      return lineEnd(tree, id)
    case 'variationBefore':
      return sibling(tree, id, -1)
    case 'variationAfter':
      return sibling(tree, id, 1)
  }
}

const GLYPHS: Record<number, string> = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' }

/** "!", "??" and the like for a move's annotation glyphs. */
export function glyphs(nags: number[]): string {
  return nags.map((nag) => GLYPHS[nag] ?? '').join('')
}

/** "12." before a white move, "12…" before a black one. */
export function moveNumber(ply: number): string {
  const number = Math.ceil(ply / 2)
  return ply % 2 === 1 ? `${number}.` : `${number}…`
}

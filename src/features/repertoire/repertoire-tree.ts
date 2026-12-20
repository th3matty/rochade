import { emptyTree, moveNumber, ROOT, type GameTree, type TreeNode } from '@/features/analysis/game-tree'
import { INITIAL_FEN, playMove, type PromotionPiece } from '@/features/board/position'

/** A repertoire's stored moves as a move tree, and what is needed to store a new move. */

export type MoveRow = {
  id: string
  parent_id: string | null
  san: string
  uci: string
  from_epd: string
  to_epd: string
  comment: string | null
  nags: number[]
  sort: number
  created_at: string
}

export type RepertoireTree = {
  tree: GameTree
  /** Row id per node id; undefined for the starting position. */
  rowIds: (string | undefined)[]
  nodeOf: Map<string, number>
}

const PROMOTION: Record<string, PromotionPiece> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }

/** The position without move counters, so the same position reached by different move orders compares equal. */
export function epdOf(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ')
}

/** Builds the tree from rows in any order. Rows whose move does not fit their position are left out with what follows. */
export function buildRepertoireTree(rows: MoveRow[]): RepertoireTree {
  const tree = emptyTree(INITIAL_FEN)
  const rowIds: (string | undefined)[] = [undefined]
  const nodeOf = new Map<string, number>()
  const byParent = new Map<string | null, MoveRow[]>()
  for (const row of rows) byParent.set(row.parent_id, [...(byParent.get(row.parent_id) ?? []), row])

  const add = (parentRow: string | null, parent: TreeNode) => {
    const children = (byParent.get(parentRow) ?? []).toSorted((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at))
    for (const row of children) {
      const from = row.uci.slice(0, 2)
      const to = row.uci.slice(2, 4)
      const played = playMove(parent.fen, from, to, PROMOTION[row.uci[4]])
      if (!played) continue
      const node: TreeNode = {
        ...played,
        id: tree.nodes.length,
        parent: parent.id,
        children: [],
        from,
        to,
        ply: parent.ply + 1,
        before: [],
        comments: row.comment ? [row.comment] : [],
        nags: row.nags,
      }
      tree.nodes.push(node)
      parent.children.push(node.id)
      rowIds.push(row.id)
      nodeOf.set(row.id, node.id)
      add(row.id, node)
    }
  }
  add(null, tree.nodes[ROOT])
  return { tree, rowIds, nodeOf }
}

export type NewMove = { from_epd: string; san: string; uci: string; to_epd: string; sort: number }

/**
 * What to do with a move played at node `at`: follow a move that is already there, or store a new one.
 * Null when the move is illegal.
 */
export function planMove(
  tree: GameTree,
  at: number,
  from: string,
  to: string,
  promotion?: PromotionPiece,
): { existing: number } | { insert: NewMove } | null {
  const parent = tree.nodes[at]
  const played = playMove(parent.fen, from, to, promotion)
  if (!played) return null
  const existing = parent.children.find((id) => tree.nodes[id].san === played.san)
  if (existing !== undefined) return { existing }
  const promoted = played.san.match(/=([QRBN])/)?.[1].toLowerCase() ?? ''
  return {
    insert: {
      from_epd: epdOf(parent.fen),
      san: played.san,
      uci: `${from}${to}${promoted}`,
      to_epd: epdOf(played.fen),
      sort: parent.children.length,
    },
  }
}

/** Other moves in the tree that reach the same position as `id`: the same spot by another move order. */
export function transpositions(tree: GameTree, id: number): number[] {
  const epd = epdOf(tree.nodes[id].fen)
  return tree.nodes.filter((node) => node.id !== id && epdOf(node.fen) === epd).map((node) => node.id)
}

/** The moves leading to a node as text, e.g. "1. d4 Nf6 2. c4". */
export function lineText(tree: GameTree, id: number): string {
  const parts: string[] = []
  for (let node = tree.nodes[id]; node.parent !== null; node = tree.nodes[node.parent]) {
    const first = tree.nodes[node.parent].parent === null
    parts.unshift(node.ply % 2 === 1 || first ? `${moveNumber(node.ply)} ${node.san}` : node.san!)
  }
  return parts.join(' ')
}

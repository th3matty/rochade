import { emptyTree, moveNumber, ROOT, type GameTree, type TreeNode } from '@/features/analysis/game-tree'
import { INITIAL_FEN, playMove, type Color, type ExportMove, type ParsedGame, type ParsedMove, type PromotionPiece, type Shape } from '@/features/board/position'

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
  shapes: Shape[]
  sort: number
  created_at: string
}

export type RepertoireTree = {
  tree: GameTree
  /** Row id per node id; undefined for the starting position. */
  rowIds: (string | undefined)[]
  nodeOf: Map<string, number>
  /** The stored row per node id; undefined for the starting position. */
  rows: (MoveRow | undefined)[]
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
  const kept: (MoveRow | undefined)[] = [undefined]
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
      kept.push(row)
      nodeOf.set(row.id, node.id)
      add(row.id, node)
    }
  }
  add(null, tree.nodes[ROOT])
  return { tree, rowIds, nodeOf, rows: kept }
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

/**
 * Moves a move one place earlier (`step` -1) or later (1) among the moves from the same position.
 * Returns the rows whose order number changes; empty when the move is already at that end.
 */
export function planReorder(built: RepertoireTree, id: number, step: 1 | -1): { id: string; sort: number }[] {
  const parent = built.tree.nodes[id].parent
  if (parent === null) return []
  const order = [...built.tree.nodes[parent].children]
  const from = order.indexOf(id)
  const to = from + step
  if (to < 0 || to >= order.length) return []
  order[from] = order[to]
  order[to] = id
  // Every sibling gets its place as number, which also repairs gaps left by deleted moves.
  return order.flatMap((nodeId, index) => (built.rows[nodeId]!.sort === index ? [] : [{ id: built.rowIds[nodeId]!, sort: index }]))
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

/** A row to insert, with its id chosen up front so that moves after it can point at it. */
export type ImportRow = NewMove & { id: string; parent_id: string | null; comment: string | null; nags: number[]; shapes: Shape[] }

/**
 * The rows that add the given games to a repertoire. Moves that are already there are followed,
 * so importing the same lines twice adds nothing; a parent always comes before its children.
 * Games that do not start from the standard position are left out and counted.
 */
export function planImport(built: RepertoireTree, games: ParsedGame[], newId: () => string): { rows: ImportRow[]; skipped: number } {
  const rows: ImportRow[] = []
  let skipped = 0
  // What exists per position, counting the rows planned so far: san -> row id, and how many moves there are.
  const known = new Map<string | null, Map<string, string>>()
  built.tree.nodes.forEach((node) => {
    const sans = new Map<string, string>()
    for (const child of node.children) sans.set(built.tree.nodes[child].san!, built.rowIds[child]!)
    known.set(built.rowIds[node.id] ?? null, sans)
  })

  const merge = (moves: ParsedMove[], parentId: string | null, parentFen: string) => {
    for (const move of moves) {
      const siblings = known.get(parentId) ?? new Map<string, string>()
      known.set(parentId, siblings)
      let id = siblings.get(move.san)
      if (!id) {
        id = newId()
        const promoted = move.san.match(/=([QRBN])/)?.[1].toLowerCase() ?? ''
        rows.push({
          id,
          parent_id: parentId,
          from_epd: epdOf(parentFen),
          san: move.san,
          uci: `${move.from}${move.to}${promoted}`,
          to_epd: epdOf(move.fen),
          comment: [...move.before, ...move.comments].join(' ') || null,
          nags: move.nags,
          shapes: move.shapes,
          sort: siblings.size,
        })
        siblings.set(move.san, id)
      }
      merge(move.children, id, move.fen)
    }
  }

  for (const game of games) {
    if (epdOf(game.start) !== epdOf(INITIAL_FEN)) skipped += 1
    else merge(game.moves, null, game.start)
  }
  return { rows, skipped }
}

/** The repertoire as moves to write out as PGN. */
export function exportMoves(built: RepertoireTree): ExportMove[] {
  const from = (id: number): ExportMove[] =>
    built.tree.nodes[id].children.map((child) => {
      const node = built.tree.nodes[child]
      return { san: node.san!, comments: node.comments, nags: node.nags, shapes: built.rows[child]?.shapes ?? [], children: from(child) }
    })
  return from(ROOT)
}

/** True when the move that led to this node was played by `color`. */
export function isOwnMove(node: TreeNode, color: Color): boolean {
  return node.parent !== null && (node.ply % 2 === 1) === (color === 'white')
}

/**
 * The next line to learn: the path from the first move to the end of the line that holds the first
 * of your moves without a card. Null when every one of your moves has a card.
 */
export function nextLesson(built: RepertoireTree, color: Color, learned: ReadonlySet<string>): number[] | null {
  const { tree, rowIds } = built
  const find = (id: number): number | null => {
    for (const child of tree.nodes[id].children) {
      if (isOwnMove(tree.nodes[child], color) && !learned.has(rowIds[child]!)) return child
      const deeper = find(child)
      if (deeper !== null) return deeper
    }
    return null
  }
  const target = find(ROOT)
  if (target === null) return null
  const path: number[] = []
  for (let node = tree.nodes[target]; node.parent !== null; node = tree.nodes[node.parent]) path.unshift(node.id)
  for (let next = tree.nodes[target].children.at(0); next !== undefined; next = tree.nodes[next].children.at(0)) path.push(next)
  // A line ends with your own move: there is nothing to learn from an opponent move without a reply.
  while (path.length > 0 && !isOwnMove(tree.nodes[path.at(-1)!], color)) path.pop()
  return path
}

/**
 * The rows that add a line tried out beside the repertoire. `tried` is a tree of its own that
 * starts in the position of the repertoire's node `from`; the line is the one leading to its
 * node `to`. Moves the repertoire already has are followed, so only what is new is added, each
 * new move after the last one the repertoire has. `last` is the row of the line's final move,
 * new or not; null when the line is empty and starts at the first position.
 */
export function planTriedLine(built: RepertoireTree, from: number, tried: GameTree, to: number, newId: () => string): { rows: ImportRow[]; last: string | null } {
  const line: TreeNode[] = []
  for (let node = tried.nodes[to]; node.parent !== null; node = tried.nodes[node.parent]) line.unshift(node)
  const rows: ImportRow[] = []
  /** Where the line stands in the repertoire; undefined once it has left it. */
  let at: number | undefined = from
  let parentId = built.rowIds[from] ?? null
  let parentFen = built.tree.nodes[from].fen
  for (const move of line) {
    const known: number | undefined = at === undefined ? undefined : built.tree.nodes[at].children.find((child) => built.tree.nodes[child].san === move.san)
    if (known !== undefined) {
      parentId = built.rowIds[known]!
    } else {
      const id = newId()
      const promoted = move.san!.match(/=([QRBN])/)?.[1].toLowerCase() ?? ''
      // The first new move comes after the moves its position already has; the ones after it stand alone.
      const sort = at === undefined ? 0 : built.tree.nodes[at].children.length
      rows.push({ id, parent_id: parentId, from_epd: epdOf(parentFen), san: move.san!, uci: `${move.from}${move.to}${promoted}`, to_epd: epdOf(move.fen), comment: null, nags: [], shapes: [], sort })
      parentId = id
    }
    at = known
    parentFen = move.fen
  }
  return { rows, last: parentId }
}

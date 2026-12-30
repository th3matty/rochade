import { moveNumber, ROOT, type GameTree } from '@/features/analysis/game-tree'
import type { Color } from '@/features/board/position'
import { positionKey, type OpeningNames } from './opening-names'
import { epdOf, isOwnMove, lineText, type RepertoireTree } from './repertoire-tree'

/**
 * Pure logic of the repertoire section on the Today page: the lines of a repertoire, sorted by
 * the opening they belong to, with what is learned and what is due in each.
 */

export type Line = {
  /** The row of the line's last move; it names the line in an address. */
  id: string
  /** The opening as the list names it at the deepest point of the line, e.g. "Italian Game: Giuoco Piano"; null when the list knows none of its positions. */
  name: string | null
  /** The moves as text, e.g. "1. e4 e5 2. Nf3". */
  moves: string
  /** The rows of the own moves in the line, first move first. */
  own: string[]
  learned: number
  due: number
}

export type Opening = {
  /** The family the lines share: "Italian Game", or the first move where the list has no name. */
  name: string
  lines: Line[]
  /** Own moves in all its lines, each counted once. */
  own: string[]
  learned: number
  due: number
}

/** The part of an opening's name its variations share: "Sicilian Defense" of "Sicilian Defense: Najdorf Variation". */
export function family(name: string): string {
  return name.split(':')[0].trim()
}

/** The paths from the first move to the end of every line; a line ends with an own move. */
export function linePaths(tree: GameTree, color: Color): number[][] {
  const paths: number[][] = []
  const seen = new Set<number>()
  const walk = (id: number, path: number[]) => {
    const node = tree.nodes[id]
    if (node.children.length > 0) return node.children.forEach((child) => walk(child, [...path, child]))
    // An opponent's move without a reply teaches nothing; two lines that differ only there are one.
    while (path.length > 0 && !isOwnMove(tree.nodes[path.at(-1)!], color)) path = path.slice(0, -1)
    const end = path.at(-1)
    if (end === undefined || seen.has(end)) return
    seen.add(end)
    paths.push(path)
  }
  walk(ROOT, [])
  return paths
}

/**
 * The lines of a repertoire by opening, in the order the repertoire holds them. `cards` gives
 * the time a learned move is due, by its row; a move without an entry has no card yet.
 */
export function openingsOf(built: RepertoireTree, color: Color, cards: ReadonlyMap<string, string>, names: OpeningNames, now: Date): Opening[] {
  const { tree, rowIds } = built
  const time = now.getTime()
  const isDue = (row: string) => cards.has(row) && new Date(cards.get(row)!).getTime() <= time
  const count = (own: string[]) => ({ learned: own.filter((row) => cards.has(row)).length, due: own.filter(isDue).length })
  const openings = new Map<string, { lines: Line[]; own: Set<string> }>()
  for (const path of linePaths(tree, color)) {
    let name: string | null = null
    for (const id of path) name = names[positionKey(epdOf(tree.nodes[id].fen))] ?? name
    const own = path.filter((id) => isOwnMove(tree.nodes[id], color)).map((id) => rowIds[id]!)
    const first = tree.nodes[path[0]]
    const group = name ? family(name) : `${moveNumber(first.ply)} ${first.san}`
    const opening = openings.get(group) ?? { lines: [], own: new Set<string>() }
    openings.set(group, opening)
    opening.lines.push({ id: rowIds[path.at(-1)!]!, name, moves: lineText(tree, path.at(-1)!), own, ...count(own) })
    for (const row of own) opening.own.add(row)
  }
  return [...openings].map(([name, { lines, own }]) => ({ name, lines, own: [...own], ...count([...own]) }))
}

/** The path of the line that ends with the row `id`; null when the repertoire has no such move. */
export function pathTo(built: RepertoireTree, id: string): number[] | null {
  const end = built.nodeOf.get(id)
  if (end === undefined) return null
  const path: number[] = []
  for (let node = built.tree.nodes[end]; node.parent !== null; node = built.tree.nodes[node.parent]) path.unshift(node.id)
  return path
}

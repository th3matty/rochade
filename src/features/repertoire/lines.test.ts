import { describe, expect, it } from 'vitest'
import { playMove, INITIAL_FEN } from '@/features/board/position'
import { family, linePaths, openingsOf, pathTo } from './lines'
import { loadOpeningNames, positionKey } from './opening-names'
import { buildRepertoireTree, epdOf, type MoveRow } from './repertoire-tree'

let clock = 0
function row(id: string, parent_id: string | null, uci: string, sort = 0): MoveRow {
  clock += 1
  return { id, parent_id, san: '', uci, from_epd: '', to_epd: '', comment: null, nags: [], shapes: [], sort, created_at: `2026-12-30T00:00:${String(clock).padStart(2, '0')}Z` }
}

// White: 1. e4 e5 2. Nf3 Nc6 3. Bc4 (Bc5 4. c3 | Nf6), 1. e4 c5 2. Nf3, and 1. e4 a6 without a reply.
const rows = [
  row('e4', null, 'e2e4'),
  row('e5', 'e4', 'e7e5', 0),
  row('nf3', 'e5', 'g1f3'),
  row('nc6', 'nf3', 'b8c6'),
  row('bc4', 'nc6', 'f1c4'),
  row('bc5', 'bc4', 'f8c5', 0),
  row('c3', 'bc5', 'c2c3'),
  row('nf6', 'bc4', 'g8f6', 1),
  row('c5', 'e4', 'c7c5', 1),
  row('nf3s', 'c5', 'g1f3'),
  row('a6', 'e4', 'a7a6', 2),
]
const built = buildRepertoireTree(rows)
const rowsOf = (path: number[]) => path.map((id) => built.rowIds[id])

describe('opening names', () => {
  it('files an opening under the position the app itself reaches', async () => {
    const names = await loadOpeningNames()
    const after = (...moves: [string, string][]) => epdOf(moves.reduce((fen, [from, to]) => playMove(fen, from, to)!.fen, INITIAL_FEN))
    expect(names[positionKey(after(['e2', 'e4'], ['c7', 'c5']))]).toBe('Sicilian Defense')
    expect(names[positionKey(after(['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4']))]).toBe('Italian Game')
    // The same position by another move order has the same name.
    expect(names[positionKey(after(['g1', 'f3'], ['b8', 'c6'], ['e2', 'e4'], ['e7', 'e5'], ['f1', 'c4']))]).toBe('Italian Game')
    expect(Object.keys(names).length).toBeGreaterThan(3000)
  })

  it('takes the family from a name', () => {
    expect(family('Sicilian Defense: Najdorf Variation, English Attack')).toBe('Sicilian Defense')
    expect(family('Italian Game')).toBe('Italian Game')
  })
})

describe('linePaths', () => {
  it('gives every line once, ending with an own move', () => {
    expect(linePaths(built.tree, 'white').map(rowsOf)).toEqual([
      ['e4', 'e5', 'nf3', 'nc6', 'bc4', 'bc5', 'c3'],
      // The line with Nf6 ends with Bc4: Black's last move has no reply to learn.
      ['e4', 'e5', 'nf3', 'nc6', 'bc4'],
      ['e4', 'c5', 'nf3s'],
      ['e4'],
    ])
  })

  it('ends a line with the own move for Black too', () => {
    expect(linePaths(built.tree, 'black').map((path) => rowsOf(path).at(-1))).toEqual(['bc5', 'nf6', 'c5', 'a6'])
  })

  it('has no line for a repertoire without moves', () => {
    expect(linePaths(buildRepertoireTree([]).tree, 'white')).toEqual([])
  })
})

describe('openingsOf', () => {
  const now = new Date('2026-12-30T12:00:00Z')
  const cards = new Map([
    ['e4', '2026-12-29T00:00:00Z'],
    ['nf3', '2027-01-05T00:00:00Z'],
    ['bc4', '2026-12-30T11:00:00Z'],
  ])

  it('sorts the lines by opening and counts what is learned and due', async () => {
    const openings = openingsOf(built, 'white', cards, await loadOpeningNames(), now)
    expect(openings.map((opening) => [opening.name, opening.lines.length, opening.own.length, opening.learned, opening.due])).toEqual([
      // e4 and Bc4 are due; e4, Nf3 and Bc4 are learned of e4, Nf3, Bc4 and c3.
      ['Italian Game', 2, 4, 3, 2],
      ['Sicilian Defense', 1, 2, 1, 1],
      ["King's Pawn Game", 1, 1, 1, 1],
    ])
    const [classical, short] = openings[0].lines
    expect(classical).toMatchObject({ id: 'c3', name: 'Italian Game: Classical Variation', moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3', own: ['e4', 'nf3', 'bc4', 'c3'], learned: 3, due: 2 })
    expect(short).toMatchObject({ id: 'bc4', name: 'Italian Game', learned: 3, due: 2 })
  })

  it('names an opening by its first move where the list knows nothing', () => {
    expect(openingsOf(built, 'white', cards, {}, now).map((opening) => [opening.name, opening.lines.length])).toEqual([['1. e4', 4]])
  })
})

describe('pathTo', () => {
  it('gives the line that ends with a move', () => {
    expect(rowsOf(pathTo(built, 'nf3s')!)).toEqual(['e4', 'c5', 'nf3s'])
    expect(pathTo(built, 'gone')).toBeNull()
  })
})

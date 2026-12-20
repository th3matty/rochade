import { describe, expect, it } from 'vitest'
import { ROOT } from '@/features/analysis/game-tree'
import { INITIAL_FEN } from '@/features/board/position'
import { buildRepertoireTree, epdOf, lineText, planMove, transpositions, type MoveRow } from './repertoire-tree'

let clock = 0
function row(id: string, parent_id: string | null, san: string, uci: string, sort = 0): MoveRow {
  clock += 1
  return { id, parent_id, san, uci, from_epd: '', to_epd: '', comment: null, nags: [], sort, created_at: `2026-12-21T00:00:${String(clock).padStart(2, '0')}Z` }
}

// 1. d4 d5 2. c4 and 1. c4 d5 2. d4 meet; 1. d4 Nf6 is a second answer.
const rows = [
  row('c4-2', 'd5', 'c4', 'c2c4'),
  row('d4', null, 'd4', 'd2d4', 0),
  row('d5', 'd4', 'd5', 'd7d5', 0),
  row('nf6', 'd4', 'Nf6', 'g8f6', 1),
  row('c4', null, 'c4', 'c2c4', 1),
  row('d5-2', 'c4', 'd5', 'd7d5'),
  row('d4-2', 'd5-2', 'd4', 'd2d4'),
]

describe('buildRepertoireTree', () => {
  const { tree, rowIds, nodeOf } = buildRepertoireTree(rows)
  const san = (ids: number[]) => ids.map((id) => tree.nodes[id].san)

  it('orders moves from the same position by sort, whatever order the rows come in', () => {
    expect(san(tree.nodes[ROOT].children)).toEqual(['d4', 'c4'])
    expect(san(tree.nodes[nodeOf.get('d4')!].children)).toEqual(['d5', 'Nf6'])
  })

  it('links nodes and rows both ways', () => {
    const node = nodeOf.get('nf6')!
    expect(rowIds[node]).toBe('nf6')
    expect(rowIds[ROOT]).toBeUndefined()
    expect(tree.nodes[node]).toMatchObject({ san: 'Nf6', from: 'g8', to: 'f6', ply: 2 })
  })

  it('keeps a comment and leaves out rows that do not fit their position', () => {
    const built = buildRepertoireTree([{ ...row('e4', null, 'e4', 'e2e4'), comment: 'King pawn' }, row('bad', 'e4', 'e5', 'e2e5'), row('after', 'bad', 'Nf3', 'g1f3')])
    expect(built.tree.nodes).toHaveLength(2)
    expect(built.tree.nodes[1].comments).toEqual(['King pawn'])
  })

  it('finds transpositions', () => {
    const viaD4 = nodeOf.get('c4-2')!
    const viaC4 = nodeOf.get('d4-2')!
    expect(transpositions(tree, viaD4)).toEqual([viaC4])
    expect(transpositions(tree, nodeOf.get('nf6')!)).toEqual([])
    expect(lineText(tree, viaC4)).toBe('1. c4 d5 2. d4')
    expect(lineText(tree, nodeOf.get('d5')!)).toBe('1. d4 d5')
  })
})

describe('planMove', () => {
  const { tree, nodeOf } = buildRepertoireTree(rows)

  it('follows a move that is already stored', () => {
    expect(planMove(tree, ROOT, 'd2', 'd4')).toEqual({ existing: nodeOf.get('d4') })
  })

  it('describes a new move for storing', () => {
    const plan = planMove(tree, ROOT, 'e2', 'e4')
    expect(plan).toEqual({
      insert: {
        from_epd: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',
        san: 'e4',
        uci: 'e2e4',
        to_epd: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
        sort: 2,
      },
    })
  })

  it('rejects an illegal move', () => {
    expect(planMove(tree, ROOT, 'e2', 'e5')).toBeNull()
  })
})

describe('epdOf', () => {
  it('drops the move counters', () => {
    expect(epdOf(INITIAL_FEN)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -')
  })
})

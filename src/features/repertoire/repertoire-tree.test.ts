import { describe, expect, it } from 'vitest'
import { addMove, emptyTree, ROOT } from '@/features/analysis/game-tree'
import { INITIAL_FEN } from '@/features/board/position'
import { parsePgnTrees, writePgn, type ParsedGame } from '@/features/board/position'
import { buildRepertoireTree, epdOf, exportMoves, lineText, nextLesson, planImport, planMove, planReorder, planTriedLine, transpositions, type MoveRow } from './repertoire-tree'

let clock = 0
function row(id: string, parent_id: string | null, san: string, uci: string, sort = 0): MoveRow {
  clock += 1
  return { id, parent_id, san, uci, from_epd: '', to_epd: '', comment: null, nags: [], shapes: [], sort, created_at: `2026-12-21T00:00:${String(clock).padStart(2, '0')}Z` }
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

describe('planImport', () => {
  const games = (pgn: string) => parsePgnTrees(pgn) as ParsedGame[]
  const ids = () => {
    let next = 0
    return () => `new-${++next}`
  }

  it('adds only what is missing and points new moves at their parents', () => {
    const built = buildRepertoireTree(rows)
    const { rows: added, skipped } = planImport(built, games('1. d4 d5 (1... Nf6 2. c4 {Main line} e6) 2. c4 e6 *'), ids())
    expect(skipped).toBe(0)
    expect(added.map((item) => [item.san, item.parent_id, item.sort])).toEqual([
      ['e6', 'c4-2', 0],
      ['c4', 'nf6', 0],
      ['e6', 'new-2', 0],
    ])
    expect(added[1].comment).toBe('Main line')
    expect(added[0].from_epd).toBe(epdOf(built.tree.nodes[built.nodeOf.get('c4-2')!].fen))
  })

  it('merges chapters that share their first moves, and adds nothing the second time', () => {
    const empty = buildRepertoireTree([])
    const study = '[Event "One"]\n\n1. e4 e5 2. Nf3 *\n\n[Event "Two"]\n\n1. e4 c5 2. Nf3 *'
    const first = planImport(empty, games(study), ids())
    expect(first.rows.map((item) => `${item.san}:${item.sort}`)).toEqual(['e4:0', 'e5:0', 'Nf3:0', 'c5:1', 'Nf3:0'])
    const stored = first.rows.map((item, index) => ({ ...item, created_at: `2026-12-21T00:00:${String(index).padStart(2, '0')}Z` }))
    expect(planImport(buildRepertoireTree(stored), games(study), ids()).rows).toEqual([])
  })

  it('leaves out games that start from another position', () => {
    const { rows: added, skipped } = planImport(buildRepertoireTree([]), games('[FEN "6k1/8/8/8/8/8/8/R5K1 w - - 0 1"]\n[SetUp "1"]\n\n1. Ra8+ *'), ids())
    expect(added).toEqual([])
    expect(skipped).toBe(1)
  })

  it('round-trips through PGN export', () => {
    const pgn = writePgn({ Event: 'Test' }, exportMoves(buildRepertoireTree(rows)))
    const again = planImport(buildRepertoireTree([]), games(pgn), ids())
    expect(again.rows).toHaveLength(rows.length)
    expect(planImport(buildRepertoireTree(rows), games(pgn), ids()).rows).toEqual([])
  })
})

describe('nextLesson', () => {
  const built = buildRepertoireTree(rows)
  const san = (path: number[] | null) => path?.map((id) => built.tree.nodes[id].san)

  it('starts with the main line and ends on your own move', () => {
    expect(san(nextLesson(built, 'white', new Set()))).toEqual(['d4', 'd5', 'c4'])
    expect(san(nextLesson(built, 'black', new Set()))).toEqual(['d4', 'd5'])
  })

  it('moves on to the next line that has an unlearned move', () => {
    expect(san(nextLesson(built, 'white', new Set(['d4', 'c4-2'])))).toEqual(['c4', 'd5', 'd4'])
    expect(san(nextLesson(built, 'black', new Set(['d5'])))).toEqual(['d4', 'Nf6'])
  })

  it('is null when everything is learned', () => {
    expect(nextLesson(built, 'white', new Set(['d4', 'c4-2', 'c4', 'd4-2']))).toBeNull()
  })
})

describe('planReorder', () => {
  const built = buildRepertoireTree(rows)
  const apply = (changes: { id: string; sort: number }[]) =>
    buildRepertoireTree(rows.map((item) => ({ ...item, sort: changes.find((change) => change.id === item.id)?.sort ?? item.sort })))

  it('makes a variation the main line', () => {
    const changes = planReorder(built, built.nodeOf.get('nf6')!, -1)
    expect(changes).toEqual([{ id: 'nf6', sort: 0 }, { id: 'd5', sort: 1 }])
    const after = apply(changes)
    expect(after.tree.nodes[after.nodeOf.get('d4')!].children.map((id) => after.tree.nodes[id].san)).toEqual(['Nf6', 'd5'])
  })

  it('moves the main line down', () => {
    const after = apply(planReorder(built, built.nodeOf.get('d4')!, 1))
    expect(after.tree.nodes[ROOT].children.map((id) => after.tree.nodes[id].san)).toEqual(['c4', 'd4'])
  })

  it('does nothing at either end or for an only move', () => {
    expect(planReorder(built, built.nodeOf.get('d5')!, -1)).toEqual([])
    expect(planReorder(built, built.nodeOf.get('nf6')!, 1)).toEqual([])
    expect(planReorder(built, built.nodeOf.get('c4-2')!, 1)).toEqual([])
    expect(planReorder(built, ROOT, 1)).toEqual([])
  })

  it('repairs equal order numbers left by earlier changes', () => {
    const tied = buildRepertoireTree(rows.map((item) => (item.id === 'nf6' ? { ...item, sort: 0 } : item)))
    expect(planReorder(tied, tied.nodeOf.get('nf6')!, -1)).toEqual([{ id: 'd5', sort: 1 }])
  })
})

describe('planTriedLine', () => {
  const built = buildRepertoireTree(rows)
  const afterD4 = built.nodeOf.get('d4')!
  /** A tree of tried moves from the position after 1. d4, and the node its last move led to. */
  function tried(...moves: [string, string][]) {
    let tree = emptyTree(built.tree.nodes[afterD4].fen)
    let cursor = ROOT
    for (const [from, to] of moves) ({ tree, cursor } = addMove(tree, cursor, from, to)!)
    return { tree, cursor }
  }
  let next = 0
  const newId = () => `new-${(next += 1)}`

  it('adds a new line after the move it was tried from, each move after the one before', () => {
    next = 0
    const { tree, cursor } = tried(['e7', 'e6'], ['c2', 'c4'])
    const plan = planTriedLine(built, afterD4, tree, cursor, newId)
    expect(plan.rows.map((item) => [item.id, item.parent_id, item.san, item.uci, item.sort])).toEqual([
      ['new-1', 'd4', 'e6', 'e7e6', 2],
      ['new-2', 'new-1', 'c4', 'c2c4', 0],
    ])
    expect(plan.rows[0].from_epd).toBe(epdOf(built.tree.nodes[afterD4].fen))
    expect(plan.rows[1].from_epd).toBe(plan.rows[0].to_epd)
    expect(plan.last).toBe('new-2')
  })

  it('follows the moves the repertoire has and adds only what comes after them', () => {
    next = 0
    const { tree, cursor } = tried(['d7', 'd5'], ['c2', 'c4'], ['e7', 'e6'])
    const plan = planTriedLine(built, afterD4, tree, cursor, newId)
    expect(plan.rows.map((item) => [item.parent_id, item.san, item.sort])).toEqual([['c4-2', 'e6', 0]])
    expect(plan.last).toBe('new-1')
  })

  it('adds nothing for a line the repertoire has, and names its last move', () => {
    const { tree, cursor } = tried(['d7', 'd5'], ['c2', 'c4'])
    expect(planTriedLine(built, afterD4, tree, cursor, newId)).toEqual({ rows: [], last: 'c4-2' })
  })

  it('takes only the line that leads to the move shown, not the other moves tried', () => {
    next = 0
    const first = tried(['e7', 'e6'])
    const second = addMove(first.tree, ROOT, 'g7', 'g6')!
    expect(planTriedLine(built, afterD4, second.tree, second.cursor, newId).rows.map((item) => item.san)).toEqual(['g6'])
  })

  it('starts at the first position of an empty repertoire', () => {
    next = 0
    const empty = buildRepertoireTree([])
    const start = addMove(emptyTree(INITIAL_FEN), ROOT, 'e2', 'e4')!
    const plan = planTriedLine(empty, ROOT, start.tree, start.cursor, newId)
    expect(plan.rows.map((item) => [item.parent_id, item.san, item.sort])).toEqual([[null, 'e4', 0]])
    expect(planTriedLine(empty, ROOT, emptyTree(INITIAL_FEN), ROOT, newId)).toEqual({ rows: [], last: null })
  })
})

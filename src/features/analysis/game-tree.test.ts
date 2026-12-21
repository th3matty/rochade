import { describe, expect, it } from 'vitest'
import { INITIAL_FEN, parsePgnTree, writePgn, type ParsedGame } from '@/features/board/position'
import { addMove, emptyTree, exportMoves, glyphs, lineEnd, moveNumber, moveUp, onMainLine, removeFrom, ROOT, sibling, treeFromGame, variationStart, type GameTree } from './game-tree'

function tree(pgn: string): GameTree {
  return treeFromGame(parsePgnTree(pgn) as ParsedGame)
}

function sans(game: GameTree, ids: number[]): (string | undefined)[] {
  return ids.map((id) => game.nodes[id].san)
}

describe('treeFromGame', () => {
  const game = tree('{Intro} 1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 *')

  it('puts the main line first and variations after it', () => {
    const e4 = game.nodes[game.nodes[ROOT].children[0]]
    expect(e4).toMatchObject({ san: 'e4', ply: 1, parent: ROOT })
    expect(sans(game, e4.children)).toEqual(['e5', 'c5'])
    expect(game.nodes[ROOT].comments).toEqual(['Intro'])
  })

  it('numbers plies from the starting position', () => {
    const fromMove20 = tree('[FEN "6k1/8/8/8/8/8/8/R5K1 b - - 0 20"]\n[SetUp "1"]\n\n20... Kg7 21. Ra7+ *')
    expect(fromMove20.nodes[ROOT].ply).toBe(39)
    expect(fromMove20.nodes.slice(1).map((node) => moveNumber(node.ply))).toEqual(['20…', '21.'])
  })

  it('finds the end of a line and neighbouring variations', () => {
    const e4 = game.nodes[ROOT].children[0]
    const [e5, c5] = game.nodes[e4].children
    expect(game.nodes[lineEnd(game, ROOT)].san).toBe('Nc6')
    expect(game.nodes[lineEnd(game, c5)].san).toBe('Nf3')
    expect(sibling(game, e5, 1)).toBe(c5)
    expect(sibling(game, c5, -1)).toBe(e5)
    expect(sibling(game, c5, 1)).toBe(c5)
    expect(sibling(game, ROOT, 1)).toBe(ROOT)
  })
})

describe('addMove', () => {
  it('extends an empty tree', () => {
    const start = emptyTree(INITIAL_FEN)
    const result = addMove(start, ROOT, 'e2', 'e4')
    expect(result?.tree.nodes[result.cursor]).toMatchObject({ san: 'e4', ply: 1, parent: ROOT })
    expect(start.nodes).toHaveLength(1)
    expect(start.nodes[ROOT].children).toEqual([])
  })

  it('follows a move that is already in the tree', () => {
    const game = tree('1. e4 e5 (1... c5) 2. Nf3 *')
    const e4 = game.nodes[ROOT].children[0]
    const result = addMove(game, e4, 'c7', 'c5')
    expect(result?.tree).toBe(game)
    expect(game.nodes[result!.cursor].san).toBe('c5')
  })

  it('adds a different move as a variation and keeps the game', () => {
    const game = tree('1. e4 e5 2. Nf3 *')
    const e4 = game.nodes[ROOT].children[0]
    const result = addMove(game, e4, 'c7', 'c6')!
    expect(sans(result.tree, result.tree.nodes[e4].children)).toEqual(['e5', 'c6'])
    expect(result.tree.nodes[lineEnd(result.tree, ROOT)].san).toBe('Nf3')
    expect(game.nodes[e4].children).toHaveLength(1)
  })

  it('keeps promotions to different pieces apart', () => {
    const start = emptyTree('8/P7/8/8/8/8/8/k6K w - - 0 1')
    const queen = addMove(start, ROOT, 'a7', 'a8')!
    const knight = addMove(queen.tree, ROOT, 'a7', 'a8', 'knight')!
    expect(sans(knight.tree, knight.tree.nodes[ROOT].children)).toEqual(['a8=Q+', 'a8=N'])
    const again = addMove(knight.tree, ROOT, 'a7', 'a8', 'knight')!
    expect(again.tree).toBe(knight.tree)
    expect(again.cursor).toBe(knight.cursor)
  })

  it('rejects an illegal move', () => {
    expect(addMove(emptyTree(INITIAL_FEN), ROOT, 'e2', 'e5')).toBeNull()
  })
})

describe('glyphs', () => {
  it('writes annotation glyphs as symbols and skips unknown ones', () => {
    expect(glyphs([1])).toBe('!')
    expect(glyphs([4, 140])).toBe('??')
    expect(glyphs([])).toBe('')
  })
})

describe('variations', () => {
  // 1. e4 e5 is the game; 1... c5 and 1... e6 are variations, and 2. c3 is one inside 1... c5.
  const game = tree('1. e4 e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6) (1... e6) 2. Nf3 Nc6 *')
  const id = (san: string, nth = 0) => game.nodes.filter((node) => node.san === san)[nth].id
  /** The tree written as PGN moves, which shows its whole shape in one line. */
  const text = (shown: GameTree) => writePgn({}, exportMoves(shown)).split('\n').at(-2)

  it('tells the game as played from what was added to it', () => {
    expect(['e4', 'e5', 'Nc6'].map((san) => onMainLine(game, id(san)))).toEqual([true, true, true])
    expect(['c5', 'd6', 'c3', 'e6'].map((san) => onMainLine(game, id(san)))).toEqual([false, false, false, false])
    expect(onMainLine(game, ROOT)).toBe(true)
  })

  it('finds the move with which a line leaves another', () => {
    expect(variationStart(game, id('d6'))).toBe(id('c5'))
    expect(variationStart(game, id('c5'))).toBe(id('c5'))
    expect(variationStart(game, id('d5'))).toBe(id('c3'))
    expect(variationStart(game, id('Nc6'))).toBeNull()
    expect(variationStart(game, ROOT)).toBeNull()
  })

  it('removes a move with everything after it and puts the cursor on the move before', () => {
    const removed = removeFrom(game, id('c5'))!
    expect(text(removed.tree)).toBe('1. e4 e5 ( 1... e6 ) 2. Nf3 Nc6 *')
    expect(removed.tree.nodes[removed.cursor].san).toBe('e4')
    // Every node is at the place its id names, and parents and children agree.
    removed.tree.nodes.forEach((node, index) => {
      expect(node.id).toBe(index)
      for (const child of node.children) expect(removed.tree.nodes[child].parent).toBe(index)
    })
    expect(game.nodes).toHaveLength(11)
  })

  it('removes the end of a line and leaves the starting position alone', () => {
    const removed = removeFrom(game, id('d6'))!
    expect(text(removed.tree)).toBe('1. e4 e5 ( 1... c5 2. Nf3 ( 2. c3 d5 ) ) ( 1... e6 ) 2. Nf3 Nc6 *')
    expect(removed.tree.nodes[removed.cursor].san).toBe('Nf3')
    expect(removeFrom(game, ROOT)).toBeNull()
  })

  it('moves a variation one place up among the choices in its position', () => {
    expect(text(moveUp(game, id('e6'))!)).toBe('1. e4 e5 ( 1... e6 ) ( 1... c5 2. Nf3 ( 2. c3 d5 ) 2... d6 ) 2. Nf3 Nc6 *')
    expect(text(moveUp(game, id('c3'))!)).toBe('1. e4 e5 ( 1... c5 2. c3 ( 2. Nf3 d6 ) 2... d5 ) ( 1... e6 ) 2. Nf3 Nc6 *')
    expect(moveUp(game, id('e5'))).toBeNull()
    expect(moveUp(game, ROOT)).toBeNull()
  })

  it('comes back from PGN as it was written, with comments, glyphs and the starting position', () => {
    const annotated = tree('[FEN "6k1/8/8/8/8/8/8/R5K1 w - - 0 20"]\n[SetUp "1"]\n\n{Intro} 20. Ra8+ $1 {Check} (20. Ra7 {Slow} Kf8) 20... Kg7 *')
    const written = writePgn({ SetUp: '1', FEN: annotated.nodes[ROOT].fen }, exportMoves(annotated), annotated.nodes[ROOT].comments)
    expect(tree(written)).toEqual(annotated)
  })
})

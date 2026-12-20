import { describe, expect, it } from 'vitest'
import { INITIAL_FEN, parsePgnTree, type ParsedGame } from '@/features/board/position'
import { addMove, emptyTree, glyphs, lineEnd, moveNumber, ROOT, sibling, treeFromGame, type GameTree } from './game-tree'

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

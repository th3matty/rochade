import { describe, expect, it } from 'vitest'
import { ROOT, treeFromGame } from '@/features/analysis/game-tree'
import type { PlyEval } from '@/features/analysis/review'
import { parsePgnTree } from '@/features/board/position'
import { mistakeCard, mistakeRef } from './mistake-card'

const GAME = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

function setup(pgn: string) {
  const game = parsePgnTree(pgn)
  if ('error' in game) throw new Error(game.error)
  const tree = treeFromGame(game)
  const mainline = [ROOT]
  for (let next = tree.nodes[ROOT].children.at(0); next !== undefined; next = tree.nodes[next].children.at(0)) mainline.push(next)
  return { tree, mainline }
}

const score = { type: 'cp' as const, value: 0 }
const evals = (...best: (string | undefined)[]): PlyEval[] => best.map((move) => ({ score, best: move }))

describe('mistakeRef', () => {
  it('keeps the shape of an id and is the same for the same move of the same game', () => {
    expect(mistakeRef(GAME, 7)).toBe('7c9e6679-7425-40de-944b-000000000007')
    expect(mistakeRef(GAME, 7)).toBe(mistakeRef(GAME, 7))
  })

  it('differs between moves and between games', () => {
    expect(mistakeRef(GAME, 8)).not.toBe(mistakeRef(GAME, 7))
    expect(mistakeRef('11111111-2222-4333-8444-555555555555', 7)).not.toBe(mistakeRef(GAME, 7))
  })
})

describe('mistakeCard', () => {
  const { tree, mainline } = setup('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
  // Positions 0 to 7; the engine prefers g6 where 3...Nf6 was played (position 5).
  const review = evals('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g7g6', 'h5f7', undefined)

  it('asks for the engine move in the position before the mistake, and plays the move before it as the lead', () => {
    expect(mistakeCard(GAME, tree, mainline, review, 6)).toEqual({
      ref_id: mistakeRef(GAME, 6),
      game_id: GAME,
      fen: tree.nodes[mainline[5]].fen,
      answer: 'g6',
      played: 'Nf6',
      lead_fen: tree.nodes[mainline[4]].fen,
      lead_uci: 'f1c4',
    })
  })

  it('has no lead for the first move of the game', () => {
    expect(mistakeCard(GAME, tree, mainline, evals('d2d4'), 1)).toMatchObject({ answer: 'd4', lead_fen: null, lead_uci: null })
  })

  it('makes no card when the played move is the engine move, or the review has none', () => {
    expect(mistakeCard(GAME, tree, mainline, review, 1)).toBeNull()
    expect(mistakeCard(GAME, tree, mainline, evals('e2e4', undefined), 2)).toBeNull()
  })

  it('makes no card outside the main line', () => {
    expect(mistakeCard(GAME, tree, mainline, review, 0)).toBeNull()
    expect(mistakeCard(GAME, tree, mainline, review, 99)).toBeNull()
  })
})

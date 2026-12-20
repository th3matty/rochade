import { describe, expect, it } from 'vitest'
import { ROOT, treeFromGame } from '@/features/analysis/game-tree'
import { parsePgnTree, type Color } from '@/features/board/position'
import { buildBook, checkRepertoire, type GameStep } from './repertoire-check'
import { epdOf } from './repertoire-tree'

/** The moves of a line as game steps, and as repertoire rows. */
function line(pgn: string): GameStep[] {
  const game = parsePgnTree(pgn)
  if ('error' in game) throw new Error(game.error)
  const tree = treeFromGame(game)
  const steps: GameStep[] = []
  let before = tree.nodes[ROOT]
  for (let id = before.children.at(0); id !== undefined; id = tree.nodes[id].children.at(0)) {
    const node = tree.nodes[id]
    steps.push({ epd: epdOf(before.fen), san: node.san!, turn: before.fen.split(' ')[1] === 'w' ? 'white' : 'black' })
    before = node
  }
  return steps
}

const rows = (repertoire_id: string, ...lines: string[]) => lines.flatMap((pgn) => line(pgn).map((step) => ({ repertoire_id, from_epd: step.epd, san: step.san })))
const check = (game: string, color: Color, book = buildBook(rows('r1', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5', '1. e4 c5 2. Nf3'))) => checkRepertoire(line(game), color, book)

describe('checkRepertoire', () => {
  it('names you when your move is not the repertoire move, and says what the repertoire plays', () => {
    expect(check('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6', 'white')).toEqual({
      status: 'left', index: 4, followed: 4, by: 'you', expected: ['Bc4'], repertoireId: 'r1', epd: line('1. e4 e5 2. Nf3 Nc6 3. Bb5')[4].epd,
    })
  })

  it('names the opponent when their move is new to the repertoire, with the moves it covers', () => {
    expect(check('1. e4 e6 2. d4', 'white')).toMatchObject({ status: 'left', index: 1, by: 'opponent', expected: ['e5', 'c5'] })
  })

  it('reports where the repertoire ends', () => {
    expect(check('1. e4 c5 2. Nf3 d6 3. d4', 'white')).toEqual({ status: 'ends', index: 3, followed: 3 })
  })

  it('stays in the repertoire to the end of a short game', () => {
    expect(check('1. e4 e5 2. Nf3', 'white')).toEqual({ status: 'inBook', followed: 3 })
  })

  it('follows a transposition: the position counts, not the move order', () => {
    const book = buildBook(rows('r1', '1. Nf3 d5 2. d4 Nf6 3. c4'))
    expect(checkRepertoire(line('1. d4 d5 2. Nf3 Nf6 3. Bf4'), 'white', book)).toMatchObject({ status: 'left', index: 0, by: 'you', expected: ['Nf3'] })
    const mixed = buildBook([...rows('r1', '1. Nf3 d5 2. d4 Nf6 3. c4'), ...rows('r1', '1. d4 d5 2. Nf3')])
    expect(checkRepertoire(line('1. d4 d5 2. Nf3 Nf6 3. Bf4'), 'white', mixed)).toMatchObject({ status: 'left', index: 4, by: 'you', expected: ['c4'] })
  })

  it('has nothing to say without a repertoire or without moves', () => {
    expect(checkRepertoire(line('1. e4 e5'), 'white', buildBook([]))).toEqual({ status: 'none' })
    expect(check('1. e4 e5', 'white').status).toBe('inBook')
    expect(checkRepertoire([], 'white', buildBook(rows('r1', '1. e4')))).toEqual({ status: 'none' })
  })

  it('lists a move once when two repertoires share it', () => {
    const book = buildBook([...rows('r1', '1. e4 e5'), ...rows('r2', '1. e4 c5')])
    expect(checkRepertoire(line('1. d4'), 'white', book)).toMatchObject({ expected: ['e4'], repertoireId: 'r1' })
  })
})

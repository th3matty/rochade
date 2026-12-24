import { describe, expect, it } from 'vitest'
import type { PlyEval } from '@/features/analysis/review'
import { alsoGood, chooseCards, positionKey, positionRef, readGameLine } from './game-cards'

/** Evaluations from White's point of view in centipawns; `best` per position where given as [cp, move]. */
function evals(...values: (number | [number, string])[]): PlyEval[] {
  return values.map((value) => (typeof value === 'number' ? { score: { type: 'cp', value } } : { score: { type: 'cp', value: value[0] }, best: value[1] }))
}

describe('readGameLine', () => {
  it('reads positions and moves of the main line and leaves variations out', () => {
    const line = readGameLine('[White "Anna Example"]\n\n1. e4 e5 (1... c5) 2. Nf3 1-0')!
    expect(line.firstPly).toBe(1)
    expect(line.moves).toEqual([{ san: 'e4', uci: 'e2e4' }, { san: 'e5', uci: 'e7e5' }, { san: 'Nf3', uci: 'g1f3' }])
    expect(line.fens).toHaveLength(4)
    expect(line.fens[1]).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
  })

  it('names the piece of a promotion and knows when Black starts', () => {
    const line = readGameLine('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/p6K/8 b - - 0 1"]\n\n1... a1=Q 2. Kg3')!
    expect(line.firstPly).toBe(2)
    expect(line.moves[0]).toEqual({ san: 'a1=Q', uci: 'a2a1q' })
  })

  it('gives nothing for a text without moves or with an illegal one', () => {
    expect(readGameLine('')).toBeNull()
    expect(readGameLine('[White "Anna Example"]\n\n*')).toBeNull()
    expect(readGameLine('1. e4 e5 2. Ke3')).toBeNull()
  })
})

describe('chooseCards', () => {
  // Black's third move gives the game away; White's second was only an inaccuracy.
  const line = readGameLine('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#')!

  it('makes a card from an own blunder: the position before it, the better move, the opponent move as the lead-in', () => {
    const review = evals(20, 20, 20, -40, -40, [-40, 'g7g6'], 900, 900)
    const { marks, cards } = chooseCards(line, review, 'black')
    expect(marks).toEqual({ inaccuracies: 0, mistakes: 0, blunders: 1 })
    expect(cards).toEqual([{ position: positionKey(line.fens[5]), fen: line.fens[5], answer: 'g6', played: 'Nf6', also: [], lead_fen: line.fens[4], lead_uci: 'f1c4' }])
  })

  it('counts only the moves of the own side, and an inaccuracy gets no card', () => {
    const review = evals(20, 20, 20, [-40, 'g1f3'], -40, [-40, 'g7g6'], 900, 900)
    expect(chooseCards(line, review, 'white')).toEqual({ marks: { inaccuracies: 1, mistakes: 0, blunders: 0 }, cards: [] })
  })

  it('makes a card from a mistake as well', () => {
    const review = evals(20, 20, 20, 20, 20, [20, 'g7g6'], 130, 130)
    const { marks, cards } = chooseCards(line, review, 'black')
    expect(marks).toEqual({ inaccuracies: 0, mistakes: 1, blunders: 0 })
    expect(cards.map((card) => card.answer)).toEqual(['g6'])
  })

  it('makes a card from a blunder that gives a won position away', () => {
    const won = evals(20, 20, 20, 20, 20, [-600, 'g7g6'], 0, 0)
    const { marks, cards } = chooseCards(line, won, 'black')
    expect(marks).toEqual({ inaccuracies: 0, mistakes: 0, blunders: 1 })
    expect(cards.map((card) => card.answer)).toEqual(['g6'])
  })

  it('makes no card from a mistake in a clearly won position, and none where the position was clearly lost', () => {
    // From a share of 0.96 to 0.83: a mistake, and the game is still won.
    const won = evals(20, 20, 20, 20, 20, [-800, 'g7g6'], -400, -400)
    expect(chooseCards(line, won, 'black')).toEqual({ marks: { inaccuracies: 0, mistakes: 1, blunders: 0 }, cards: [] })
    const lost = evals(20, 20, 20, 20, 20, [450, 'g7g6'], 2000, 2000)
    expect(chooseCards(line, lost, 'black')).toEqual({ marks: { inaccuracies: 0, mistakes: 1, blunders: 0 }, cards: [] })
  })

  it('makes no card without a better move: none given, the played one, or one that is not legal', () => {
    for (const best of [undefined, 'g8f6', 'a1a8']) {
      const review: PlyEval[] = evals(20, 20, 20, -40, -40, -40, 900, 900)
      review[5].best = best
      expect(chooseCards(line, review, 'black').cards).toEqual([])
    }
  })

  it('makes one card of a position that comes twice in a game', () => {
    const twice = readGameLine('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. e4')!
    // Black's Ng8 loses ground both times, from the same position.
    const review = evals(0, 0, 0, [0, 'd7d5'], 150, 0, 0, [0, 'd7d5'], 150, 0)
    const { marks, cards } = chooseCards(twice, review, 'black')
    expect(marks.blunders + marks.mistakes).toBe(2)
    expect(cards).toHaveLength(1)
  })

  it('gives the first move of a game no lead-in', () => {
    const review = evals([20, 'e2e4'], -200)
    expect(chooseCards(readGameLine('1. g4')!, review, 'white').cards).toEqual([{ position: positionKey(line.fens[0]), fen: line.fens[0], answer: 'e4', played: 'g4', also: [], lead_fen: null, lead_uci: null }])
  })
})

describe('positionRef', () => {
  it('is shaped like an id and depends on the position alone, not on the move counters', async () => {
    const a = await positionRef(positionKey('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'))
    const b = await positionRef(positionKey('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 7 12'))
    const c = await positionRef(positionKey('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 3 3'))
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })
})

describe('alsoGood', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const cp = (value: number, move: string) => ({ score: { type: 'cp' as const, value }, pv: [move, 'e7e5'] })

  it('takes every move that keeps about the same share as the best, without the answer', () => {
    // 30 and 20 centipawns are within two points of the bar of each other; -40 is not.
    expect(alsoGood(START, [cp(30, 'e2e4'), cp(20, 'd2d4'), cp(-40, 'a2a3')], 'e4', 'h4')).toEqual(['d4'])
  })

  it('never takes the move that was played, however the engine sees it now', () => {
    expect(alsoGood(START, [cp(30, 'e2e4'), cp(28, 'h2h4'), cp(25, 'g1f3')], 'e4', 'h4')).toEqual(['Nf3'])
  })

  it('takes the best line itself when the answer is another move', () => {
    expect(alsoGood(START, [cp(30, 'd2d4'), cp(29, 'e2e4')], 'e4', null)).toEqual(['d4'])
  })

  it('treats every forced mate alike, and nothing else as good as one', () => {
    const mate = (value: number, move: string) => ({ score: { type: 'mate' as const, value }, pv: [move] })
    expect(alsoGood(START, [mate(2, 'e2e4'), mate(5, 'd2d4'), cp(900, 'g1f3')], 'e4', null)).toEqual(['d4'])
  })

  it('has nothing to add without lines, and skips a line without a legal move', () => {
    expect(alsoGood(START, [], 'e4', null)).toEqual([])
    expect(alsoGood(START, [cp(30, 'e2e4'), cp(30, 'e2e5'), { score: { type: 'cp', value: 30 }, pv: [] }], 'e4', null)).toEqual([])
  })
})

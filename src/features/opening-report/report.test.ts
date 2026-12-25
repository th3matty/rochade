import { describe, expect, it } from 'vitest'
import { openingMoves, packReport, positionAfter, reached, ReportCounter, score, storedBytes, unpackReport, type ReportGame } from './report'

const game = (moves: string, myColor: 'white' | 'black', result: ReportGame['result']): ReportGame => ({ moves: moves.split(' '), myColor, result })

describe('openingMoves', () => {
  it('reads the main line without headers, clocks, numbers, marks and the result', () => {
    const pgn = '[Event "Live Chess"]\n[White "anna_example"]\n\n1. e4 {[%clk 0:09:58]} 1... c5 {[%clk 0:09:57]} 2. Nf3! $1 d6?? 3. d4 1-0'
    expect(openingMoves(pgn)).toEqual(['e4', 'c5', 'Nf3', 'd6', 'd4'])
  })

  it('leaves variations out', () => {
    expect(openingMoves('1. e4 e5 (1... c5 2. Nf3 (2. c3) d6) 2. Nf3 *')).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('stops after the moves the report looks at', () => {
    expect(openingMoves('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6', 4)).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
  })

  it('gives nothing for a game from another starting position', () => {
    expect(openingMoves('[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n\n1. Ka2 *')).toBeNull()
  })
})

describe('ReportCounter', () => {
  it('counts the own moves in each position and how the games ended', () => {
    const counter = new ReportCounter()
    counter.add(game('e4 e5 Nf3', 'white', '1-0'))
    counter.add(game('e4 e5 Nf3', 'white', '0-1'))
    counter.add(game('e4 e5 Bc4', 'white', '1/2-1/2'))
    counter.add(game('d4 d5', 'white', '1-0'))
    expect(counter.games).toBe(4)
    expect(counter.report().white).toEqual([
      ['', [['e4', 1, 1, 1], ['d4', 1, 0, 0]]],
      ['e4 e5', [['Nf3', 1, 0, 1], ['Bc4', 0, 1, 0]]],
    ])
    expect(counter.report().black).toEqual([])
  })

  it('keeps the colours apart and counts a result for the player', () => {
    const counter = new ReportCounter()
    counter.add(game('e4 c5 Nf3 d6', 'black', '0-1'))
    counter.add(game('e4 c5 Nc3 Nc6', 'black', '1-0'))
    counter.add(game('e4 c5', 'white', '1-0'))
    expect(counter.report().black).toEqual([['e4', [['c5', 1, 0, 1]]]])
    // The only white game reached each of its positions once.
    expect(counter.report().white).toEqual([])
    expect(counter.report(1).white).toEqual([['', [['e4', 1, 0, 0]]]])
  })

  it('counts the same position reached by other moves as one', () => {
    const counter = new ReportCounter()
    counter.add(game('d4 Nf6 c4 e6 Nc3', 'white', '1-0'))
    counter.add(game('c4 e6 d4 Nf6 Nf3', 'white', '1-0'))
    const row = counter.report().white.find(([, moves]) => moves.some(([san]) => san === 'Nc3'))
    // Named by the way it was reached first.
    expect(row).toEqual(['d4 Nf6 c4 e6', [['Nc3', 1, 0, 0], ['Nf3', 1, 0, 0]]])
  })

  it('looks at the first twelve own moves only', () => {
    const shuffle = 'Nf3 Nf6 Ng1 Ng8'
    const long = Array.from({ length: 8 }, () => shuffle).join(' ')
    const counter = new ReportCounter()
    counter.add(game(long, 'white', '1-0'))
    // 16 own moves were played, 12 are counted: six times each of the two positions.
    expect(counter.report().white.map(reached)).toEqual([6, 6])
  })

  it('writes a move the same with and without the sign for check', () => {
    const counter = new ReportCounter()
    counter.add(game('e4 f5 Qh5+', 'white', '1-0'))
    counter.add(game('e4 f5 Qh5', 'white', '1-0'))
    expect(counter.report().white.at(-1)).toEqual(['e4 f5', [['Qh5', 2, 0, 0]]])
  })

  it('counts what came before a move that cannot be played', () => {
    const counter = new ReportCounter()
    counter.add(game('e4 e5 Ke3', 'white', '1-0'))
    counter.add(game('e4 e5', 'white', '1-0'))
    counter.add(game('Ke2', 'white', '1-0'))
    expect(counter.report().white).toEqual([['', [['e4', 2, 0, 0]]]])
    expect(counter.games).toBe(2)
  })

  it('orders positions by how often they were reached, then by how near the start they are', () => {
    const counter = new ReportCounter()
    for (const moves of ['e4 e5 Nf3 Nc6 Bb5', 'e4 e5 Nf3 Nc6 Bc4', 'e4 c5 Nf3', 'e4 c5 Nc3']) counter.add(game(moves, 'white', '1-0'))
    expect(counter.report().white.map(([path]) => path)).toEqual(['', 'e4 c5', 'e4 e5', 'e4 e5 Nf3 Nc6'])
  })

  it('drops the positions reached least often until the summary fits', () => {
    const counter = new ReportCounter()
    for (const moves of ['e4 e5 Nf3', 'e4 e5 Nf3', 'e4 e5 Bc4', 'e4 c5 Nf3', 'e4 c5 Nc3']) counter.add(game(moves, 'white', '1-0'))
    const all = counter.fitted()
    expect(all.least).toBe(2)
    expect(unpackReport(all.stored)).toEqual(counter.report())
    expect(all.bytes).toBe(storedBytes(all.stored))
    const tight = counter.fitted(storedBytes(packReport(counter.report(3))))
    expect(tight.least).toBe(3)
    expect(unpackReport(tight.stored).white.map(([path]) => path)).toEqual(['', 'e4 e5'])
    // Nothing fits into nothing; the search still ends.
    expect(counter.fitted(1).stored.white).toEqual([])
  })
})

describe('packReport', () => {
  it('writes a path as what it shares with the one before and what follows', () => {
    const counter = new ReportCounter()
    for (const moves of ['e4 e5 Nf3 Nc6 Bb5', 'e4 e5 Nf3 Nc6 Bc4', 'e4 c5 Nf3', 'e4 c5 Nc3', 'd4 d5 c4', 'd4 d5 c4']) counter.add(game(moves, 'white', '1-0'))
    const stored = packReport(counter.report())
    expect(stored.white.map(([shared, rest]) => [shared, rest])).toEqual([[0, ''], [0, 'd4 d5'], [0, 'e4 c5'], [1, 'e5'], [2, 'Nf3 Nc6']])
    expect(unpackReport(stored)).toEqual(counter.report())
  })

  it('reads a stored report that is not as expected without failing', () => {
    expect(unpackReport({ white: 'x', black: [[0, 'e4', [['c5', 1, 0, 0], ['e5', -1, 0, 0], 'y']], [1, 5, []], null] })).toEqual({ white: [], black: [['e4', [['c5', 1, 0, 0]]]] })
  })
})

describe('positionAfter', () => {
  it('gives the same key for a position however it was reached', () => {
    expect(positionAfter('d4 Nf6 c4 e6')?.key).toBe(positionAfter('c4 e6 d4 Nf6')?.key)
    expect(positionAfter('')?.fen).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
    expect(positionAfter('e4 Ke7 Qh8')).toBeNull()
  })
})

describe('score', () => {
  it('counts a win as one and a draw as a half', () => {
    expect(score(1, 1, 0)).toBe(0.75)
    expect(score(0, 0, 0)).toBe(0)
  })
})

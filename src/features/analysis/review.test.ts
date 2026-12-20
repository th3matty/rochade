import { describe, expect, it } from 'vitest'
import { viewPosition, type PositionView } from '@/features/board/position'
import { markMoves, summarize, terminalScore, type PlyEval } from './review'

const cp = (value: number): PlyEval => ({ score: { type: 'cp', value } })
const mate = (value: number): PlyEval => ({ score: { type: 'mate', value } })

describe('markMoves', () => {
  it('leaves steady play unmarked', () => {
    expect(markMoves([cp(20), cp(25), cp(10), cp(30)], 1)).toEqual([null, null, null])
  })

  it('grades a loss by the mover, whichever side it is', () => {
    // White drops from +0.2 to -0.4 (inaccuracy), Black then hands back three pawns (blunder).
    expect(markMoves([cp(20), cp(-40), cp(260)], 1)).toEqual(['inaccuracy', 'blunder'])
    // The same evaluations with Black moving first: Black gains, then White gains.
    expect(markMoves([cp(20), cp(-40), cp(260)], 2)).toEqual([null, null])
  })

  it('grades the steps between inaccuracy, mistake and blunder', () => {
    expect(markMoves([cp(0), cp(-60)], 1)).toEqual(['inaccuracy'])
    expect(markMoves([cp(0), cp(-110)], 1)).toEqual(['mistake'])
    expect(markMoves([cp(0), cp(-200)], 1)).toEqual(['blunder'])
  })

  it('does not punish moves in a position that stays won', () => {
    expect(markMoves([cp(900), cp(700), cp(800), mate(4)], 1)).toEqual([null, null, null])
  })

  it('marks missing a mate and walking into one', () => {
    expect(markMoves([mate(2), cp(0)], 1)).toEqual(['blunder'])
    expect(markMoves([cp(0), mate(3)], 2)).toEqual(['blunder'])
  })
})

describe('summarize', () => {
  it('counts marks per side', () => {
    const summary = summarize(['inaccuracy', 'blunder', null, 'blunder', 'mistake'], 1)
    expect(summary.white).toEqual({ inaccuracy: 1, mistake: 1, blunder: 0 })
    expect(summary.black).toEqual({ inaccuracy: 0, mistake: 0, blunder: 2 })
  })
})

describe('terminalScore', () => {
  const view = (fen: string) => viewPosition(fen) as PositionView

  it('is null while the game goes on', () => {
    expect(terminalScore(view('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))).toBeNull()
  })

  it('scores checkmate for the side that gave it and stalemate as level', () => {
    expect(terminalScore(view('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'))).toEqual({ type: 'mate', value: -1 })
    expect(terminalScore(view('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toEqual({ type: 'cp', value: 0 })
  })
})

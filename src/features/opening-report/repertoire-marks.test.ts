import { describe, expect, it } from 'vitest'
import type { BookRow } from '@/features/repertoire/repertoire-api'
import { epdOf, stepsOf } from './ground'
import { linesOf, markOf } from './repertoire-marks'

/** The moves of a line as a repertoire holds them. */
const line = (path: string, repertoire = 'r1'): BookRow[] => stepsOf(path)!.map((step) => ({ repertoire_id: repertoire, from_epd: epdOf(step.fen), san: step.san, to_epd: epdOf(step.after) }))
const after = (path: string) => epdOf(stepsOf(path)!.at(-1)!.after)

describe('where games leave the repertoire', () => {
  const white = linesOf([...line('e4 c5 Nf3 d6 d4'), ...line('e4 e5 Nf3 Nc6 Bb5+'.replace('+', ''))])

  it('marks the own moves that were not the repertoire\'s, how often, and what the repertoire has', () => {
    expect(markOf(['e4 c5', [['Nc3', 2, 0, 2], ['Nf3', 3, 0, 0], ['d4', 0, 1, 1]]], white)).toEqual({
      kind: 'left',
      times: 6,
      moves: [['Nc3', 2, 0, 2], ['d4', 0, 1, 1]],
      expected: ['Nf3'],
      repertoireId: 'r1',
      at: after('e4 c5'),
    })
  })

  it('marks nothing where every own move was the repertoire\'s', () => {
    expect(markOf(['', [['e4', 9, 0, 0]]], white)).toBeNull()
    expect(markOf(['e4 c5', [['Nf3', 3, 0, 0]]], white)).toBeNull()
  })

  it('takes a move with check as the same move, and a position by another move order as the same position', () => {
    const lines = linesOf(line('e4 f5 Qh5+ g6'))
    expect(markOf(['e4 f5', [['Qh5', 3, 0, 0]]], lines)).toBeNull()
    expect(markOf(['Nf3 Nc6 e4 e5', [['Bc4', 1, 0, 0]]], white)).toMatchObject({ kind: 'left', times: 1, expected: ['Bb5'], at: after('e4 e5 Nf3 Nc6') })
  })

  it('names all the moves the repertoire has, its main choice first, and the repertoire of that choice', () => {
    const lines = linesOf([...line('d4 d5 c4', 'main'), ...line('d4 d5 Bf4', 'london')])
    expect(markOf(['d4 d5', [['Nf3', 1, 1, 0]]], lines)).toMatchObject({ expected: ['c4', 'Bf4'], repertoireId: 'main' })
  })
})

describe('where the repertoire ends', () => {
  const white = linesOf(line('e4 c5 Nf3 d6'))
  const black = linesOf(line('d4 Nf6', 'b1'))

  it('marks a position the repertoire has without a move, when games keep reaching it', () => {
    expect(markOf(['e4 c5 Nf3 d6', [['d4', 2, 0, 1]]], white)).toEqual({ kind: 'ends', repertoireId: 'r1', at: after('e4 c5 Nf3 d6') })
    // Reached twice only: not a place games keep reaching.
    expect(markOf(['e4 c5 Nf3 d6', [['d4', 2, 0, 0]]], white)).toBeNull()
  })

  it('marks a position after an opponent\'s move the repertoire does not have, and opens the repertoire one move before', () => {
    expect(markOf(['e4 c5 Nf3 Nc6', [['d4', 2, 0, 1]]], white)).toEqual({ kind: 'ends', repertoireId: 'r1', at: after('e4 c5 Nf3') })
    expect(markOf(['e4', [['e5', 2, 0, 1]]], black)).toEqual({ kind: 'ends', repertoireId: 'b1', at: epdOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') })
  })

  it('marks nothing where the repertoire never came near', () => {
    expect(markOf(['e4 c5 Nf3 Nc6 d4 cxd4', [['Nxd4', 3, 0, 0]]], white)).toBeNull()
    expect(markOf(['e4 e5', [['Nf3', 3, 0, 0]]], linesOf([]))).toBeNull()
    expect(markOf(['', [['e4', 3, 0, 0]]], linesOf([]))).toBeNull()
    expect(markOf(['e4 e5 Ke3', [['Nf3', 3, 0, 0]]], white)).toBeNull()
  })
})

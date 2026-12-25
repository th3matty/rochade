import { describe, expect, it } from 'vitest'
import { centipawns, costOf, evalKey, losingGround, readEvals, spotsOf, stepSan, stepsOf, unevaluated, type Evals } from './ground'
import { bestAddition, planAddition } from './repertoire-plan'
import type { MoveRow } from '@/features/repertoire/repertoire-tree'
import type { Report } from './report'

const report: Report = {
  white: [
    ['', [['e4', 20, 0, 10]]],
    ['e4 e5', [['Nf3', 6, 0, 2], ['f4', 1, 0, 3]]],
    ['e4 c5', [['Nc3', 5, 1, 4]]],
    ['e4 e6', [['d4', 1, 0, 1]]],
  ],
  black: [['e4', [['e5', 2, 2, 5], ['c5', 3, 0, 0]]]],
}
const spots = spotsOf(report)
const key = (path: string) => spots.find((spot) => spot.row[0] === path)!.key

describe('what the engine looks at', () => {
  it('takes the positions reached at least three times, of both colours, most reached first', () => {
    expect(spots.map((spot) => `${spot.color} ${spot.row[0]}`)).toEqual(['white ', 'white e4 e5', 'black e4', 'white e4 c5'])
    expect(spots[0].fen).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
    expect(spots[2].epd).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -')
  })

  it('names a position shortly, and the same whatever moves led to it', () => {
    const one = stepsOf('e4 e5 Nf3 Nc6')!.at(-1)!.after
    const other = stepsOf('Nf3 Nc6 e4 e5')!.at(-1)!.after
    expect(evalKey(one.split(' ').slice(0, 4).join(' '))).toBe(evalKey(other.split(' ').slice(0, 4).join(' ')))
    // The names must not change: the stored evaluations are found by them.
    expect(key('')).toBe('1zrufmh543o')
    expect(evalKey('rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -')).toBe('2101e1u0gnm')
    expect(new Set(spots.map((spot) => spot.key)).size).toBe(spots.length)
  })

  it('still has to look where there is no evaluation or an own move is not covered', () => {
    const evals: Evals = { [key('')]: ['e4', 30], [key('e4 e5')]: ['Nf3', 30], [key('e4')]: ['c5', -20, 'e5', -30] }
    expect(spots.filter((spot) => unevaluated(spot, evals)).map((spot) => spot.row[0])).toEqual(['e4 e5', 'e4 c5'])
  })
})

describe('what a move costs', () => {
  it('counts in hundredths of the evaluation bar, never below zero', () => {
    expect(costOf(['c5', 0, 'e5', -100, 'd5', 40], 'c5')).toBe(0)
    expect(costOf(['c5', 0, 'e5', -100, 'd5', 40], 'e5')).toBe(10)
    expect(costOf(['c5', 0, 'e5', -100, 'd5', 40], 'd5')).toBe(0)
    expect(costOf(['c5', 0], 'Nf6')).toBeNull()
  })

  it('takes a mate as a hundred pawns', () => {
    expect(centipawns({ type: 'mate', value: 3 })).toBe(10_000)
    expect(centipawns({ type: 'mate', value: -1 })).toBe(-10_000)
    expect(centipawns({ type: 'cp', value: 35.4 })).toBe(35)
    expect(costOf(['Qh5', 10_000, 'a3', 0], 'a3')).toBe(50)
  })

  it('reads stored evaluations and leaves out what is not one', () => {
    expect(readEvals({ a: ['c5', 20], b: ['c5', 20, 'e5'], c: ['c5', '20'], d: [20, 'c5'], e: 'x', f: ['c5', 20, 'e5', -3] })).toEqual({ a: ['c5', 20], f: ['c5', 20, 'e5', -3] })
    expect(readEvals(null)).toEqual({})
    expect(readEvals([['c5', 20]])).toEqual({})
  })
})

describe('where the usual move loses ground', () => {
  const evals: Evals = {
    // The usual move is the engine's: nothing lost.
    [key('')]: ['e4', 30],
    // Reached 12 times, the usual move costs 6 points: weight 72.
    [key('e4 e5')]: ['Nf3', 30, 'f4', -30],
    // Reached 10 times, the usual move costs 10 points: weight 100.
    [key('e4 c5')]: ['Nf3', 40, 'Nc3', -60],
    // The usual move e5 costs 4 points: below what counts.
    [key('e4')]: ['c5', -20, 'e5', -60],
  }

  it('puts the heaviest first: the cost weighted by how often the position was reached', () => {
    const ground = losingGround(spots, { ...evals, [key('e4 e5')]: ['d4', 30, 'Nf3', -30, 'f4', -200] }, 'white')
    expect(ground.map((item) => [item.row[0], item.usual[0], item.cost, item.better])).toEqual([
      ['e4 c5', 'Nc3', 10, 'Nf3'],
      ['e4 e5', 'Nf3', 6, 'd4'],
    ])
  })

  it('leaves out where the usual move is the best or costs little', () => {
    expect(losingGround(spots, evals, 'white').map((item) => item.row[0])).toEqual(['e4 c5'])
    expect(losingGround(spots, evals, 'black')).toEqual([])
    expect(losingGround(spots, {}, 'white')).toEqual([])
  })
})

describe('moves in SAN', () => {
  it('plays a move written without the sign for check and writes it in full', () => {
    const before = stepsOf('e4 f5')!.at(-1)!.after
    expect(stepSan(before, 'Qh5')).toMatchObject({ san: 'Qh5+', uci: 'd1h5', fen: before })
    expect(stepSan(before, 'Qh6')).toBeNull()
    expect(stepsOf('e4 e5 Ke3')).toBeNull()
  })

  it('writes castling as the two squares of the king, and a promotion with its piece', () => {
    expect(stepsOf('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O')!.at(-1)).toMatchObject({ san: 'O-O', uci: 'e1g1' })
    expect(stepsOf('d4 d5 Nc3 Nc6 Bf4 Bf5 Qd2 Qd7 O-O-O O-O-O')!.at(-1)).toMatchObject({ san: 'O-O-O', uci: 'e8c8' })
    expect(stepSan('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a8=N')).toMatchObject({ san: 'a8=N', uci: 'a7a8n' })
  })
})

describe('adding a move to a repertoire', () => {
  let count = 0
  const newId = () => `new${(count += 1)}`
  /** The rows of a line, each after the one before. */
  const line = (path: string, prefix: string): MoveRow[] =>
    stepsOf(path)!.map((item, index) => ({ id: `${prefix}${index + 1}`, parent_id: index > 0 ? `${prefix}${index}` : null, san: item.san, uci: item.uci, from_epd: item.fen.split(' ').slice(0, 4).join(' '), to_epd: item.after.split(' ').slice(0, 4).join(' '), comment: null, nags: [], shapes: [], sort: 0, created_at: `2026-12-0${index + 1}` }))

  it('adds the move where the path ends in the repertoire, after the moves that are there', () => {
    count = 0
    const plan = planAddition(line('e4 c5 Nc3', 'a'), 'e4 c5', 'Nf3', newId)!
    expect(plan).toMatchObject({ direct: true, followed: 2 })
    expect(plan.rows).toEqual([{ id: 'new1', parent_id: 'a2', from_epd: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -', san: 'Nf3', uci: 'g1f3', to_epd: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -', sort: 1 }])
  })

  it('adds nothing when the move is there', () => {
    expect(planAddition(line('e4 c5 Nf3', 'a'), 'e4 c5', 'Nf3', newId)).toMatchObject({ rows: [], direct: true })
  })

  it('adds the moves of the path the repertoire lacks, one after the other', () => {
    count = 0
    const plan = planAddition(line('e4 e5', 'a'), 'e4 c5 Nf3 d6', 'd4', newId)!
    expect(plan).toMatchObject({ direct: false, followed: 1 })
    expect(plan.rows.map((row) => [row.id, row.parent_id, row.san, row.sort])).toEqual([
      ['new1', 'a1', 'c5', 1],
      ['new2', 'new1', 'Nf3', 0],
      ['new3', 'new2', 'd6', 0],
      ['new4', 'new3', 'd4', 0],
    ])
    expect(planAddition([], '', 'e4', newId)).toMatchObject({ direct: true, followed: 0, rows: [{ parent_id: null, san: 'e4', sort: 0 }] })
  })

  it('finds the position reached by another move order', () => {
    count = 0
    const plan = planAddition(line('Nf3 Nc6 e4 e5', 'a'), 'e4 e5 Nf3 Nc6', 'Bb5', newId)!
    expect(plan).toMatchObject({ direct: true })
    expect(plan.rows.map((row) => [row.parent_id, row.san])).toEqual([['a4', 'Bb5']])
    expect(planAddition(line('Nf3 Nc6 e4 e5 Bb5', 'a'), 'e4 e5 Nf3 Nc6', 'Bb5', newId)).toMatchObject({ rows: [], direct: true })
  })

  it('writes a check as the repertoire does, and refuses a move that cannot be played', () => {
    expect(planAddition([], 'e4 f5', 'Qh5', newId)!.rows.at(-1)).toMatchObject({ san: 'Qh5+' })
    expect(planAddition([], 'e4 f5', 'Qh6', newId)).toBeNull()
  })

  it('picks the repertoire that has the position, else the one that follows the path the furthest', () => {
    const plans = [line('d4 d5', 'a'), line('e4 e5', 'b'), line('e4 c5 Nc3', 'c')].map((rows, index) => ({ index, addition: planAddition(rows, 'e4 c5', 'Nf3', newId)! }))
    expect(bestAddition(plans)?.index).toBe(2)
    expect(bestAddition(plans.slice(0, 2))?.index).toBe(1)
    expect(bestAddition(plans.slice(0, 1))?.index).toBe(0)
    expect(bestAddition([])).toBeUndefined()
  })
})

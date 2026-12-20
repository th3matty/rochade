import { describe, expect, it } from 'vitest'
import { addMove, emptyTree, ROOT, treeFromGame } from '@/features/analysis/game-tree'
import { parsePgnTree } from '@/features/board/position'
import { solutionGame } from './chapter-file'
import { answerPgn, latestSitting, mainLine, missedCards, proposePoints, splitSittings, type Attempt, type TestExercise } from './test-mode'

let clock = 0
function attempt(exercise_id: string, points = 0): Attempt {
  clock += 1
  return { id: `a${clock}`, exercise_id, moves: '', points, seconds: 0, created_at: `2026-01-01T00:${String(clock).padStart(2, '0')}:00Z` }
}

function exercise(id: string): TestExercise {
  return { id, label: id, sort: 0, fen: '', stars: 1, solution_pgn: '', page: null, verified: true }
}

describe('splitSittings', () => {
  it('starts a new sitting when an exercise comes up again', () => {
    const attempts = [attempt('a'), attempt('b'), attempt('c'), attempt('b'), attempt('a'), attempt('a')]
    expect(splitSittings(attempts).map((sitting) => sitting.map((item) => item.exercise_id).join(''))).toEqual(['abc', 'ba', 'a'])
  })

  it('orders attempts by time whatever order they arrive in', () => {
    const [first, second, third] = [attempt('a'), attempt('b'), attempt('a')]
    expect(splitSittings([third, first, second]).map((sitting) => sitting.length)).toEqual([2, 1])
  })

  it('has no sitting without attempts', () => {
    expect(splitSittings([])).toEqual([])
  })
})

describe('latestSitting', () => {
  const exercises = [exercise('a'), exercise('b')]

  it('is empty before the first attempt', () => {
    expect(latestSitting(exercises, [])).toMatchObject({ complete: false, points: 0 })
  })

  it('is complete once every exercise is answered, and adds up the points', () => {
    expect(latestSitting(exercises, [attempt('a', 1), attempt('b', 2)])).toMatchObject({ complete: true, points: 3 })
  })

  it('looks only at the sitting that was started last', () => {
    const result = latestSitting(exercises, [attempt('a', 1), attempt('b', 2), attempt('b', 0)])
    expect(result).toMatchObject({ complete: false, points: 0 })
    expect([...result.answered.keys()]).toEqual(['b'])
  })

  it('leaves out attempts on exercises the test no longer has', () => {
    expect(latestSitting(exercises, [attempt('gone', 3), attempt('a', 1)])).toMatchObject({ complete: false, points: 1 })
  })

  it('never calls a test without exercises complete', () => {
    expect(latestSitting([], []).complete).toBe(false)
  })
})

describe('proposePoints', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'
  const solution = solutionGame(fen, '1.Rd7 {[%pts 1]} (1.Rd8# {[%pts 3]}) (1.h3 Kf8 {[%pts 1]}) 1...Kf8 2.Rd8+ {Check. [%pts 1]}')
  if ('error' in solution) throw new Error(solution.error)

  it('adds up the points along the moves that match the main line', () => {
    expect(proposePoints(solution, ['Rd7', 'Kf8', 'Rd8+'], 3)).toBe(2)
    expect(proposePoints(solution, ['Rd7'], 3)).toBe(1)
  })

  it('stops at the first move that differs', () => {
    expect(proposePoints(solution, ['Rd7', 'h6', 'Rd8#'], 3)).toBe(1)
    expect(proposePoints(solution, ['Ra1', 'Kf8', 'Rd8#'], 3)).toBe(0)
    expect(proposePoints(solution, [], 3)).toBe(0)
  })

  it('follows a variation of the solution, and finds points deeper in it', () => {
    expect(proposePoints(solution, ['Rd8#'], 3)).toBe(3)
    expect(proposePoints(solution, ['h3', 'Kf8'], 3)).toBe(1)
  })

  it('never proposes more than the exercise is worth', () => {
    expect(proposePoints(solution, ['Rd8#'], 2)).toBe(2)
  })
})

describe('answerPgn and mainLine', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'

  it('writes the entered moves with their variations from the position, so they can be read back', () => {
    let { tree, cursor } = addMove(emptyTree(fen), ROOT, 'd1', 'd7')!
    ;({ tree, cursor } = addMove(tree, cursor, 'g8', 'f8')!)
    ;({ tree } = addMove(tree, ROOT, 'd1', 'd8')!)
    expect(mainLine(tree)).toEqual(['Rd7', 'Kf8'])
    const read = parsePgnTree(answerPgn(tree))
    if ('error' in read) throw new Error(read.error)
    expect(read.start).toBe(fen)
    expect(mainLine(treeFromGame(read))).toEqual(['Rd7', 'Kf8'])
    expect(read.moves.map((move) => move.san)).toEqual(['Rd7', 'Rd8#'])
  })

  it('is empty when no move was entered', () => {
    expect(answerPgn(emptyTree(fen))).toBe('')
    expect(mainLine(emptyTree(fen))).toEqual([])
  })
})

describe('missedCards', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'
  const test = (id: string, verified = true): TestExercise => ({ id, label: id, sort: 0, fen, stars: 2, solution_pgn: '1.Rd8 {[%pts 2]}', page: null, verified })

  it('makes a card for an exercise that earned fewer points than it is worth, with the first solution move as written by the rules', () => {
    expect(missedCards([test('a'), test('b')], [attempt('a', 1), attempt('b', 2)])).toEqual([{ ref_id: 'a', fen, answer: 'Rd8#', lead_fen: null, lead_uci: null }])
  })

  it('goes by the latest attempt', () => {
    expect(missedCards([test('a')], [attempt('a', 0), attempt('a', 2)])).toEqual([])
    expect(missedCards([test('a')], [attempt('a', 2), attempt('a', 0)]).length).toBe(1)
  })

  it('leaves out exercises that were not attempted or not compared with the book', () => {
    expect(missedCards([test('a'), test('b', false)], [attempt('b', 0)])).toEqual([])
  })
})

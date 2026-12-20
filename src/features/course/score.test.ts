import { describe, expect, it } from 'vitest'
import { chapterResult, grade } from './score'
import type { Attempt } from './test-mode'

const scoring = { max_points: 16, excellent: 14, good: 12, pass_mark: 9 }

let clock = 0
function attempt(exercise_id: string, points: number): Attempt {
  clock += 1
  return { id: `a${clock}`, exercise_id, moves: '', points, seconds: 0, created_at: `2026-01-01T00:${String(clock).padStart(2, '0')}:00Z` }
}

describe('grade', () => {
  it('measures points against the scoring table, each mark included', () => {
    expect([16, 14, 13, 12, 11, 9, 8, 0].map((points) => grade(points, scoring))).toEqual(['excellent', 'excellent', 'good', 'good', 'pass', 'pass', 'fail', 'fail'])
  })

  it('has no grade without a pass mark, and manages with a pass mark alone', () => {
    expect(grade(5, { max_points: null, excellent: null, good: null, pass_mark: null })).toBeNull()
    expect(grade(5, { max_points: 8, excellent: null, good: null, pass_mark: 5 })).toBe('pass')
    expect(grade(4, { max_points: 8, excellent: null, good: null, pass_mark: 5 })).toBe('fail')
  })
})

describe('chapterResult', () => {
  const exercises = [{ id: 'a', stars: 2 }, { id: 'b', stars: 1 }]
  const small = { max_points: 3, excellent: 3, good: 2, pass_mark: 2 }

  it('has no result before the test is finished, and says how far it is', () => {
    expect(chapterResult(small, exercises, [])).toEqual({ finished: null, open: null, total: 2 })
    expect(chapterResult(small, exercises, [attempt('a', 2)])).toEqual({ finished: null, open: 1, total: 2 })
  })

  it('grades a finished test', () => {
    expect(chapterResult(small, exercises, [attempt('a', 1), attempt('b', 0)])).toEqual({ finished: { points: 1, max: 3, grade: 'fail' }, open: null, total: 2 })
    expect(chapterResult(small, exercises, [attempt('b', 1), attempt('a', 2)]).finished).toEqual({ points: 3, max: 3, grade: 'excellent' })
  })

  it('keeps the last finished result while a repeat is open, then replaces it', () => {
    const first = [attempt('a', 1), attempt('b', 0)]
    const repeat = [...first, attempt('a', 2)]
    expect(chapterResult(small, exercises, repeat)).toEqual({ finished: { points: 1, max: 3, grade: 'fail' }, open: 1, total: 2 })
    expect(chapterResult(small, exercises, [...repeat, attempt('b', 1)])).toEqual({ finished: { points: 3, max: 3, grade: 'excellent' }, open: null, total: 2 })
  })

  it('adds up the stars when the chapter has no scoring table', () => {
    const none = { max_points: null, excellent: null, good: null, pass_mark: null }
    expect(chapterResult(none, exercises, [attempt('a', 2), attempt('b', 1)]).finished).toEqual({ points: 3, max: 3, grade: null })
  })

  it('ignores attempts on other exercises and never finishes a test without exercises', () => {
    expect(chapterResult(small, exercises, [attempt('x', 1), attempt('a', 1)])).toMatchObject({ finished: null, open: 1 })
    expect(chapterResult(small, [], [attempt('x', 1)])).toEqual({ finished: null, open: null, total: 0 })
  })
})

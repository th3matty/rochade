import { describe, expect, it } from 'vitest'
import { chartRange, chartTicks, ratingProblem, summarize, type Rating } from './rating'

const rating = (date: string, dwz: number): Rating => ({ id: date, date, dwz })

describe('ratingProblem', () => {
  const today = '2026-12-20'

  it('accepts a real date up to today and a plausible rating', () => {
    expect(ratingProblem('2026-12-20', '1642', today)).toBeNull()
    expect(ratingProblem('2020-02-29', ' 1500 ', today)).toBeNull()
  })

  it('rejects a date that is malformed, impossible or in the future', () => {
    expect(ratingProblem('20.12.2026', '1600', today)).toBe('date')
    expect(ratingProblem('2026-13-01', '1600', today)).toBe('date')
    expect(ratingProblem('', '1600', today)).toBe('date')
    expect(ratingProblem('2026-12-21', '1600', today)).toBe('future')
  })

  it('rejects a rating that is not a whole number in a believable range', () => {
    for (const value of ['', 'abc', '16.5', '-5', '99', '3501']) expect(ratingProblem('2026-12-01', value, today)).toBe('dwz')
  })
})

describe('summarize', () => {
  it('has nothing to say without entries', () => {
    expect(summarize([])).toBeNull()
  })

  it('gives the latest value, the change since the first and the distance to the goal, whatever the order', () => {
    expect(summarize([rating('2026-06-01', 1620), rating('2026-01-01', 1540), rating('2026-03-01', 1580)])).toMatchObject({
      latest: { dwz: 1620 }, first: { dwz: 1540 }, change: 80, toGoal: 180,
    })
  })

  it('has no change with one entry, and no distance once the goal is reached', () => {
    expect(summarize([rating('2026-01-01', 1810)])).toMatchObject({ change: null, toGoal: 0 })
  })
})

describe('chartRange', () => {
  it('keeps the goal and every value inside, with round ends', () => {
    expect(chartRange([rating('a', 1540), rating('b', 1620)])).toEqual([1500, 1850])
    expect(chartRange([rating('a', 1890)])).toEqual([1750, 1950])
    expect(chartRange([])).toEqual([1750, 1850])
  })
})

describe('chartTicks', () => {
  it('steps in fifties over a narrow range and wider over a wide one', () => {
    expect(chartTicks([1500, 1850])).toEqual([1500, 1550, 1600, 1650, 1700, 1750, 1800, 1850])
    expect(chartTicks([1200, 1850])).toEqual([1200, 1300, 1400, 1500, 1600, 1700, 1800])
    expect(chartTicks([900, 1850])).toEqual([1000, 1200, 1400, 1600, 1800])
  })
})

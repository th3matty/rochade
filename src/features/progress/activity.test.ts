import { describe, expect, it } from 'vitest'
import type { CourseMap } from '@/features/course/course-map'
import { areaPoints, chapterScores, countByDay, dayKey, lastDays, streaks } from './activity'

// Local noon, so the tests hold in any time zone.
const at = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour)
const iso = (...args: Parameters<typeof at>) => at(...args).toISOString()
const today = at(2026, 12, 20)

describe('countByDay and lastDays', () => {
  it('counts reviews on the local day they happened', () => {
    const counts = countByDay([iso(2026, 12, 20, 8), iso(2026, 12, 20, 23), iso(2026, 12, 18, 1)])
    expect(counts.get('2026-12-20')).toBe(2)
    expect(counts.get('2026-12-18')).toBe(1)
    expect(dayKey(at(2026, 1, 5))).toBe('2026-01-05')
  })

  it('lists the last days up to today, oldest first, with empty days as zero', () => {
    const days = lastDays(countByDay([iso(2026, 12, 20), iso(2026, 12, 18)]), today, 4)
    expect(days.map((item) => `${item.day}:${item.count}`)).toEqual(['2026-12-17:0', '2026-12-18:1', '2026-12-19:0', '2026-12-20:1'])
  })

  it('crosses a month and a year', () => {
    expect(lastDays(new Map(), at(2027, 1, 1), 3).map((item) => item.day)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01'])
  })
})

describe('streaks', () => {
  const on = (...days: number[]) => countByDay(days.map((day) => iso(2026, 12, day)))

  it('counts the days in a row up to today', () => {
    expect(streaks(on(18, 19, 20), today)).toEqual({ current: 3, today: true, longest: 3 })
  })

  it('keeps a streak alive that reaches yesterday', () => {
    expect(streaks(on(18, 19), today)).toEqual({ current: 2, today: false, longest: 2 })
  })

  it('is broken by a missed day', () => {
    expect(streaks(on(15, 16, 17, 20), today)).toEqual({ current: 1, today: true, longest: 3 })
    expect(streaks(on(15, 16, 17), today)).toEqual({ current: 0, today: false, longest: 3 })
  })

  it('counts several reviews on one day once, and nothing without reviews', () => {
    expect(streaks(countByDay([iso(2026, 12, 20, 9), iso(2026, 12, 20, 18)]), today).current).toBe(1)
    expect(streaks(new Map(), today)).toEqual({ current: 0, today: false, longest: 0 })
  })

  it('finds the longest run across a month end', () => {
    const counts = countByDay([iso(2026, 11, 29), iso(2026, 11, 30), iso(2026, 12, 1), iso(2026, 12, 2), iso(2026, 12, 10)])
    expect(streaks(counts, today).longest).toBe(4)
  })
})

describe('chapterScores and areaPoints', () => {
  const item = (number: number, area: CourseMap['chapters'][number]['chapter']['area'], finished: { points: number; max: number } | null): CourseMap['chapters'][number] => ({
    chapter: { id: `c${number}`, course_id: 'k', number, title: `Chapter ${number}`, area, page_from: null, page_to: null, max_points: 16, excellent: 14, good: 12, pass_mark: 9 },
    content: { lesson: 1, test: 12, unverified: 0 },
    result: { finished: finished ? { ...finished, grade: 'good' } : null, open: null, total: 12 },
  })
  const maps: CourseMap[] = [{ course: { id: 'k', user_id: 'u', key: 'b', title: 'B' }, chapters: [item(1, 'tactics', { points: 12, max: 16 }), item(2, 'endgame', { points: 20, max: 27 }), item(3, 'tactics', { points: 10, max: 16 }), item(4, 'opening', null), item(5, null, { points: 30, max: 40 })] }]

  it('lists the chapters with a finished test', () => {
    expect(chapterScores(maps).map((score) => `${score.chapter.number}:${score.points}/${score.max}`)).toEqual(['1:12/16', '2:20/27', '3:10/16', '5:30/40'])
  })

  it('adds up points per area in the fixed order of the areas, leaving out areas without a finished test and chapters without an area', () => {
    expect(areaPoints(chapterScores(maps))).toEqual([
      { area: 'tactics', earned: 22, possible: 32, chapters: 2 },
      { area: 'endgame', earned: 20, possible: 27, chapters: 1 },
    ])
  })
})

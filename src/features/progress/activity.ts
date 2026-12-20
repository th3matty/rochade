import { AREAS, type Area, type Chapter, type CourseMap } from '@/features/course/course-map'
import type { Grade } from '@/features/course/score'

/** Pure logic of the progress view: review activity by day, streaks, and how the book is going. */

/** A day in the viewer's own time zone, as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function daysBefore(today: Date, days: number): Date {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  date.setDate(date.getDate() - days)
  return date
}

/** Reviews per day by local day, from review times given as ISO strings. */
export function countByDay(times: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const time of times) {
    const key = dayKey(new Date(time))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export type DayCount = { day: string; date: Date; count: number }

/** The last `days` days up to and including today, oldest first, each with its number of reviews. */
export function lastDays(counts: Map<string, number>, today: Date, days: number): DayCount[] {
  return Array.from({ length: days }, (_, index) => {
    const date = daysBefore(today, days - 1 - index)
    const day = dayKey(date)
    return { day, date, count: counts.get(day) ?? 0 }
  })
}

export type Streaks = {
  /** Days in a row with a review, ending today. A streak that reaches yesterday is still alive: today is not over. */
  current: number
  /** Whether today already has a review. */
  today: boolean
  longest: number
}

export function streaks(counts: Map<string, number>, today: Date): Streaks {
  const has = (daysAgo: number) => (counts.get(dayKey(daysBefore(today, daysAgo))) ?? 0) > 0
  let current = 0
  for (let daysAgo = has(0) ? 0 : 1; has(daysAgo); daysAgo += 1) current += 1

  let longest = 0
  let run = 0
  let previous: number | null = null
  for (const day of [...counts.keys()].sort()) {
    const [year, month, date] = day.split('-').map(Number)
    // Noon keeps the day count right across a daylight-saving change.
    const stamp = Math.round(new Date(year, month - 1, date, 12).getTime() / 86_400_000)
    run = previous !== null && stamp - previous === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = stamp
  }
  return { current, today: has(0), longest }
}

export type ChapterScore = { chapter: Chapter; points: number; max: number; grade: Grade | null }

/** The chapters with a finished test, in book order, across all courses. */
export function chapterScores(maps: CourseMap[]): ChapterScore[] {
  return maps.flatMap((map) =>
    map.chapters.flatMap((item) => (item.result.finished ? [{ chapter: item.chapter, points: item.result.finished.points, max: item.result.finished.max, grade: item.result.finished.grade }] : [])),
  )
}

export type AreaPoints = { area: Area; earned: number; possible: number; chapters: number }

/** Points earned out of points possible per area, counting the chapters whose test is finished. Areas without one are left out. */
export function areaPoints(scores: ChapterScore[]): AreaPoints[] {
  return AREAS.flatMap((area) => {
    const own = scores.filter((score) => score.chapter.area === area)
    if (own.length === 0) return []
    return [{ area, earned: own.reduce((sum, score) => sum + score.points, 0), possible: own.reduce((sum, score) => sum + score.max, 0), chapters: own.length }]
  })
}

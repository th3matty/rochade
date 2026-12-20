import { splitSittings, type Attempt } from './test-mode'

/** Pure logic of a chapter's result: the points of a finished test against the book's scoring table. */

export type Grade = 'excellent' | 'good' | 'pass' | 'fail'

export type Scoring = { max_points: number | null; excellent: number | null; good: number | null; pass_mark: number | null }

/** Null when the chapter has no pass mark to measure against. */
export function grade(points: number, scoring: Scoring): Grade | null {
  if (scoring.pass_mark === null) return null
  if (scoring.excellent !== null && points >= scoring.excellent) return 'excellent'
  if (scoring.good !== null && points >= scoring.good) return 'good'
  return points >= scoring.pass_mark ? 'pass' : 'fail'
}

export type ChapterResult = {
  /** The latest test that was finished: every exercise answered in one sitting. */
  finished: { points: number; max: number; grade: Grade | null } | null
  /** Exercises answered in a sitting that is still open; null when none is. */
  open: number | null
  total: number
}

/**
 * What a chapter's attempts amount to. A later sitting that is still open does not replace the
 * result of the last finished one. `exercises` are the test positions the chapter has now.
 */
export function chapterResult(scoring: Scoring, exercises: { id: string; stars: number | null }[], attempts: Attempt[]): ChapterResult {
  const ids = new Set(exercises.map((exercise) => exercise.id))
  const max = scoring.max_points ?? exercises.reduce((sum, exercise) => sum + (exercise.stars ?? 0), 0)
  const sittings = splitSittings(attempts.filter((attempt) => ids.has(attempt.exercise_id)))
  let finished: ChapterResult['finished'] = null
  for (const sitting of sittings.toReversed()) {
    if (ids.size === 0 || sitting.length < ids.size) continue
    const points = sitting.reduce((sum, attempt) => sum + attempt.points, 0)
    finished = { points, max, grade: grade(points, scoring) }
    break
  }
  const latest = sittings.at(-1)
  const open = latest && latest.length < ids.size ? latest.length : null
  return { finished, open, total: ids.size }
}

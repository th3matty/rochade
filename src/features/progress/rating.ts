/** Pure logic of the rating history: checking an entry and summing up the history. */

/** The goal the app is built around. */
export const DWZ_GOAL = 1800

export type Rating = { id: string; date: string; dwz: number }

export type RatingInput = { date: string; dwz: number }

/** Why an entry cannot be saved, or null when it can. `today` is an ISO date. */
export function ratingProblem(date: string, dwz: string, today: string): 'date' | 'future' | 'dwz' | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return 'date'
  if (date > today) return 'future'
  const value = Number(dwz)
  if (!/^\d+$/.test(dwz.trim()) || value < 100 || value > 3500) return 'dwz'
  return null
}

export type RatingSummary = {
  latest: Rating
  /** Points gained since the first entry; null with a single entry. */
  change: number | null
  first: Rating
  /** Points still missing to the goal; zero once it is reached. */
  toGoal: number
}

/** Null without entries. Entries may come in any order. */
export function summarize(ratings: Rating[], goal = DWZ_GOAL): RatingSummary | null {
  if (ratings.length === 0) return null
  const ordered = [...ratings].sort((a, b) => a.date.localeCompare(b.date))
  const first = ordered[0]
  const latest = ordered.at(-1)!
  return { latest, first, change: ordered.length > 1 ? latest.dwz - first.dwz : null, toGoal: Math.max(0, goal - latest.dwz) }
}

/** The lowest and highest value a chart of these ratings should show, with the goal inside and round numbers at the ends. */
export function chartRange(ratings: Rating[], goal = DWZ_GOAL): [number, number] {
  const values = [...ratings.map((rating) => rating.dwz), goal]
  const low = Math.floor((Math.min(...values) - 25) / 50) * 50
  const high = Math.ceil((Math.max(...values) + 25) / 50) * 50
  return [Math.max(0, low), high]
}

/** Round axis values between the ends of a chart range, so the goal and the gridlines fall on numbers one would say aloud. */
export function chartTicks([low, high]: [number, number]): number[] {
  const span = high - low
  const step = span <= 400 ? 50 : span <= 800 ? 100 : 200
  const ticks: number[] = []
  for (let value = Math.ceil(low / step) * step; value <= high; value += step) ticks.push(value)
  return ticks
}

import { describe, expect, it } from 'vitest'
import { newCardState, review } from './scheduler'

const now = new Date('2026-12-21T10:00:00Z')
const days = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000

describe('scheduler', () => {
  it('makes a new card that is due at once', () => {
    expect(newCardState(now)).toMatchObject({ due: now.toISOString(), state: 0, reps: 0, lapses: 0, last_review: null })
  })

  it('pushes a known move further out with every good review', () => {
    const first = review(newCardState(now), 'good', now)
    const second = review(first.card, 'good', new Date(first.card.due))
    const third = review(second.card, 'good', new Date(second.card.due))
    expect(first.card.reps).toBe(1)
    expect(days(now.toISOString(), first.card.due)).toBeLessThan(1)
    expect(second.card.scheduled_days).toBeGreaterThanOrEqual(1)
    expect(third.card.scheduled_days).toBeGreaterThan(second.card.scheduled_days)
  })

  it('brings a forgotten move back sooner and counts the lapse', () => {
    const learned = review(review(newCardState(now), 'good', now).card, 'good', new Date('2026-12-21T10:10:00Z'))
    const at = new Date(learned.card.due)
    const forgotten = review(learned.card, 'again', at)
    const remembered = review(learned.card, 'good', at)
    expect(forgotten.card.lapses).toBe(1)
    expect(new Date(forgotten.card.due).getTime()).toBeLessThan(new Date(remembered.card.due).getTime())
  })

  it('logs the rating and the days since the last review', () => {
    const first = review(newCardState(now), 'good', now)
    expect(first.log).toEqual({ rating: 3, reviewed_at: now.toISOString(), elapsed_days: 0 })
    const later = review(first.card, 'again', new Date('2026-12-23T10:00:00Z'))
    expect(later.log).toMatchObject({ rating: 1, elapsed_days: 2 })
  })

  it('survives a round trip through plain values', () => {
    const first = review(newCardState(now), 'good', now).card
    expect(review(JSON.parse(JSON.stringify(first)), 'good', new Date(first.due)).card.reps).toBe(2)
  })
})

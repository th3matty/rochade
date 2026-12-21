import { describe, expect, it } from 'vitest'
import { dueByKind, dueCards, nextDue, withPending, type OutboxEntry } from './offline-cards'
import type { CardState } from './scheduler'

const now = new Date('2026-12-20T12:00:00Z')
const state = (due: string): CardState => ({ due, stability: 1, difficulty: 5, scheduled_days: 1, learning_steps: 0, state: 2, reps: 1, lapses: 0, last_review: null })
const card = (id: string, due: string, kind = 'repertoire') => ({ id, kind, ...state(due) })
const entry = (id: string, card_id: string, due: string): OutboxEntry => ({ id, card_id, state: { ...state(due), reps: 2 }, log: { rating: 3, reviewed_at: now.toISOString(), elapsed_days: 1 } })

describe('dueCards', () => {
  const cards = [card('late', '2026-12-25T00:00:00Z'), card('b', '2026-12-19T00:00:00Z'), card('a', '2026-12-01T00:00:00Z'), card('now', '2026-12-20T12:00:00Z')]

  it('returns what is due now, oldest first, and leaves the rest', () => {
    expect(dueCards(cards, now, 10).map((item) => item.id)).toEqual(['a', 'b', 'now'])
  })

  it('stops at the limit', () => {
    expect(dueCards(cards, now, 2).map((item) => item.id)).toEqual(['a', 'b'])
  })
})

describe('withPending', () => {
  const cards = [card('a', '2026-12-01T00:00:00Z'), card('b', '2026-12-02T00:00:00Z')]

  it('lays a waiting review over the server copy, so a reviewed card is not due again', () => {
    const merged = withPending(cards, [entry('l1', 'a', '2026-12-27T00:00:00Z')])
    expect(merged[0]).toMatchObject({ id: 'a', due: '2026-12-27T00:00:00Z', reps: 2 })
    expect(merged[1]).toBe(cards[1])
    expect(dueCards(merged, now, 10).map((item) => item.id)).toEqual(['b'])
  })

  it('lets the later of two reviews of one card win, and ignores reviews of cards that are not there', () => {
    const merged = withPending(cards, [entry('l1', 'a', '2026-12-21T00:00:00Z'), entry('l2', 'a', '2026-12-30T00:00:00Z'), entry('l3', 'gone', '2026-12-30T00:00:00Z')])
    expect(merged[0].due).toBe('2026-12-30T00:00:00Z')
    expect(merged.length).toBe(2)
  })

  it('returns the cards untouched when nothing waits', () => {
    expect(withPending(cards, [])).toBe(cards)
  })
})

describe('dueByKind', () => {
  it('counts due cards by kind and leaves out what is not due', () => {
    const cards = [card('a', '2026-12-01T00:00:00Z', 'repertoire'), card('b', '2026-12-01T00:00:00Z', 'exercise'), card('c', '2026-12-01T00:00:00Z', 'exercise'), card('d', '2026-12-30T00:00:00Z', 'game')]
    expect(dueByKind(cards, now)).toEqual({ repertoire: 1, exercise: 2, game: 0 })
  })
})

describe('nextDue', () => {
  it('is the earliest time among the cards that are not due yet', () => {
    const cards = [{ due: '2026-12-01T00:00:00Z' }, { due: '2027-01-05T08:00:00Z' }, { due: '2026-12-30T09:30:00Z' }]
    expect(nextDue(cards, new Date('2026-12-20T00:00:00Z'))).toBe('2026-12-30T09:30:00Z')
  })

  it('is null when every card is due or there is none', () => {
    expect(nextDue([{ due: '2026-12-01T00:00:00Z' }], new Date('2026-12-20T00:00:00Z'))).toBeNull()
    expect(nextDue([], new Date('2026-12-20T00:00:00Z'))).toBeNull()
  })
})

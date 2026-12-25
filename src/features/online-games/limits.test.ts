import { describe, expect, it } from 'vitest'
import { cardsToRemove, linesWithinLimit, roomForCards, type HeldCard } from './limits'

const card = (id: string, reps: number, scheduled_days: number, due = '2027-01-10T00:00:00Z'): HeldCard => ({ id, reps, scheduled_days, due })
const line = (id: string, day: number) => ({ id, playedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00Z` })
const game = (url: string, day: number) => ({ url, playedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00Z` })

describe('cardsToRemove', () => {
  it('takes the cards with the longest interval first', () => {
    const cards = [card('a', 3, 10), card('b', 5, 120), card('c', 2, 45), card('d', 1, 1)]
    expect(cardsToRemove(cards, 2)).toEqual(['b', 'c'])
  })

  it('never takes a card that was not trained yet', () => {
    const cards = [card('new-1', 0, 0), card('a', 1, 3), card('new-2', 0, 0)]
    expect(cardsToRemove(cards, 3)).toEqual(['a'])
  })

  it('takes the card that is due later when the intervals are the same', () => {
    const cards = [card('soon', 4, 30, '2027-01-05T00:00:00Z'), card('late', 4, 30, '2027-01-25T00:00:00Z')]
    expect(cardsToRemove(cards, 1)).toEqual(['late'])
  })

  it('gives the same answer for cards that are alike in everything, whatever their order', () => {
    expect(cardsToRemove([card('b', 1, 7), card('a', 1, 7)], 1)).toEqual(['a'])
    expect(cardsToRemove([card('a', 1, 7), card('b', 1, 7)], 1)).toEqual(['a'])
  })

  it('takes none when none has to go', () => {
    expect(cardsToRemove([card('a', 1, 7)], 0)).toEqual([])
    expect(cardsToRemove([card('a', 1, 7)], -4)).toEqual([])
  })
})

describe('roomForCards', () => {
  it('removes nothing while the new cards fit', () => {
    expect(roomForCards([card('a', 1, 7), card('b', 0, 0)], 2, 4)).toEqual({ remove: [], take: 2 })
  })

  it('removes as many of the best known cards as the new ones need', () => {
    const held = [card('a', 2, 9), card('b', 6, 200), card('c', 3, 60), card('d', 0, 0)]
    expect(roomForCards(held, 2, 4)).toEqual({ remove: ['b', 'c'], take: 2 })
  })

  it('takes fewer new cards when too few of the held ones were trained', () => {
    const held = [card('a', 0, 0), card('b', 1, 4), card('c', 0, 0)]
    expect(roomForCards(held, 3, 3)).toEqual({ remove: ['b'], take: 1 })
  })

  it('takes no new card when no held one was trained', () => {
    expect(roomForCards([card('a', 0, 0), card('b', 0, 0)], 2, 2)).toEqual({ remove: [], take: 0 })
  })

  it('brings an account that holds more than the limit back under it', () => {
    const held = [card('a', 1, 5), card('b', 2, 50), card('c', 3, 20), card('d', 4, 80)]
    expect(roomForCards(held, 1, 2)).toEqual({ remove: ['d', 'b', 'c'], take: 1 })
  })
})

describe('linesWithinLimit', () => {
  it('adds every new game while there is room', () => {
    const fresh = [game('x', 20), game('y', 21)]
    expect(linesWithinLimit([line('a', 10)], fresh, 3)).toEqual({ add: fresh, drop: [] })
  })

  it('drops the oldest known lines for newer games', () => {
    const known = [line('a', 12), line('b', 11), line('c', 10)]
    const fresh = [game('x', 21), game('y', 20)]
    expect(linesWithinLimit(known, fresh, 3)).toEqual({ add: fresh, drop: ['b', 'c'] })
  })

  it('leaves out new games that are older than everything that stays', () => {
    const known = [line('a', 12), line('b', 11)]
    const fresh = [game('new', 15), game('old', 5)]
    expect(linesWithinLimit(known, fresh, 3)).toEqual({ add: [fresh[0]], drop: [] })
  })

  it('mixes old and new by the time the games ended', () => {
    const known = [line('a', 14), line('b', 10), line('c', 6)]
    const fresh = [game('x', 12), game('y', 8), game('z', 4)]
    expect(linesWithinLimit(known, fresh, 4)).toEqual({ add: [fresh[0], fresh[1]], drop: ['c'] })
  })

  it('keeps the known line when a new game ended at the same moment', () => {
    expect(linesWithinLimit([line('a', 10)], [game('x', 10)], 1)).toEqual({ add: [], drop: [] })
  })

  it('brings an account that holds more than the limit back under it', () => {
    expect(linesWithinLimit([line('a', 12), line('b', 11), line('c', 10)], [], 2)).toEqual({ add: [], drop: ['c'] })
  })
})

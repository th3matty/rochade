/**
 * Pure logic for the limits on what the online games leave in an account: which cards and which
 * game lines go when new ones would exceed them. The database holds the same limits by itself
 * (migration 20270103000000_online_limits.sql); it only refuses or trims, the choice is made here.
 */

/** Cards from online games per account. Cards from repertoires, the book and library games do not count. */
export const MOST_GAME_CARDS = 1000
/** Game lines per account, whatever the number of sites. */
export const MOST_GAME_LINES = 500

/** What the choice needs to know of a card that is held. */
export type HeldCard = { id: string; reps: number; scheduled_days: number; due: string }

/**
 * The `count` cards that go first: the ones known best, which are those with the longest
 * interval between reviews; of two with the same interval the one that is due later. A card
 * never trained is not among them, so fewer than `count` may be returned.
 */
export function cardsToRemove(cards: HeldCard[], count: number): string[] {
  if (count <= 0) return []
  return cards
    .filter((card) => card.reps > 0)
    .sort((a, b) => b.scheduled_days - a.scheduled_days || Date.parse(b.due) - Date.parse(a.due) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, count)
    .map((card) => card.id)
}

/**
 * Makes room for `fresh` new cards beside the ones held: which held cards are removed, and how
 * many of the new ones can be taken. Not all can when too few of the held ones were ever trained.
 */
export function roomForCards(held: HeldCard[], fresh: number, limit = MOST_GAME_CARDS): { remove: string[]; take: number } {
  const over = held.length + fresh - limit
  const remove = cardsToRemove(held, over)
  return { remove, take: Math.max(0, fresh - Math.max(0, over - remove.length)) }
}

/**
 * Which of the new games get a line and which known lines go, so that the newest `limit` games
 * stay: the oldest go first, by the time the game ended. Of two games that ended at the same
 * moment the known one stays.
 */
export function linesWithinLimit<Fresh extends { playedAt: string }>(known: { id: string; playedAt: string }[], fresh: Fresh[], limit = MOST_GAME_LINES): { add: Fresh[]; drop: string[] } {
  const all = [...known.map((line) => ({ at: Date.parse(line.playedAt), id: line.id as string | null, game: null as Fresh | null })), ...fresh.map((game) => ({ at: Date.parse(game.playedAt), id: null, game }))]
  // The sort keeps the order of equals, and the known lines come first in the list.
  const kept = new Set([...all].sort((a, b) => b.at - a.at).slice(0, limit))
  return {
    add: all.flatMap((item) => (item.game && kept.has(item) ? [item.game] : [])),
    drop: all.flatMap((item) => (item.id && !kept.has(item) ? [item.id] : [])),
  }
}

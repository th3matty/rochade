import { card, expect, move, test } from './test.ts'

const BEFORE_BLUNDER = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'

test('a game line unfolds its cards as small boards, and a card can be removed', async ({ page, db }) => {
  const [game] = db.seed('online_games', [
    { source: 'lichess', url: 'https://lichess.org/abcd1234', played_at: '2026-12-12T12:00:00.000Z', time_class: 'rapid', time_control: '600+0', result: '1-0', eco: 'C20', opening: null, my_color: 'black', player: 'anna_example', reviewed_at: '2026-12-13T08:00:00.000Z', inaccuracies: 1, mistakes: 1, blunders: 1, cards: 2 },
  ])
  const [blunder, older, other] = db.seed('cards', [
    card('game', new Date('2026-12-01T08:00:00.000Z'), { online_game_id: game.id, fen: BEFORE_BLUNDER, answer: 'g6', played: 'Nf6', lead_uci: 'f1c4' }),
    // Made before the played move was kept, and due in the future.
    card('game', new Date('2031-03-05T08:00:00.000Z'), { online_game_id: game.id, answer: 'e4', state: 2, reps: 2 }),
    card('repertoire', new Date('2026-12-01T08:00:00.000Z')),
  ])
  db.seed('review_logs', [{ card_id: older.id, rating: 3, reviewed_at: '2026-12-21T08:00:00.000Z', elapsed_days: 0 }])

  await page.goto('/games')
  const line = page.getByTestId('online-games').getByRole('listitem').first()
  const count = line.getByRole('button', { name: '2 cards' })
  await expect(count).toHaveAttribute('aria-expanded', 'false')
  await count.click()
  await expect(count).toHaveAttribute('aria-expanded', 'true')

  const cards = line.getByTestId('line-cards').getByRole('listitem')
  await expect(cards).toHaveCount(2)
  await expect(cards.locator('cg-board')).toHaveCount(2)
  const first = cards.filter({ hasText: 'Better: g6' })
  await expect(first).toContainText('You played Nf6.')
  await expect(first).toContainText('Due now')
  const second = cards.filter({ hasText: 'Better: e4' })
  await expect(second).not.toContainText('You played')
  await expect(second).toContainText('Due on Mar 5, 2031')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // Removing asks first; Cancel keeps the card.
  await second.getByRole('button', { name: 'Remove card' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Remove this card?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(db.rows('cards')).toHaveLength(3)

  await second.getByRole('button', { name: 'Remove card' }).click()
  await dialog.getByRole('button', { name: 'Remove card' }).click()
  await expect(page.getByText('The card was removed.')).toBeVisible()
  await expect(cards).toHaveCount(1)
  await expect(line.getByRole('button', { name: '1 card' })).toBeVisible()
  expect(db.rows('cards').map((row) => row.id)).toEqual([blunder.id, other.id])
  expect(db.rows('review_logs')).toEqual([])
  expect(db.rows('online_games')[0].cards).toBe(1)

  // Folding the line again takes the boards away.
  await line.getByRole('button', { name: '1 card' }).click()
  await expect(line.getByTestId('line-cards')).toBeHidden()
})

test('a card on a game line opens in training and the other cards of the game follow; one that is not due is only practised', async ({ page, db }) => {
  const [game] = db.seed('online_games', [
    { source: 'lichess', url: 'https://lichess.org/abcd1234', played_at: '2026-12-12T12:00:00.000Z', time_class: 'rapid', time_control: '600+0', result: '1-0', eco: 'C20', opening: null, my_color: 'white', player: 'anna_example', reviewed_at: '2026-12-13T08:00:00.000Z', inaccuracies: 0, mistakes: 2, blunders: 0, cards: 2 },
  ])
  const [due, ahead] = db.seed('cards', [
    card('game', new Date('2026-12-01T08:00:00.000Z'), { online_game_id: game.id }),
    card('game', new Date('2031-03-05T08:00:00.000Z'), { online_game_id: game.id, answer: 'd4', state: 2, reps: 2 }),
    // Due as well, but not asked for.
    card('repertoire', new Date('2026-12-01T08:00:00.000Z')),
  ])
  const scheduled = ahead.due

  await page.goto('/games')
  const line = page.getByTestId('online-games').getByRole('listitem').first()
  await line.getByRole('button', { name: '2 cards' }).click()
  await line.getByTestId('line-cards').getByRole('listitem').filter({ hasText: 'Better: d4' }).getByRole('link', { name: 'Train this card' }).click()

  // The card asked for comes first, without touching its schedule: it is not due.
  await expect(page).toHaveURL(new RegExp(`/train\\?card=${ahead.id}`))
  const panel = page.getByTestId('train')
  await expect(panel).toContainText('2 cards left')
  await expect(panel).toContainText('Practice only: this card is not due, so its schedule stays as it is.')
  await expect(page.getByRole('radiogroup', { name: 'Which cards' })).toHaveCount(0)
  await move(page, 'd2', 'd4')
  await page.getByRole('button', { name: 'Next' }).click()
  expect(db.rows('review_logs')).toEqual([])
  expect(ahead.due).toBe(scheduled)

  // The other card of the game follows; it is due and counts as a review. The repertoire card is not part of this.
  await expect(panel).toContainText('1 card left')
  await expect(panel).not.toContainText('Practice only')
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByTestId('train-done')).toContainText('Done: 1 card reviewed.')
  await expect.poll(() => db.rows('review_logs').map((log) => log.card_id)).toEqual([due.id])
  await page.getByTestId('train-done').getByRole('link', { name: 'To the games' }).click()
  await expect(page.getByTestId('online-games')).toBeVisible()
})

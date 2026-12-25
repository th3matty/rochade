import { card, expect, move, setOffline, test } from './test.ts'

const HOUR = 3_600_000
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'
const LINE = { source: 'lichess', url: 'https://lichess.org/abcd1234', played_at: '2026-12-12T12:00:00.000Z', time_class: 'rapid', time_control: '600+0', result: '1-0', eco: 'A00', opening: null, my_color: 'white', player: 'anna_example', reviewed_at: '2026-12-13T08:00:00.000Z', inaccuracies: 0, mistakes: 1, blunders: 0, cards: 1 }

test('training takes all cards, the repertoire or the own games, and a card from a game names its game', async ({ page, db }) => {
  const now = Date.now()
  const [game] = db.seed('online_games', [LINE])
  const [, , fromGame] = db.seed('cards', [
    card('repertoire', new Date(now - 3 * HOUR)),
    card('exercise', new Date(now - 2 * HOUR), { fen: AFTER_E4, answer: 'e5' }),
    card('game', new Date(now - HOUR), { online_game_id: game.id, played: 'a3' }),
  ])

  await page.goto('/train')
  const choice = (name: string) => page.getByRole('radiogroup', { name: 'Which cards' }).getByRole('radio', { name })
  const panel = page.getByTestId('train')
  await expect(choice('All (3)')).toBeChecked()
  await expect(choice('Repertoire (1)')).not.toBeChecked()
  await expect(panel).toContainText('3 cards left')

  // Own games only. The move that was played is not shown.
  await choice('Own games (1)').click()
  await expect(panel).toContainText('1 card left')
  await expect(panel.getByRole('status')).toHaveText('White to move: find a better move than the one played in your game.')
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()

  // After the answer a line names the game, with the link to it.
  const done = page.getByTestId('train-done')
  await expect(done).toContainText('Done: 1 card reviewed.')
  const origin = page.getByTestId('train-origin').getByRole('link')
  await expect(origin).toContainText('Last card: from your game of Dec 12, 2026 on Lichess')
  await expect(origin).toHaveAttribute('href', 'https://lichess.org/abcd1234')
  await expect(choice('Own games (0)')).toBeChecked()
  await expect.poll(() => db.rows('review_logs').map((log) => log.card_id)).toEqual([fromGame.id])
  // Where the card came from is not written back with its schedule.
  expect(Object.keys(db.rows('cards')[2])).not.toContain('game')

  // The choice is remembered on the device.
  await page.reload()
  await expect(choice('Own games (0)')).toBeChecked()
  await expect(page.getByTestId('train-none')).toHaveText('No card of this kind is due.')

  // A missed book exercise is part of "All" only.
  await choice('Repertoire (1)').click()
  await expect(panel).toContainText('1 card left')
  await choice('All (2)').click()
  await expect(panel).toContainText('2 cards left')
  await expect(panel.getByRole('status')).toHaveText('White to move: play your repertoire move.')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('without a connection a card from a game still names its game', async ({ page, db }) => {
  const [game] = db.seed('online_games', [LINE])
  db.seed('cards', [card('game', new Date(Date.now() - HOUR), { online_game_id: game.id, played: 'a3' })])

  // A visit with a connection leaves a copy of the cards on the device.
  await page.goto('/')
  await expect(page.getByTestId('due')).toContainText('1 card is due.')
  await setOffline(page, db, true)

  await page.goto('/train')
  await expect(page.getByTestId('train').getByRole('status')).toHaveText('White to move: find a better move than the one played in your game.')
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByTestId('train-origin').getByRole('link')).toHaveAttribute('href', 'https://lichess.org/abcd1234')
})

test('a card from a game accepts a move as good as the first choice, and then shows the first choice', async ({ page, db }) => {
  const [two, one] = db.seed('cards', [
    card('game', new Date(Date.now() - 2 * HOUR), { played: 'a3', also: ['d4'] }),
    // A card from before the other good moves were kept has its one answer.
    card('game', new Date(Date.now() - HOUR), { fen: AFTER_E4, answer: 'e5' }),
  ])

  await page.goto('/train')
  const panel = page.getByTestId('train')
  await expect(panel.getByRole('status')).toHaveText('White to move: find a better move than the one played in your game.')
  await move(page, 'd2', 'd4')
  await expect(panel.getByRole('status')).toHaveText("Correct, that is as good. The engine's first choice is e4.")
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(panel.getByRole('status')).toHaveText('Black to move: find a better move than the one played in your game.')
  await move(page, 'd7', 'd5', 'black')
  await expect(panel.getByRole('alert')).toHaveText('Not this one. Try again.')
  await move(page, 'e7', 'e5', 'black')
  await expect(panel.getByRole('status')).toHaveText('Correct.')

  // The move that was as good counts as known, the other card as missed.
  await expect.poll(() => db.rows('review_logs').map((log) => [log.card_id, log.rating])).toEqual([[two.id, 3], [one.id, 1]])
})

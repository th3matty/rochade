import { card, expect, test } from './test.ts'

/** A game line as a fetch stored it, reviewed. The names are made up. */
function line(source: 'chesscom' | 'lichess', id: string, day: number) {
  const url = source === 'chesscom' ? `https://www.chess.com/game/live/${id}` : `https://lichess.org/${id}`
  return { source, url, played_at: `2026-12-${day}T12:00:00.000Z`, time_class: 'rapid', time_control: '600', result: '1-0', eco: 'C50', opening: null, my_color: 'white', player: 'anna_example', reviewed_at: '2026-12-20T08:00:00.000Z', inaccuracies: 0, mistakes: 1, blunders: 0, cards: 1 }
}

test('the training from online games is reset for one site, and offered when the name changes', async ({ page, db }) => {
  Object.assign(db.rows('profiles')[0], { chesscom_username: 'anna_example', lichess_username: 'anna_example' })
  const [first, second, fromLichess] = db.seed('online_games', [line('chesscom', '1', 10), line('chesscom', '2', 11), line('lichess', 'abcd1234', 12)])
  const due = new Date('2027-01-10T08:00:00.000Z')
  const [trained, , kept, repertoire, viewer] = db.seed('cards', [
    card('game', due, { online_game_id: first.id, state: 2, reps: 3 }),
    card('game', due, { online_game_id: second.id }),
    card('game', due, { online_game_id: fromLichess.id }),
    card('repertoire', due),
    // Made by one click in the viewer of a library game: it has no game line.
    card('game', due),
  ])
  db.seed('review_logs', [
    { card_id: trained.id, rating: 3, reviewed_at: '2026-12-21T08:00:00.000Z', elapsed_days: 0 },
    { card_id: kept.id, rating: 3, reviewed_at: '2026-12-21T08:00:00.000Z', elapsed_days: 0 },
  ])

  await page.goto('/settings')
  const reset = page.getByRole('group', { name: 'Reset training from online games' })
  await expect(reset.getByRole('button')).toHaveText(['Chess.com', 'Lichess', 'Chess.com and Lichess'])

  // The app's own dialog says what goes; Cancel changes nothing.
  await reset.getByRole('button', { name: 'Chess.com', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Reset training from Chess.com?')
  await expect(dialog).toContainText('Game lines: 2. Cards: 2.')
  await expect(dialog).toContainText('the learning progress of these cards is lost')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(db.rows('online_games')).toHaveLength(3)

  await reset.getByRole('button', { name: 'Chess.com', exact: true }).click()
  await dialog.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(page.getByText('Removed. Game lines: 2. Cards: 2.')).toBeVisible()
  // The lines of that site, their cards and the history of those cards are gone; everything else stays.
  expect(db.rows('online_games').map((row) => row.id)).toEqual([fromLichess.id])
  expect(db.rows('cards').map((row) => row.id)).toEqual([kept.id, repertoire.id, viewer.id])
  expect(db.rows('review_logs').map((row) => row.card_id)).toEqual([kept.id])
  await expect(reset.getByRole('button')).toHaveText(['Lichess'])

  // Another name for a site that has games here: the reset for that site is offered next to the field.
  await expect(page.getByTestId('lichess-other-name')).toBeHidden()
  await page.getByRole('textbox', { name: 'Lichess username' }).fill('anna_second')
  const hint = page.getByTestId('lichess-other-name')
  await expect(hint).toContainText('The games here were fetched as "anna_example".')
  await hint.getByRole('button', { name: 'Reset training from Lichess?' }).click()
  await expect(dialog).toContainText('Game lines: 1. Cards: 1.')
  await dialog.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(page.getByText('Removed. Game lines: 1. Cards: 1.')).toBeVisible()
  expect(db.rows('online_games')).toEqual([])
  expect(db.rows('cards').map((row) => row.id)).toEqual([repertoire.id, viewer.id])
  await expect(reset).toBeHidden()
  await expect(hint).toBeHidden()
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

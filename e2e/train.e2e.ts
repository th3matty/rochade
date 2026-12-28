import { card, expect, move, setOffline, test } from './test.ts'
import { USER } from './fake-supabase.ts'

const HOUR = 3_600_000
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'
/** The ratings as the scheduler stores them. */
const AGAIN = 1
const GOOD = 3

test('a known and a missed card are rescheduled and their reviews reach the server', async ({ page, db }) => {
  const now = Date.now()
  const [first, second] = db.seed('cards', [
    card('repertoire', new Date(now - 2 * HOUR)),
    card('exercise', new Date(now - HOUR), { fen: AFTER_E4, answer: 'e5' }),
    card('game', new Date(now + 30 * 24 * HOUR)),
  ])

  await page.goto('/train')
  const panel = page.getByTestId('train')
  await expect(panel).toContainText('2 cards left')
  await expect(panel.getByRole('status')).toHaveText('White to move: play your repertoire move.')

  // The first card is known.
  await move(page, 'e2', 'e4')
  await expect(panel.getByRole('status')).toHaveText('Correct.')
  // The next card comes when it is asked for; the answered one no longer counts.
  await expect(page.getByTestId('train-left')).toHaveText('1 card left')
  await page.getByRole('button', { name: 'Next' }).click()

  // The second is missed. The answer is not given away: two tries first, then the light bulb
  // marks the piece, and only a second click shows the move.
  await expect(panel.getByRole('status')).toHaveText('Black to move: play the first move of the solution.')
  await move(page, 'd7', 'd5', 'black')
  await expect(panel.getByRole('alert')).toHaveText('Not this one. Try again.')
  await expect(panel.getByRole('button')).toHaveCount(0)
  await move(page, 'd7', 'd6', 'black')
  await panel.getByRole('button', { name: 'Hint: show which piece moves' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Not this one. Try again.')
  await expect(page.locator('cg-container svg.cg-shapes circle, cg-container svg.cg-shapes ellipse')).toHaveCount(1)
  await panel.getByRole('button', { name: 'Show the solution' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Not this one. The solution starts with e5: play it.')
  await move(page, 'e7', 'e5', 'black')
  await expect(panel.getByRole('status')).toHaveText('Correct.')
  await page.getByRole('button', { name: 'Next' }).click()

  // A missed card comes back once more before the session ends; that answer does not count again.
  await expect(page.getByTestId('train-left')).toHaveText('1 card left to repeat')
  await expect(panel.getByRole('status')).toHaveText('Black to move: play the first move of the solution.')
  await move(page, 'e7', 'e5', 'black')
  await page.getByRole('button', { name: 'Next' }).click()

  const done = page.getByTestId('train-done')
  await expect(done).toContainText('Done: 2 cards reviewed.')
  await expect(done).toContainText('1 known, 1 missed.')
  await expect(page.getByTestId('train-waiting')).toHaveCount(0)

  await expect.poll(() => db.rows('review_logs').map((log) => [log.card_id, log.rating])).toEqual([
    [first.id, GOOD],
    [second.id, AGAIN],
  ])
  expect(first.reps).toBe(1)
  // Both are away for at least a day: neither comes back within minutes.
  expect(new Date(first.due as string).getTime()).toBeGreaterThan(now + 24 * HOUR)
  expect(new Date(second.due as string).getTime()).toBeGreaterThanOrEqual(now + 24 * HOUR)
  expect(second.reps).toBe(1)
  expect(await page.evaluate(`localStorage.getItem('rochade.outbox.${USER.id}')`)).toBe('[]')

  // The third card is not due and was left alone.
  await page.goto('/train')
  await expect(page.getByTestId('train-done')).toBeVisible()
  expect(db.rows('review_logs')).toHaveLength(2)
})

test('the choice and the card count the same cards, and Today counts afresh after a session', async ({ page, db }, testInfo) => {
  const now = Date.now()
  db.seed('cards', [1, 2, 3, 4].map((hours) => card('repertoire', new Date(now - hours * HOUR))))

  await page.goto('/')
  await expect(page.getByTestId('due')).toContainText('4 cards are due.')
  await page.getByTestId('due').getByRole('link', { name: 'Train' }).click()

  const all = page.getByRole('radio', { name: /^All/ })
  const left = page.getByTestId('train-left')
  await expect(all).toHaveText('All (4)')
  await expect(left).toHaveText('4 cards left')

  // A missed card leaves both numbers and is named as one to repeat.
  await move(page, 'd2', 'd4')
  await expect(all).toHaveText('All (3)')
  await expect(left).toHaveText('3 cards left, 1 to repeat')
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(left).toHaveText('3 cards left, 1 to repeat')

  await move(page, 'e2', 'e4')
  await expect(all).toHaveText('All (2)')
  await expect(left).toHaveText('2 cards left, 1 to repeat')

  // Today does not show the number from before the session.
  if (testInfo.project.name !== 'desktop') await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('banner').getByRole('link', { name: 'Today' }).click()
  const due = page.getByTestId('due')
  await expect(due).not.toContainText('4 cards are due.')
  await expect(due).toContainText('2 cards are due.')
})

test('without a connection a review waits on the device and is sent when the connection is back', async ({ page, db }) => {
  const [only] = db.seed('cards', [card('repertoire', new Date(Date.now() - HOUR))])

  // A visit with a connection leaves a copy of the cards on the device.
  await page.goto('/')
  await expect(page.getByTestId('due')).toContainText('1 card is due.')

  await setOffline(page, db, true)
  await page.getByTestId('due').getByRole('link', { name: 'Train' }).click()
  await expect(page.getByTestId('train-offline')).toBeVisible()
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByTestId('train-done')).toContainText('Done: 1 card reviewed.')
  await expect(page.getByTestId('train-waiting')).toHaveText('1 review waits on this device to be sent.')
  expect(db.rows('review_logs')).toHaveLength(0)
  expect(only.reps).toBe(0)

  await setOffline(page, db, false)
  await expect(page.getByTestId('train-waiting')).toHaveCount(0)
  expect(db.rows('review_logs').map((log) => [log.card_id, log.rating])).toEqual([[only.id, GOOD]])
  expect(only.reps).toBe(1)
})

test('the board fits the narrow window', async ({ page, db }) => {
  db.seed('cards', [card('repertoire', new Date(Date.now() - HOUR))])
  await page.goto('/train')
  await expect(page.locator('cg-board')).toBeVisible()
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('an account without cards learns where cards come from', async ({ page }) => {
  await page.goto('/train')
  const empty = page.getByTestId('train-empty')
  await expect(empty).toContainText('You have no training cards yet.')
  await expect(empty.getByRole('listitem')).toHaveCount(3)
  await expect(empty.getByRole('link', { name: 'To the repertoires' })).toBeVisible()
  await expect(empty.getByRole('link', { name: 'To the games' })).toBeVisible()
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
  await empty.getByRole('link', { name: 'To the book' }).click()
  await expect(page).toHaveURL(/\/course$/)
})

test('with cards but none due, the page says when the next one is', async ({ page, db }) => {
  const [soon] = db.seed('cards', [card('repertoire', new Date(Date.now() + 3 * 24 * HOUR)), card('exercise', new Date(Date.now() + 5 * 24 * HOUR))])
  await page.goto('/train')
  const when = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(soon.due as string))
  // The browser runs in this machine's time zone, so both write the time the same way.
  await expect(page.getByTestId('train-ahead')).toHaveText(`Nothing is due right now. The next card is due on ${when}.`)
  await expect(page.getByTestId('train-empty')).toHaveCount(0)
})

test('with cards that are all far ahead, the page says so', async ({ page, db }) => {
  db.seed('cards', [card('repertoire', new Date(Date.now() + 40 * 24 * HOUR))])
  await page.goto('/train')
  await expect(page.getByTestId('train-ahead')).toHaveText('Nothing is due right now. No card is due in the next two weeks.')
})

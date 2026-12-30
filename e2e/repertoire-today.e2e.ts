import { card, expect, move, test } from './test.ts'
import type { FakeSupabase } from './fake-supabase.ts'

const HOUR = 3_600_000
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
const AFTER_NC6 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'

/** A chain of moves in a repertoire, each after the one before; returns their rows. */
function seedLine(db: FakeSupabase, repertoireId: unknown, parent: unknown, moves: [string, string][], sort = 0) {
  const rows: Record<string, unknown>[] = []
  for (const [san, uci] of moves) {
    const [row] = db.seed('repertoire_moves', [{ repertoire_id: repertoireId, parent_id: rows.at(-1)?.id ?? parent, san, uci, from_epd: '', to_epd: '', sort: rows.length === 0 ? sort : 0, created_at: `2026-12-01T10:00:${String(db.rows('repertoire_moves').length).padStart(2, '0')}.000Z` }])
    rows.push(row)
  }
  return rows
}

/**
 * White plays the Italian (learned up to 3. Bc4; 3… Bc5 4. c3 is not learned yet, 3… Nf6 has no reply) and has an
 * answer to the Sicilian nothing is learned of; Black plays the Sicilian, learned and not due.
 */
function seed(db: FakeSupabase) {
  const now = Date.now()
  const [white, black] = db.seed('repertoires', [{ color: 'white', name: 'With White' }, { color: 'black', name: 'With Black' }])
  const [e4, , nf3, , bc4] = seedLine(db, white.id, null, [['e4', 'e2e4'], ['e5', 'e7e5'], ['Nf3', 'g1f3'], ['Nc6', 'b8c6'], ['Bc4', 'f1c4']])
  const [, c3] = seedLine(db, white.id, bc4.id, [['Bc5', 'f8c5'], ['c3', 'c2c3']])
  seedLine(db, white.id, bc4.id, [['Nf6', 'g8f6']], 1)
  seedLine(db, white.id, e4.id, [['c5', 'c7c5'], ['Nf3', 'g1f3']], 1)
  const [, c5] = seedLine(db, black.id, null, [['e4', 'e2e4'], ['c5', 'c7c5']])
  db.seed('cards', [
    card('repertoire', new Date(now - 2 * HOUR), { ref_id: e4.id }),
    card('repertoire', new Date(now - HOUR), { ref_id: nf3.id, fen: AFTER_E5, answer: 'Nf3' }),
    card('repertoire', new Date(now + 48 * HOUR), { ref_id: bc4.id, fen: AFTER_NC6, answer: 'Bc4' }),
    card('repertoire', new Date(now + 72 * HOUR), { ref_id: c5.id }),
    card('game', new Date(now - HOUR)),
  ])
  return { white, black, c3, bc4 }
}

test('Today sorts the learned repertoires by colour and opening', async ({ page, db }) => {
  seed(db)
  await page.goto('/')
  const section = page.getByTestId('repertoire-today')
  await expect(section.getByRole('heading', { name: 'Repertoire' })).toBeVisible()

  // White: the Italian with its two lines. The Sicilian answer has only 1. e4 learned, which it shares.
  const white = section.getByTestId('today-white').getByTestId('today-opening')
  await expect(white).toHaveCount(2)
  await expect(white.nth(0).locator('summary')).toContainText('Italian Game')
  await expect(white.nth(0).locator('summary')).toContainText('With White')
  await expect(white.nth(0).locator('summary')).toContainText('3 of 4 learned · 2 due · 2 lines')
  await expect(white.nth(1).locator('summary')).toContainText('Sicilian Defense')
  await expect(white.nth(1).locator('summary')).toContainText('1 of 2 learned · 1 due · 1 line')
  const black = section.getByTestId('today-black').getByTestId('today-opening')
  await expect(black).toHaveCount(1)
  await expect(black.locator('summary')).toContainText('Sicilian Defense')
  await expect(black.locator('summary')).toContainText('1 of 1 learned · 1 line')
  await expect(black.locator('summary')).not.toContainText('due')

  // An opening unfolds into its lines.
  await white.nth(0).locator('summary').click()
  const lines = white.nth(0).getByTestId('today-line')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toContainText('Classical Variation')
  await expect(lines.nth(0)).toContainText('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3')
  await expect(lines.nth(0)).toContainText('3 of 4 learned · 2 due')
  await expect(lines.nth(0).getByRole('link', { name: 'Learn' })).toBeVisible()
  await expect(lines.nth(1)).toContainText('3 of 3 learned · 2 due')
  await expect(lines.nth(1).getByRole('link', { name: 'Learn' })).toHaveCount(0)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('an account that has learned no repertoire move sees no repertoire section', async ({ page, db }) => {
  const [white] = db.seed('repertoires', [{ color: 'white', name: 'With White' }])
  seedLine(db, white.id, null, [['e4', 'e2e4']])
  db.seed('cards', [card('game', new Date(Date.now() - HOUR))])
  await page.goto('/')
  await expect(page.getByTestId('due')).toContainText('1 card is due.')
  await expect(page.getByTestId('repertoire-today')).toHaveCount(0)
})

test('the due cards of one opening are trained on their own', async ({ page, db }) => {
  seed(db)
  await page.goto('/')
  const italian = page.getByTestId('today-white').getByTestId('today-opening').first()
  await italian.locator('summary').click()
  await italian.getByRole('button', { name: 'Review 2 due cards' }).click()

  // Only the two due cards of the Italian: not the card from a game, which is due as well.
  await expect(page.getByTestId('train-part')).toContainText('Only: Italian Game.')
  await expect(page.getByTestId('train-left')).toHaveText('2 cards left')
  await move(page, 'e2', 'e4')
  await page.getByRole('button', { name: 'Next' }).click()
  await move(page, 'g1', 'f3')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByTestId('train-done')).toContainText('Done: 2 cards reviewed.')
  await expect.poll(() => db.rows('review_logs')).toHaveLength(2)

  // "All cards" leaves the part: the card from a game is asked now.
  await page.getByTestId('train-part').getByRole('link', { name: 'All cards' }).click()
  await expect(page.getByTestId('train-left')).toHaveText('1 card left')
  await expect(page.getByTestId('train-part')).toHaveCount(0)
})

test('a learned line is walked through as practice, and its new move is learned from Today', async ({ page, db }) => {
  const { white, c3 } = seed(db)
  await page.goto('/')
  const italian = page.getByTestId('today-white').getByTestId('today-opening').first()
  await italian.locator('summary').click()
  await italian.getByTestId('today-line').nth(1).getByRole('link', { name: 'Walk through' }).click()

  await expect(page).toHaveURL(new RegExp(`/repertoire/${white.id}/practice`))
  const panel = page.getByTestId('practice')
  await expect(panel).toContainText("Practice only: no card's schedule changes here.")
  await expect(panel.getByRole('status')).toHaveText('Play your repertoire move.')
  // A learned move is not shown until a try has failed.
  await expect(page.locator('cg-container svg.cg-shapes g line')).toHaveCount(0)
  await move(page, 'd2', 'd4')
  await expect(panel.getByRole('alert')).toBeVisible()
  await expect(page.locator('cg-container svg.cg-shapes g line')).toHaveCount(1)
  await move(page, 'e2', 'e4')
  // The opponent's reply is played for you.
  await expect(panel).toContainText('1. e4 e5')
  await expect(panel.getByRole('status')).toHaveText('Play your repertoire move.')
  await move(page, 'g1', 'f3')
  await expect(panel).toContainText('1. e4 e5 2. Nf3 Nc6')
  await expect(panel.getByRole('status')).toHaveText('Play your repertoire move.')
  await move(page, 'f1', 'c4')
  await expect(panel.getByRole('status')).toHaveText('Line walked through.')
  await expect(panel).toContainText('2 of 3 moves known at the first try.')
  // Nothing was rated and no card was made.
  expect(db.rows('review_logs')).toHaveLength(0)
  expect(db.rows('cards')).toHaveLength(5)

  // Back on Today, "Learn" on the other line opens that line; its one new move becomes a card.
  await panel.getByRole('link', { name: 'Back to Today' }).click()
  const again = page.getByTestId('today-white').getByTestId('today-opening').first()
  await again.locator('summary').click()
  await again.getByTestId('today-line').nth(0).getByRole('link', { name: 'Learn' }).click()
  const learn = page.getByTestId('learn')
  await expect(learn).toContainText('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3')
  await learn.getByRole('button', { name: 'Start' }).click()
  await expect(learn.getByRole('status')).toHaveText('Play c3')
  await move(page, 'c2', 'c3')
  await expect(learn).toContainText('1 card added to your training.')
  expect(db.rows('cards').some((item) => item.ref_id === c3.id)).toBe(true)
})

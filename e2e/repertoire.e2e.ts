import { expect, move, test } from './test.ts'

/**
 * Watches the board for a moment after a pawn has left its rank and says whether a pawn came
 * back to it. That is what a move looks like that is shown, taken back and shown again.
 */
const PAWN_CAME_BACK = `new Promise((done) => {
  const board = document.querySelector('cg-board')
  const square = board.getBoundingClientRect().height / 8
  const atHome = () => [...board.querySelectorAll('piece.white.pawn:not(.ghost)')].filter((piece) => Math.round(new DOMMatrix(getComputedStyle(piece).transform).m42 / square) === 6).length
  const end = performance.now() + 1200
  let left = false
  const look = () => {
    const home = atHome()
    if (home === 7) left = true
    if (left && home === 8) return done(true)
    if (performance.now() > end) return done(false)
    requestAnimationFrame(look)
  }
  look()
})`

test('a move in a repertoire stays where it was put while it is being saved', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'White lines' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toHaveText('White lines')
  const current = page.getByTestId('moves').locator('[aria-current="step"]')

  // A slow server: the answer to each move takes longer than playing the next one.
  db.delay = 1500
  const watch = page.evaluate(PAWN_CAME_BACK)
  await move(page, 'e2', 'e4')
  await expect(current).toHaveText('e4', { timeout: 1000 })
  expect(db.rows('repertoire_moves')).toHaveLength(0)
  expect(await watch).toBe(false)

  // The reply and the next move of one's own can be played without waiting.
  await move(page, 'e7', 'e5')
  await expect(current).toHaveText('e5', { timeout: 1000 })
  await move(page, 'g1', 'f3')
  await expect(current).toHaveText('Nf3', { timeout: 1000 })

  // They arrive in the order they were played, each on the move before it.
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san), { timeout: 10_000 }).toEqual(['e4', 'e5', 'Nf3'])
  const [e4, e5, nf3] = db.rows('repertoire_moves')
  expect([e4.parent_id, e5.parent_id, nf3.parent_id]).toEqual([null, e4.id, e5.id])
  await expect(current).toHaveText('Nf3')

  db.delay = 0
  await page.reload()
  await expect(page.getByTestId('moves').getByRole('button')).toHaveText(['e4', 'e5', 'Nf3'])
})

test('a move that cannot be saved leaves the board again and says so', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'White lines' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toBeVisible()

  db.failWrites = true
  await move(page, 'e2', 'e4')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('moves').getByRole('button', { name: 'e4' })).toHaveCount(0)
  expect(db.rows('repertoire_moves')).toHaveLength(0)

  // The board is usable again.
  db.failWrites = false
  await move(page, 'd2', 'd4')
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san)).toEqual(['d4'])
})

test('lines come into a repertoire from a file and go out through the clipboard', async ({ page, db, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'Italian' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toHaveText('Italian')
  await expect(page.getByRole('button', { name: 'Copy PGN' })).toBeDisabled()

  // Two files whose lines share their first moves become one tree.
  const file = (name: string, pgn: string) => ({ name, mimeType: 'application/x-chess-pgn', buffer: Buffer.from(pgn) })
  await page.getByTestId('repertoire-pgn-files').setInputFiles([file('a.pgn', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *'), file('b.pgn', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 *')])
  await expect(page.getByTestId('pgn-outcome')).toHaveText('8 moves added.')
  expect(db.rows('repertoire_moves')).toHaveLength(8)

  await page.getByRole('button', { name: 'Copy PGN' }).click()
  await expect(page.getByTestId('pgn-copied')).toContainText('The PGN is on the clipboard.')
  const copied = (await page.evaluate('navigator.clipboard.readText()')) as string
  expect(copied).toContain('[Event "Italian"]')
  expect(copied).toContain('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 ( 3... Nf6 4. d3 ) *')

  // What was copied can be pasted into another repertoire, or again here, where it adds nothing.
  await page.getByRole('textbox', { name: 'PGN to import' }).fill(copied)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByTestId('pgn-outcome')).toHaveText('Nothing new: all these moves are already in the repertoire.')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

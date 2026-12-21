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

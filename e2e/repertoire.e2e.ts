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

test('a repertoire is merged into another of the same colour', async ({ page, db }) => {
  const [first, second] = db.seed('repertoires', [
    { color: 'white', name: 'Italian A', created_at: '2026-01-01T00:00:00Z' },
    { color: 'white', name: 'Italian B', created_at: '2026-01-02T00:00:00Z' },
    { color: 'black', name: 'Sicilian', created_at: '2026-01-03T00:00:00Z' },
  ])
  const UCI: Record<string, string> = { e4: 'e2e4', e5: 'e7e5', Nf3: 'g1f3', Bc4: 'f1c4' }
  const line = (repertoire: Record<string, unknown>, sans: string[], at: number) => {
    let parent: unknown = null
    return sans.map((san, index) => {
      const [row] = db.seed('repertoire_moves', [{ repertoire_id: repertoire.id, parent_id: parent, san, uci: UCI[san], from_epd: '', to_epd: '', created_at: `2026-02-0${at}T00:00:0${index}Z` }])
      parent = row.id
      return row
    })
  }
  line(first, ['e4', 'e5', 'Nf3'], 1)
  line(second, ['e4', 'e5', 'Bc4'], 2)

  // What the database function does, in short: moves the target lacks move over, the source goes.
  db.rpc('merge_repertoire', ({ source, target }) => {
    let moved = 0
    const place = (parent: unknown, into: unknown) => {
      for (const row of db.rows('repertoire_moves').filter((item) => item.repertoire_id === source && item.parent_id === parent)) {
        const twin = db.rows('repertoire_moves').find((item) => item.repertoire_id === target && item.parent_id === into && item.san === row.san)
        if (!twin) moved += 1
        place(row.id, twin ? twin.id : row.id)
        if (!twin) Object.assign(row, { repertoire_id: target, parent_id: into, sort: 1 })
      }
    }
    place(null, null)
    db.replace('repertoire_moves', db.rows('repertoire_moves').filter((row) => row.repertoire_id !== source))
    db.replace('repertoires', db.rows('repertoires').filter((row) => row.id !== source))
    return moved
  })

  await page.goto('/repertoire')
  const white = page.getByTestId('repertoires-white')
  // A repertoire with no other of its colour has nothing to merge into.
  await expect(page.getByTestId('repertoires-black').getByRole('button', { name: 'Merge…' })).toHaveCount(0)

  await white.getByRole('listitem').filter({ hasText: 'Italian A' }).getByRole('button', { name: 'Merge…' }).click()
  await expect(white.getByRole('combobox')).toHaveValue(second.id as string)
  await expect(white.getByRole('combobox').getByRole('option')).toHaveText(['Italian B'])
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The question names both repertoires and how many moves are involved. Cancel changes nothing.
  const dialog = page.getByRole('alertdialog')
  await white.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(dialog.getByRole('heading')).toHaveText('Merge "Italian A" into "Italian B"?')
  await expect(dialog).toContainText('"Italian A" has 3 moves.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(db.rows('repertoires')).toHaveLength(3)

  await white.getByRole('button', { name: 'Merge', exact: true }).click()
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(page.getByTestId('toasts').getByRole('status')).toHaveText('Merged into "Italian B": 1 of 3 moves were new, the others were already there.')
  await expect(white.getByRole('listitem')).toHaveCount(1)
  await expect(white.getByRole('listitem')).toContainText('Italian B')

  // The merged repertoire shows both lines.
  await white.getByRole('link', { name: 'Italian B' }).click()
  const moves = page.getByTestId('moves')
  await expect(moves.getByRole('button', { name: 'Bc4' })).toBeVisible()
  await expect(moves.getByTestId('variation')).toContainText('Nf3')
})

test('a merge the database refuses says so and leaves both repertoires', async ({ page, db }) => {
  db.seed('repertoires', [
    { color: 'white', name: 'Italian A', created_at: '2026-01-01T00:00:00Z' },
    { color: 'white', name: 'Italian B', created_at: '2026-01-02T00:00:00Z' },
  ])
  await page.goto('/repertoire')
  // The test has not said what the function does: the stand-in answers with an error, as a database without the migration would.
  await page.getByRole('listitem').filter({ hasText: 'Italian A' }).getByRole('button', { name: 'Merge…' }).click()
  await page.getByRole('button', { name: 'Merge', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('The repertoires could not be merged. Nothing was changed.')
  expect(db.rows('repertoires')).toHaveLength(2)
  db.unhandled.length = 0
})

test('deleting a move or a whole repertoire asks first and says what was done', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'Italian' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toBeVisible()
  await move(page, 'e2', 'e4')
  await move(page, 'e7', 'e5')
  await move(page, 'g1', 'f3')
  await expect.poll(() => db.rows('repertoire_moves')).toHaveLength(3)

  const dialog = page.getByRole('alertdialog')
  const toasts = page.getByTestId('toasts')
  await page.getByTestId('moves').getByRole('button', { name: 'e5' }).click()
  await page.getByRole('button', { name: 'Delete this move' }).click()
  await expect(dialog.getByRole('heading')).toContainText('e5')
  await expect(dialog).toContainText('The move that follows it would be deleted too')
  await dialog.getByRole('button', { name: 'Delete all 2 moves' }).click()
  await expect(toasts.getByRole('status')).toHaveText('2 moves were deleted.')
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san)).toEqual(['e4'])

  // A toast can be closed before it leaves by itself.
  await toasts.getByRole('button', { name: 'Close' }).click()
  await expect(toasts.getByRole('status')).toHaveCount(0)

  await page.goto('/repertoire')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog.getByRole('heading')).toHaveText('Delete the repertoire "Italian"?')
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(toasts.getByRole('status')).toHaveText('The repertoire "Italian" was deleted.')
  expect(db.rows('repertoires')).toHaveLength(0)
  expect(db.rows('repertoire_moves')).toHaveLength(0)
})

test('the repertoire page explains how variations work', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'Italian' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  const hint = page.getByTestId('variations-hint')
  await expect(hint.getByText('One repertoire, many variations')).toBeVisible()
  await expect(hint.getByText('each of your moves is a card of its own')).toBeHidden()
  await hint.getByText('One repertoire, many variations').click()
  await expect(hint.getByText('go back to any move and play a different one')).toBeVisible()
  await expect(hint.getByText('whole repertoires can be merged')).toBeVisible()
  await expect(hint.getByText('each of your moves is a card of its own')).toBeVisible()
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('a line is trimmed back move by move from the delete question', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'Italian' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toBeVisible()
  await move(page, 'e2', 'e4')
  await move(page, 'e7', 'e5')
  await move(page, 'g1', 'f3')
  await expect.poll(() => db.rows('repertoire_moves')).toHaveLength(3)

  const dialog = page.getByRole('alertdialog')
  const toasts = page.getByTestId('toasts')
  const moves = page.getByTestId('moves')
  // Asked on the first move, the question offers the whole line or only its end.
  await moves.getByRole('button', { name: 'e4' }).click()
  await page.getByRole('button', { name: 'Delete this move' }).click()
  await expect(dialog.getByRole('button', { name: 'Delete all 3 moves' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Only the last: 2. Nf3' }).click()
  await expect(toasts.getByRole('status')).toHaveText('1 move was deleted.')
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san)).toEqual(['e4', 'e5'])

  // The board stays on the move the question was asked on, so the next trim is one click away.
  await page.getByRole('button', { name: 'Delete this move' }).click()
  await dialog.getByRole('button', { name: 'Only the last: 1… e5' }).click()
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san)).toEqual(['e4'])

  // Cancel leaves everything; a move without followers is asked about as before.
  await page.getByRole('button', { name: 'Delete this move' }).click()
  await expect(dialog).toContainText('Its training card is deleted with it.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(db.rows('repertoire_moves')).toHaveLength(1)
})

test('moves are tried out without being saved, and a line is applied to the repertoire', async ({ page, db }) => {
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'Italian' }])
  await page.goto(`/repertoire/${repertoire.id}`)
  await expect(page.getByTestId('repertoire-name')).toBeVisible()
  await move(page, 'e2', 'e4')
  await expect.poll(() => db.rows('repertoire_moves')).toHaveLength(1)

  await page.getByRole('button', { name: 'Try out' }).click()
  const tryOut = page.getByTestId('try-out')
  await expect(tryOut.getByRole('status')).toContainText('Moves you play here are not saved.')
  await expect(tryOut.getByRole('status')).toContainText('From: 1. e4')
  const apply = tryOut.getByRole('button', { name: 'Apply this line' })
  await expect(apply).toBeDisabled()

  // Two answers are tried; the second with a move after it.
  await move(page, 'c7', 'c5')
  await tryOut.getByRole('button', { name: 'Previous move' }).click()
  await move(page, 'e7', 'e5')
  await move(page, 'g1', 'f3')
  await expect(tryOut.getByTestId('moves')).toContainText('Nf3')
  expect(db.rows('repertoire_moves')).toHaveLength(1)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // Applying takes the line shown, not the other move tried.
  await expect(tryOut).toContainText('Applying adds this line to the repertoire: 1… e5 2. Nf3')
  await apply.click()
  const toasts = page.getByTestId('toasts')
  await expect(toasts.getByRole('status')).toHaveText('2 moves were added to the repertoire.')
  await expect.poll(() => db.rows('repertoire_moves').map((row) => row.san)).toEqual(['e4', 'e5', 'Nf3'])
  const [first, second, third] = db.rows('repertoire_moves')
  expect([second.parent_id, third.parent_id]).toEqual([first.id, second.id])
  // No training card comes from applying; a move becomes a card when it is learned.
  expect(db.rows('cards')).toHaveLength(0)
  await toasts.getByRole('button', { name: 'Close' }).click()

  // Applied a second time, the line adds nothing.
  await apply.click()
  await expect(toasts.getByRole('status')).toHaveText('The repertoire already has this line.')
  expect(db.rows('repertoire_moves')).toHaveLength(3)

  // Ending is asked about while a tried move is not applied, and discards it.
  await move(page, 'b8', 'c6')
  await tryOut.getByRole('button', { name: 'End trying out' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('heading')).toHaveText('End trying out?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(tryOut).toBeVisible()
  await tryOut.getByRole('button', { name: 'End trying out' }).click()
  await dialog.getByRole('button', { name: 'Discard them' }).click()
  await expect(tryOut).toBeHidden()
  await expect(page.getByTestId('moves')).toContainText('Nf3')
  await expect(page.getByTestId('moves')).not.toContainText('Nc6')
  expect(db.rows('repertoire_moves')).toHaveLength(3)
})

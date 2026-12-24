import { card, expect, move, test } from './test.ts'

// Two made-up games; the names belong to nobody.
const PGN = `[Event "Club evening"]
[Date "2026.03.14"]
[White "Anna Example"]
[Black "Ben Sample"]
[Result "1-0"]
[ECO "C50"]
[Opening "Italian Game"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 1-0

[Event "Club evening"]
[Date "2026.03.21"]
[White "Cara Sample"]
[Black "Anna Example"]
[Result "1/2-1/2"]

1. d4 d5 2. c4 e6 1/2-1/2
`

test('a pasted PGN lands in the library and opens in the viewer', async ({ page, db }, testInfo) => {
  await page.goto('/games?tab=library')
  await expect(page.getByText('No games yet. Import a PGN to start your library.')).toBeVisible()

  await page.getByRole('textbox', { name: 'PGN' }).fill(PGN)
  await page.getByRole('button', { name: 'Import', exact: true }).click()

  await expect(page.getByTestId('import-outcome')).toHaveText('2 games imported.')
  await expect(page.getByText('2 games', { exact: true })).toBeVisible()
  expect(db.rows('games').map((game) => [game.white, game.black, game.result, game.source])).toEqual([
    ['Anna Example', 'Ben Sample', '1-0', 'paste'],
    ['Cara Sample', 'Anna Example', '1/2-1/2', 'paste'],
  ])

  // The newest game comes first.
  const rows = page.getByTestId('game-rows').getByRole('row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Cara Sample – Anna Example')
  await expect(rows.nth(1)).toContainText('Anna Example – Ben Sample')
  await expect(rows.nth(1)).toContainText('Mar 14, 2026')
  // The narrow window has no room for the opening.
  if (testInfo.project.name === 'desktop') await expect(rows.nth(1)).toContainText('C50 · Italian Game')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The same text again adds nothing.
  await page.getByRole('textbox', { name: 'PGN' }).fill(PGN)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByTestId('import-outcome')).toHaveText('2 games skipped: already in the library.')
  expect(db.rows('games')).toHaveLength(2)

  await rows.nth(1).click()
  await expect(page).toHaveURL(/\/analysis\?game=/)
  await expect(page.getByTestId('players')).toHaveText('Anna Example – Ben Sample')

  const moves = page.getByTestId('moves')
  const current = moves.locator('[aria-current="step"]')
  await expect(moves.getByRole('button')).toHaveCount(8)
  // The game opens at its start.
  await expect(page.getByRole('button', { name: 'First move' })).toBeDisabled()
  await expect(current).toHaveCount(0)
  await page.getByRole('button', { name: 'Next move' }).click()
  await expect(current).toHaveText('e4')
  await page.getByRole('button', { name: 'Next move' }).click()
  await expect(current).toHaveText('e5')
  await page.getByRole('button', { name: 'Last move' }).click()
  await expect(current).toHaveText('Nf6')
  await expect(page.getByRole('button', { name: 'Next move' })).toBeDisabled()
  await moves.getByRole('button', { name: 'Bc4' }).click()
  await expect(current).toHaveText('Bc4')
  await page.getByRole('button', { name: 'First move' }).click()
  await expect(current).toHaveCount(0)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('a game with an illegal move is named and left out', async ({ page, db }) => {
  await page.goto('/games?tab=library')
  await page.getByRole('textbox', { name: 'PGN' }).fill('[White "Anna Example"]\n[Black "Ben Sample"]\n\n1. e4 e5 2. Ke3 *')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByTestId('import-outcome')).toHaveText('Game 1 (Anna Example – Ben Sample): move 2 (Ke3) is not legal.')
  expect(db.rows('games')).toHaveLength(0)
})

test('a game is deleted from the library together with its review and its cards', async ({ page, db }) => {
  const [game, other] = db.seed('games', [
    { pgn: '[White "Anna Example"]\n[Black "Ben Sample"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 1-0', white: 'Anna Example', black: 'Ben Sample', result: '1-0', played_at: '2026-03-14', eco: null, headers: {}, my_color: null },
    { pgn: '[White "Cara Sample"]\n[Black "Anna Example"]\n\n1. d4 d5 *', white: 'Cara Sample', black: 'Anna Example', result: '*', played_at: '2026-03-21', eco: null, headers: {}, my_color: null },
  ])
  db.seed('game_analyses', [{ game_id: game.id, engine: 'test', depth: 1, evals: [], summary: null }])
  const [mistake] = db.seed('cards', [
    card('game', new Date(), { game_id: game.id }),
    card('game', new Date(), { game_id: other.id }),
    card('repertoire', new Date()),
  ])
  db.seed('review_logs', [{ card_id: mistake.id, rating: 3, reviewed_at: new Date().toISOString(), elapsed_days: 0 }])

  await page.goto(`/analysis?game=${game.id}`)
  await expect(page.getByTestId('players')).toHaveText('Anna Example – Ben Sample')
  const remove = page.getByRole('button', { name: 'Delete game' })
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The app asks in its own dialog and says what goes with the game. Cancel keeps it.
  const dialog = page.getByRole('alertdialog')
  await remove.click()
  await expect(dialog.getByRole('heading')).toHaveText('Delete this game?')
  await expect(dialog).toContainText('Anna Example – Ben Sample is removed from your library, together with its review and the 1 training card made from it.')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(db.rows('games')).toHaveLength(2)

  // So does Escape.
  await remove.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(db.rows('games')).toHaveLength(2)

  await remove.click()
  await dialog.getByRole('button', { name: 'Delete game' }).click()
  await expect(page).toHaveURL(/\/games\?tab=library$/)
  await expect(page.getByTestId('toasts').getByRole('status')).toHaveText('The game Anna Example – Ben Sample was deleted.')
  await expect(page.getByText('1 game', { exact: true })).toBeVisible()
  await expect(page.getByTestId('game-rows').getByRole('row')).toHaveText(/Cara Sample – Anna Example/)
  expect(db.rows('games').map((row) => row.id)).toEqual([other.id])
  expect(db.rows('game_analyses')).toHaveLength(0)
  expect(db.rows('cards')).toHaveLength(2)
  expect(db.rows('review_logs')).toHaveLength(0)
})

test('a position that is not from the library has no delete button', async ({ page }) => {
  await page.goto('/analysis')
  await expect(page.getByRole('button', { name: 'Flip board' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete game' })).toHaveCount(0)
})

test('your side is worked out from your names once, and "Neither" chosen by hand stays', async ({ page, db }) => {
  // The names as typed on the Settings page.
  await page.addInitScript(`localStorage.setItem('rochade.names', 'Anna Example')`)
  const [game] = db.seed('games', [
    { pgn: '[White "Anna Example"]\n[Black "Ben Sample"]\n\n1. e4 e5 *', white: 'Anna Example', black: 'Ben Sample', result: '*', played_at: null, eco: null, headers: {}, my_color: null },
  ])
  const side = (name: string) => page.getByRole('radiogroup', { name: 'You played:' }).getByRole('radio', { name })

  await page.goto(`/analysis?game=${game.id}`)
  await expect(side('White')).toBeChecked()
  expect(game.my_color).toBe('white')

  await side('Neither').click()
  await expect(side('Neither')).toBeChecked()
  await expect.poll(() => game.my_color).toBe('neither')

  await page.reload()
  await expect(side('Neither')).toBeChecked()
  await expect(side('White')).not.toBeChecked()
  expect(game.my_color).toBe('neither')
})

test('variations added in the viewer are kept with the game, can be reordered and removed', async ({ page, db }) => {
  const [game] = db.seed('games', [
    { pgn: '[White "Anna Example"]\n[Black "Ben Sample"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0', white: 'Anna Example', black: 'Ben Sample', result: '1-0', played_at: null, eco: null, headers: {}, my_color: null },
  ])
  const moves = page.getByTestId('moves')
  const current = moves.locator('[aria-current="step"]')
  const variations = moves.getByTestId('variation')
  const tools = page.getByTestId('variation-tools')
  /** The moves of the stored copy, without its headers. */
  const stored = () => (db.rows('game_variations')[0]?.pgn as string | undefined)?.split('\n').at(-2)

  await page.goto(`/analysis?game=${game.id}`)
  await moves.getByRole('button', { name: 'e4' }).click()
  // The game as played cannot be cut short.
  await expect(tools).toHaveCount(0)

  // Another answer to 1. e4, two moves long, and a second one.
  await move(page, 'c7', 'c5')
  await expect(current).toHaveText('c5')
  await move(page, 'g1', 'f3')
  await moves.getByRole('button', { name: 'e4' }).click()
  await move(page, 'e7', 'e6')
  await expect(variations).toHaveCount(2)
  await expect(variations.nth(0)).toContainText('c5')
  await expect.poll(stored).toBe('1. e4 e5 ( 1... c5 2. Nf3 ) ( 1... e6 ) 2. Nf3 Nc6 1-0')

  // The second variation moves ahead of the first, but not ahead of the game.
  await tools.getByRole('button', { name: 'Move variation up' }).click()
  await expect(variations.nth(0)).toContainText('e6')
  await expect(tools.getByRole('button', { name: 'Move variation up' })).toBeDisabled()
  await expect.poll(stored).toBe('1. e4 e5 ( 1... e6 ) ( 1... c5 2. Nf3 ) 2. Nf3 Nc6 1-0')

  await tools.getByRole('button', { name: 'Delete from here' }).click()
  await expect(variations).toHaveCount(1)
  await expect(current).toHaveText('e4')
  await expect.poll(stored).toBe('1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 Nc6 1-0')
  // The game itself is as it was imported.
  expect(game.pgn).toContain('1. e4 e5 2. Nf3 Nc6 1-0')

  // The game opens with its variation the next time.
  await page.reload()
  await expect(page.getByTestId('players')).toHaveText('Anna Example – Ben Sample')
  await expect(variations).toHaveCount(1)
  await expect(variations).toContainText('c5')
  await expect(variations).toContainText('Nf3')

  // Saying which side was yours leaves the board where it is.
  await variations.getByRole('button', { name: 'c5' }).click()
  await page.getByRole('radio', { name: 'White' }).click()
  await expect(page.getByRole('radio', { name: 'White' })).toBeChecked()
  await expect(current).toHaveText('c5')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

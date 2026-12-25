import { expect, test } from './test.ts'

const CHESSCOM = 'https://api.chess.com/pub/player/anna_example'

/** A game as Chess.com returns it; the names are made up. */
function chesscomGame(id: number, pgn: string, anna: 'white' | 'black', result: 'white' | 'black' | 'draw', fields: Record<string, unknown> = {}) {
  const side = (color: 'white' | 'black') => ({ username: color === anna ? 'Anna_Example' : 'ben_sample', result: result === 'draw' ? 'agreed' : result === color ? 'win' : 'resigned' })
  return { url: `https://www.chess.com/game/live/${id}`, pgn: `[Event "Live Chess"]\n[ECO "C60"]\n\n${pgn}`, time_control: '600', time_class: 'rapid', rules: 'chess', end_time: 1_780_000_000 + id, white: side('white'), black: side('black'), ...fields }
}

/** A game as the Lichess export returns it. */
function lichessGame(id: string, moves: string, anna: 'white' | 'black', winner: 'white' | 'black', fields: Record<string, unknown> = {}) {
  const user = (color: 'white' | 'black') => ({ user: color === anna ? { name: 'Anna_Example', id: 'anna_example' } : { name: 'ben_sample', id: 'ben_sample' } })
  return { id, variant: 'standard', speed: 'rapid', lastMoveAt: 1_780_000_000_000, status: 'resign', winner, players: { white: user('white'), black: user('black') }, moves, clock: { initial: 600, increment: 0 }, ...fields }
}

test('the opening report is built from the whole history of both sites and shows the positions most reached', async ({ page, db, context }) => {
  Object.assign(db.rows('profiles')[0], { chesscom_username: 'anna_example', lichess_username: 'anna_example' })
  const months: Record<string, unknown[]> = {
    '2026/12': [
      chesscomGame(1, '1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:55]} 2. Nf3 Nc6 3. Bb5 a6 1-0', 'white', 'white'),
      chesscomGame(2, '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 0-1', 'white', 'black'),
    ],
    '2026/11': [
      chesscomGame(3, '1. e4 c5 2. Nf3 d6 1/2-1/2', 'black', 'draw'),
      // Not counted: bullet never, blitz only where the fetch takes it, and no chess variant.
      chesscomGame(4, '1. d4 d5 1-0', 'white', 'white', { time_class: 'bullet' }),
      chesscomGame(5, '1. d4 d5 1-0', 'white', 'white', { time_class: 'blitz' }),
      chesscomGame(6, '1. d4 d5 1-0', 'white', 'white', { rules: 'chess960' }),
    ],
  }
  const asked: string[] = []
  await context.route('https://api.chess.com/**', (route) => {
    const month = route.request().url().split('/games/')[1]
    asked.push(`chesscom ${month}`)
    const body = month === 'archives' ? { archives: Object.keys(months).map((name) => `${CHESSCOM}/games/${name}`) } : { games: months[month] ?? [] }
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  })
  const lichess = [lichessGame('game0001', 'e4 e5 Nf3 Nf6', 'white', 'white'), lichessGame('game0002', 'e4 c5 Nc3 Nc6', 'black', 'white'), lichessGame('game0003', 'd4 d5', 'white', 'white', { speed: 'bullet' })]
  await context.route('https://lichess.org/api/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(`lichess ${url.search}`)
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/x-ndjson' }, body: lichess.map((game) => JSON.stringify(game)).join('\n') })
  })

  await page.goto('/games?tab=openings')
  await expect(page.getByText('The opening report is not built yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Build opening report' }).click()
  await expect(page.getByTestId('report-built')).toContainText('from 5 games (3 from Chess.com, 2 from Lichess).')
  await expect(page.getByText('Opening report built from 5 games.')).toBeVisible()
  // Every month once, one after the other, then the whole of Lichess in one request.
  expect(asked).toEqual(['chesscom archives', 'chesscom 2026/12', 'chesscom 2026/11', 'lichess ?perfType=rapid,classical,correspondence&moves=true&opening=false&evals=false&clocks=false'])

  // As White: the positions most reached first, each with the own moves and the score made with them.
  const rows = page.getByTestId('report-positions').getByRole('listitem').filter({ has: page.getByRole('list') })
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('3×')
  await expect(rows.nth(0)).toContainText('Starting position')
  await expect(rows.nth(0).getByRole('listitem')).toHaveText(['e4 3× · 67 %'])
  await expect(rows.nth(1)).toContainText('1. e4 e5')
  await expect(rows.nth(1).getByRole('listitem')).toHaveText(['Nf3 3× · 67 %'])
  await expect(rows.nth(2)).toContainText('1. e4 e5 2. Nf3 Nc6')
  await expect(rows.nth(2).getByRole('listitem')).toHaveText(['Bb5 1× · 100 %', 'Bc4 1× · 0 %'])
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // As Black: one position was reached twice, a draw and a loss.
  await page.getByRole('radio', { name: 'As Black' }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('1. e4')
  await expect(rows.nth(0).getByRole('listitem')).toHaveText(['c5 2× · 25 %'])

  // Stored is one summary and no game.
  expect(db.rows('opening_reports')).toHaveLength(1)
  const stored = db.rows('opening_reports')[0]
  expect(stored).toMatchObject({ least: 2, chesscom_games: 3, lichess_games: 2 })
  expect(stored.white).toEqual([[0, '', [['e4', 2, 0, 1]]], [0, 'e4 e5', [['Nf3', 2, 0, 1]]], [2, 'Nf3 Nc6', [['Bb5', 1, 0, 0], ['Bc4', 0, 0, 1]]]])
  expect(stored.black).toEqual([[0, 'e4', [['c5', 0, 1, 1]]]])
  expect(db.rows('online_games')).toEqual([])

  // Built again, it replaces the report; a reload shows the stored one without asking the sites.
  lichess.push(lichessGame('game0004', 'e4 c5 Nf3 d6', 'black', 'black'))
  await page.getByRole('button', { name: 'Build again' }).click()
  await expect(page.getByTestId('report-built')).toContainText('from 6 games (3 from Chess.com, 3 from Lichess).')
  expect(db.rows('opening_reports')).toHaveLength(1)
  const requests = asked.length
  await page.reload()
  await page.getByRole('radio', { name: 'As Black' }).click()
  await expect(rows.nth(0).getByRole('listitem')).toHaveText(['c5 3× · 50 %'])
  await expect(rows.nth(1)).toContainText('1. e4 c5 2. Nf3')
  expect(asked).toHaveLength(requests)
})

test('a site that cannot be read leaves the earlier report as it is', async ({ page, db, context }) => {
  Object.assign(db.rows('profiles')[0], { lichess_username: 'anna_example' })
  db.seed('opening_reports', [{ white: [[0, '', [['d4', 4, 1, 1]]]], black: [], least: 2, chesscom_games: 0, lichess_games: 6, built_at: '2026-12-01T10:00:00.000Z' }])
  await context.route('https://lichess.org/api/**', (route) => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }))

  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-built')).toContainText('from 6 games (6 from Lichess).')
  await page.getByRole('button', { name: 'Build again' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Lichess' })).toHaveText('The games could not be fetched from Lichess. Try again later.')
  await expect(page.getByTestId('report-positions')).toContainText('d4 6× · 75 %')
  expect(db.rows('opening_reports')[0].lichess_games).toBe(6)
})

test('without a name on either site the report points to the settings', async ({ page }) => {
  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-no-names')).toContainText('Enter your Chess.com or Lichess username in the settings first.')
  await expect(page.getByRole('button', { name: 'Build opening report' })).toHaveCount(0)
})

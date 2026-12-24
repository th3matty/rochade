import type { BrowserContext } from '@playwright/test'
import { expect, test } from './test.ts'

const API = 'https://api.chess.com/pub/player/anna_example'

/** A game as the Chess.com API returns it; the names are made up. `day` is the day of December 2026 it ended on. */
function game(id: number, day: number, fields: Record<string, unknown> = {}) {
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: '[Event "Live Chess"]\n[ECO "C50"]\n\n1. e4 e5 1-0',
    time_control: '600',
    time_class: 'rapid',
    rules: 'chess',
    end_time: Date.UTC(2026, 11, day, 12) / 1000,
    white: { username: 'Anna_Example', result: 'win' },
    black: { username: 'ben_sample', result: 'resigned' },
    eco: 'https://www.chess.com/openings/Italian-Game-Giuoco-Pianissimo-4...Nf6-5.d3',
    ...fields,
  }
}

const DECEMBER = [
  game(1, 2),
  game(2, 5, { time_class: 'blitz', time_control: '180+2' }),
  game(3, 9, { time_class: 'bullet', time_control: '60' }),
  game(4, 12, { white: { username: 'ben_sample', result: 'win' }, black: { username: 'anna_example', result: 'checkmated' }, time_class: 'daily', time_control: '1/86400', eco: 'https://www.chess.com/openings/Sicilian-Defense' }),
]
const NOVEMBER = [game(5, 1, { end_time: Date.UTC(2026, 10, 20, 12) / 1000, white: { username: 'anna_example', result: 'agreed' }, black: { username: 'ben_sample', result: 'agreed' } })]

/** Stands in for the Chess.com API: answers from `pages`, anything else as an unknown player. Returns the addresses asked for. */
async function chesscom(context: BrowserContext, pages: Record<string, unknown>): Promise<string[]> {
  const asked: string[] = []
  await context.route('https://api.chess.com/**', (route) => {
    const url = route.request().url()
    asked.push(url)
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' }
    const page = pages[url]
    if (typeof page === 'number') return route.fulfill({ status: page, headers, body: '{}' })
    if (page === undefined) return route.fulfill({ status: 404, headers, body: '{"code":0,"message":"User not found."}' })
    return route.fulfill({ status: 200, headers, body: JSON.stringify(page) })
  })
  return asked
}

const PAGES = {
  [`${API}/games/archives`]: { archives: [`${API}/games/2026/11`, `${API}/games/2026/12`] },
  [`${API}/games/2026/12`]: { games: DECEMBER },
  [`${API}/games/2026/11`]: { games: NOVEMBER },
}

test('the latest games are fetched by Chess.com username and listed, and a second fetch only adds', async ({ page, db, context }) => {
  const asked = await chesscom(context, PAGES)

  // Nothing fetched yet: the tab says where to start.
  await page.goto('/games')
  await expect(page.getByRole('link', { name: 'Online games' })).toHaveAttribute('aria-current', 'page')
  await page.getByTestId('online-empty').getByRole('link', { name: 'To the settings' }).click()

  const name = page.getByRole('textbox', { name: 'Chess.com username' })
  await name.fill('Anna_Example')
  await page.getByRole('button', { name: 'Fetch games' }).click()

  // The dialog asks how many and whether blitz counts; rapid and daily are taken as it stands.
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Fetch games of Anna_Example')
  await expect(dialog.getByRole('radio', { name: 'The last 50' })).toBeChecked()
  await expect(dialog.getByRole('switch')).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()

  await expect(page.getByText('Games fetched: 3. New: 3.')).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(asked).toEqual([`${API}/games/archives`, `${API}/games/2026/12`, `${API}/games/2026/11`])
  await expect.poll(() => db.rows('profiles')[0].chesscom_username).toBe('Anna_Example')
  // Only a line per game is stored, never the moves.
  expect(db.rows('online_games').map(({ id: _id, user_id: _user, created_at: _at, ...line }) => line)).toEqual([
    { source: 'chesscom', url: 'https://www.chess.com/game/live/4', played_at: '2026-12-12T12:00:00.000Z', time_class: 'daily', time_control: '1/86400', result: '1-0', eco: 'C50', opening: 'Sicilian Defense', my_color: 'black', player: 'anna_example' },
    { source: 'chesscom', url: 'https://www.chess.com/game/live/1', played_at: '2026-12-02T12:00:00.000Z', time_class: 'rapid', time_control: '600', result: '1-0', eco: 'C50', opening: 'Italian Game Giuoco Pianissimo', my_color: 'white', player: 'anna_example' },
    { source: 'chesscom', url: 'https://www.chess.com/game/live/5', played_at: '2026-11-20T12:00:00.000Z', time_class: 'rapid', time_control: '600', result: '1/2-1/2', eco: 'C50', opening: 'Italian Game Giuoco Pianissimo', my_color: 'white', player: 'anna_example' },
  ])

  await page.getByRole('link', { name: 'To the games' }).click()
  const lines = page.getByTestId('online-games').getByRole('listitem')
  await expect(lines).toHaveCount(3)
  await expect(lines.nth(0)).toContainText('Dec 12, 2026')
  await expect(lines.nth(0)).toContainText('Lost')
  await expect(lines.nth(0)).toContainText('Daily · 1 day per move')
  await expect(lines.nth(0)).toContainText('C50 · Sicilian Defense')
  await expect(lines.nth(0).getByRole('img', { name: 'You had Black' })).toBeVisible()
  await expect(lines.nth(0).getByRole('link', { name: 'Chess.com' })).toHaveAttribute('href', 'https://www.chess.com/game/live/4')
  await expect(lines.nth(1)).toContainText('Won')
  await expect(lines.nth(1)).toContainText('Rapid · 10+0')
  await expect(lines.nth(2)).toContainText('Draw')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The other tabs: the library as the page was before, and the openings still to come.
  await page.getByRole('link', { name: 'Library' }).click()
  await expect(page.getByText('No games yet. Import a PGN to start your library.')).toBeVisible()
  await page.getByRole('link', { name: 'Openings' }).click()
  await expect(page.getByText('The opening report is not built yet.')).toBeVisible()

  // The name is still in the field; fetching again with blitz adds the one game that is new.
  await page.goto('/settings')
  await expect(name).toHaveValue('Anna_Example')
  await page.getByRole('button', { name: 'Fetch games' }).click()
  await dialog.getByRole('radio', { name: 'The last 100' }).click()
  await dialog.getByRole('switch').click()
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByText('Games fetched: 4. New: 1.')).toBeVisible()
  expect(db.rows('online_games')).toHaveLength(4)
  expect(db.rows('online_games')[3]).toMatchObject({ url: 'https://www.chess.com/game/live/2', time_class: 'blitz' })
})

test('a name Chess.com does not know and a failed request are reported next to the field', async ({ page, db, context }) => {
  const pages: Record<string, unknown> = { [`${API}/games/archives`]: { archives: [`${API}/games/2026/12`] }, [`${API}/games/2026/12`]: 503 }
  await chesscom(context, pages)
  await page.goto('/settings')
  const name = page.getByRole('textbox', { name: 'Chess.com username' })

  await name.fill('nobody_here')
  await page.getByRole('button', { name: 'Fetch games' }).click()
  await expect(page.getByRole('alert')).toHaveText('Chess.com does not know a player named "nobody_here".')
  await expect(page.getByRole('alertdialog')).toBeHidden()

  // Typing takes the message away. This month cannot be read.
  await name.fill('anna_example')
  await expect(page.getByRole('alert')).toBeHidden()
  await page.getByRole('button', { name: 'Fetch games' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('The games could not be fetched from Chess.com. Try again later.')
  await expect(page.getByRole('alertdialog')).toBeHidden()
  expect(db.rows('online_games')).toEqual([])

  // Cancel closes the dialog and fetches nothing.
  await page.getByRole('button', { name: 'Fetch games' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(page.getByRole('alert')).toBeHidden()
})

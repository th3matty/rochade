import { card, expect, test } from './test.ts'

const CHESSCOM = 'https://api.chess.com/pub/player/anna_example'
const LICHESS = 'https://lichess.org/api/games/user/anna_example?max='
const at = (month: number, day: number) => Date.UTC(2026, month - 1, day, 12)

/** A game as Chess.com returns it; the names are made up. */
function chesscomGame(id: number, end: number, fields: Record<string, unknown> = {}) {
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: '[ECO "C50"]\n\n1. e4 e5 1-0',
    time_control: '600',
    time_class: 'rapid',
    rules: 'chess',
    end_time: end / 1000,
    white: { username: 'anna_example', result: 'win' },
    black: { username: 'ben_sample', result: 'resigned' },
    ...fields,
  }
}

/** A game as Lichess returns it. */
function lichessGame(id: string, end: number) {
  return {
    id,
    variant: 'standard',
    speed: 'rapid',
    lastMoveAt: end,
    status: 'resign',
    winner: 'white',
    players: { white: { user: { id: 'anna_example' } }, black: { user: { id: 'ben_sample' } } },
    moves: 'e4 e5',
    clock: { initial: 600, increment: 0 },
  }
}

/** A line as an earlier fetch stored it, reviewed. */
function line(source: string, url: string, end: number) {
  return { source, url, played_at: new Date(end).toISOString(), time_class: 'rapid', time_control: '600', result: '1-0', eco: 'C50', opening: null, my_color: 'white', player: 'anna_example', reviewed_at: '2026-11-16T08:00:00.000Z', inaccuracies: 0, mistakes: 1, blunders: 0, cards: 1 }
}

test('fetching again adds only the new games of each site, and older ones on request', async ({ page, db, context }) => {
  Object.assign(db.rows('profiles')[0], { chesscom_username: 'anna_example', lichess_username: 'anna_example' })
  // Known from an earlier fetch: one game of each site from 15 November, and a card that has been trained since.
  const [known] = db.seed('online_games', [line('chesscom', 'https://www.chess.com/game/live/2', at(11, 15)), line('lichess', 'https://lichess.org/known001', at(11, 15))])
  const [trained] = db.seed('cards', [card('game', new Date(at(12, 30)), { online_game_id: known.id, state: 2, reps: 4, stability: 21.5 })])
  const before = { line: { ...known }, card: { ...trained } }

  const months: Record<string, unknown[]> = {
    '2026/12': [chesscomGame(4, at(12, 3)), chesscomGame(5, at(12, 2), { time_class: 'blitz', time_control: '180' })],
    '2026/11': [chesscomGame(2, at(11, 15)), chesscomGame(3, at(11, 20))],
    '2026/10': [chesscomGame(1, at(10, 5))],
    '2026/09': [chesscomGame(0, at(9, 5))],
  }
  const asked: string[] = []
  await context.route('https://api.chess.com/**', (route) => {
    const url = route.request().url()
    asked.push(url.replace(CHESSCOM, 'chesscom'))
    const month = url.split('/games/')[1]
    const body = month === 'archives' ? { archives: Object.keys(months).map((name) => `${CHESSCOM}/games/${name}`) } : { games: months[month] ?? [] }
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  })
  const lichess = [lichessGame('newer001', at(12, 1)), lichessGame('known001', at(11, 15)), lichessGame('older001', at(10, 1))]
  await context.route('https://lichess.org/api/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.href.replace(LICHESS, 'lichess '))
    const [since, until] = [Number(url.searchParams.get('since') ?? 0), Number(url.searchParams.get('until') ?? Infinity)]
    const body = lichess.filter((game) => game.lastMoveAt >= since && game.lastMoveAt <= until).map((game) => JSON.stringify(game)).join('\n')
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body })
  })

  await page.goto('/games')
  const lines = page.getByTestId('online-games').getByRole('listitem')
  await expect(lines).toHaveCount(2)

  // New games: for Chess.com only the months from the one before the newest known game on, for Lichess the moment.
  await page.getByRole('button', { name: 'Fetch new games' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('radio')).toHaveCount(0)
  await expect(dialog.getByRole('switch')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByTestId('fetch-result')).toHaveText('Added: 2 from Chess.com, 1 from Lichess.')
  expect(asked).toEqual([
    'chesscom/games/archives',
    'chesscom/games/2026/12',
    'chesscom/games/2026/11',
    'chesscom/games/2026/10',
    `lichess 100&perfType=rapid,classical,correspondence&opening=true&evals=true&since=${at(11, 15) + 1}`,
  ])
  await expect(lines).toHaveCount(5)
  expect(db.rows('online_games').map((row) => row.url).sort()).toEqual([
    'https://lichess.org/known001',
    'https://lichess.org/newer001',
    'https://www.chess.com/game/live/2',
    'https://www.chess.com/game/live/3',
    'https://www.chess.com/game/live/4',
  ])
  // What was known is as it was: the line keeps its review, the card its schedule.
  expect(db.rows('online_games')[0]).toEqual(before.line)
  expect(db.rows('cards')).toEqual([before.card])

  // The choice of time controls is kept per site and can be changed before fetching.
  await page.getByRole('button', { name: 'Fetch new games' }).click()
  await dialog.getByRole('switch', { name: 'Chess.com: Include blitz games' }).click()
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
  // Blitz now counts, but only games newer than the newest one known are looked for: the blitz game of 2 December is older.
  await expect(page.getByTestId('fetch-result')).toHaveText('Added: 0 from Chess.com, 0 from Lichess.')
  await page.getByRole('button', { name: 'Fetch new games' }).click()
  await expect(dialog.getByRole('switch', { name: 'Chess.com: Include blitz games' })).toBeChecked()
  await expect(dialog.getByRole('switch', { name: 'Lichess: Include blitz games' })).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // Older games, one site at a time.
  asked.length = 0
  await page.getByRole('button', { name: '50 more from Chess.com' }).click()
  await expect(dialog).toContainText('The 50 games before the oldest one known from Chess.com are taken.')
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByTestId('fetch-result')).toHaveText('Added: 2 from Chess.com.')
  expect(asked).toEqual(['chesscom/games/archives', 'chesscom/games/2026/12', 'chesscom/games/2026/11', 'chesscom/games/2026/10', 'chesscom/games/2026/09'])
  await page.getByRole('button', { name: '50 more from Lichess' }).click()
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByTestId('fetch-result')).toHaveText('Added: 1 from Lichess.')
  expect(asked.at(-1)).toBe(`lichess 50&perfType=rapid,classical,correspondence&opening=true&evals=true&until=${at(11, 15) - 1}`)
  await expect(lines).toHaveCount(8)
  expect(db.rows('cards')).toEqual([before.card])
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

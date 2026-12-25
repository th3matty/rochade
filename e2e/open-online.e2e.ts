import { expect, test } from './test.ts'

// Black's third move allows mate; the names are made up.
const PGN = '[White "ben_sample"]\n[Black "anna_example"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
const ANALYSIS = [{ eval: 20 }, { eval: 25 }, { eval: -40 }, { eval: -30 }, { eval: -20 }, { mate: 1, best: 'g7g6', judgment: { name: 'Blunder' } }, { mate: 0 }]
const CORS = { 'access-control-allow-origin': '*' }

/** A game line as the fetch stores it, already reviewed. */
function line(fields: Record<string, unknown>) {
  return { played_at: '2026-12-12T12:00:00.000Z', time_class: 'rapid', time_control: '600', result: '1-0', eco: 'C20', opening: null, my_color: 'black', player: 'anna_example', reviewed_at: '2026-12-13T08:00:00.000Z', inaccuracies: 0, mistakes: 0, blunders: 1, cards: 0, ...fields }
}

test('a Lichess game opens in the viewer with the analysis of Lichess and the repertoire check; nothing is stored until it is kept', async ({ page, db, context }) => {
  const asked: string[] = []
  await context.route('https://lichess.org/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.pathname)
    if (url.pathname !== '/game/export/abcd1234') return route.fulfill({ status: 404, headers: CORS, body: '' })
    if (route.request().headers().accept === 'application/json') {
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'abcd1234', moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#', analysis: ANALYSIS }) })
    }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/x-chess-pgn' }, body: PGN })
  })
  const [game] = db.seed('online_games', [line({ source: 'lichess', url: 'https://lichess.org/abcd1234' })])
  // A repertoire for Black that answers 3. Bc4 with g6.
  const [repertoire] = db.seed('repertoires', [{ color: 'black', name: 'Open games' }])
  const book: [string, string][] = [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', 'e4'],
    ['rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -', 'e5'],
    ['rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -', 'Qh5'],
    ['rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq -', 'Nc6'],
    ['r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq -', 'Bc4'],
    ['r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq -', 'g6'],
  ]
  db.seed('repertoire_moves', book.map(([from_epd, san], index) => ({ repertoire_id: repertoire.id, parent_id: null, san, uci: '', from_epd, to_epd: '', sort: index, created_at: `2026-02-01T00:00:0${index}Z` })))

  await page.goto('/games')
  await page.getByTestId('online-games').getByRole('listitem').first().getByRole('link', { name: 'Open in Rochade' }).click()
  await expect(page).toHaveURL(new RegExp(`/analysis\\?online=${game.id}`))

  await expect(page.getByTestId('players')).toHaveText('ben_sample – anna_example')
  await expect(page.getByTestId('online-game')).toContainText('A game fetched from Lichess. Nothing of it is stored here.')
  // The analysis of Lichess is shown without a review here.
  const review = page.getByTestId('review')
  await expect(review).toContainText('Analysis from Lichess')
  await expect(page.getByTestId('summary-black').getByRole('cell').last()).toHaveText('1')
  const check = page.getByTestId('repertoire-check')
  await expect(check).toContainText('You had Black')
  await expect(check).toContainText('It plays g6.')
  await expect(check.getByRole('radiogroup')).toHaveCount(0)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
  expect(asked).toEqual(['/game/export/abcd1234', '/game/export/abcd1234'])
  expect(db.rows('games')).toEqual([])
  expect(db.rows('game_analyses')).toEqual([])

  // Kept, it is a library game like one imported as PGN, with the analysis shown for it.
  await page.getByRole('button', { name: 'Keep in library' }).click()
  await expect(page.getByText('The game is now in your library.')).toBeVisible()
  await expect.poll(() => db.rows('games').length).toBe(1)
  const [kept] = db.rows('games')
  expect(kept).toMatchObject({ source: 'lichess', my_color: 'black', white: 'ben_sample', black: 'anna_example', result: '1-0' })
  await expect(page).toHaveURL(new RegExp(`/analysis\\?game=${kept.id}`))
  await expect.poll(() => db.rows('game_analyses').map((row) => [row.game_id, row.engine])).toEqual([[kept.id, 'lichess']])
  await expect(page.getByTestId('online-game')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete game' })).toBeVisible()
  await expect(page.getByTestId('summary-black').getByRole('cell').last()).toHaveText('1')
})

test('a Chess.com game opens without analysis; one the site no longer returns is reported', async ({ page, db, context }) => {
  await context.route('https://api.chess.com/**', (route) => {
    const headers = { ...CORS, 'content-type': 'application/json' }
    if (route.request().url() === 'https://api.chess.com/pub/player/anna_example/games/2026/12') {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ games: [{ url: 'https://www.chess.com/game/live/1', pgn: PGN }] }) })
    }
    return route.fulfill({ status: 404, headers, body: '{}' })
  })
  const [there, gone] = db.seed('online_games', [
    line({ source: 'chesscom', url: 'https://www.chess.com/game/live/1' }),
    line({ source: 'chesscom', url: 'https://www.chess.com/game/live/2', played_at: '2026-12-10T12:00:00.000Z' }),
  ])

  await page.goto(`/analysis?online=${there.id}`)
  await expect(page.getByTestId('players')).toHaveText('ben_sample – anna_example')
  await expect(page.getByTestId('online-game')).toContainText('A game fetched from Chess.com.')
  // It can be reviewed here like any game.
  await expect(page.getByTestId('review').getByRole('button', { name: 'Review game' })).toBeVisible()
  await expect(page.getByTestId('review')).not.toContainText('Analysis from Lichess')

  await page.goto(`/analysis?online=${gone.id}`)
  await expect(page.getByRole('alert').filter({ hasText: 'Chess.com no longer returns this game.' })).toBeVisible()
  await expect(page.getByTestId('online-game')).toHaveCount(0)

  await page.goto('/analysis?online=00000000-0000-4000-8000-000000000000')
  await expect(page.getByRole('alert').filter({ hasText: 'This game could not be opened.' })).toBeVisible()
  expect(db.rows('games')).toEqual([])
})

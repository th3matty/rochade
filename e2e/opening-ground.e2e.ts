import { expect, test } from './test.ts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'
const SICILIAN = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -'
/** The names the evaluations of the two positions are stored under. They must not change: stored evaluations would be lost. */
const START_KEY = '1zrufmh543o'
const SICILIAN_KEY = '2101e1u0gnm'
const OPEN_GAME = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -'
const AFTER_NC3 = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq -'

/** A report as White: the start reached 8 times, 1. e4 c5 five times (Nc3 four times, Nf3 once), 1. e4 e5 twice. */
const REPORT = {
  white: [
    [0, '', [['e4', 5, 0, 3]]],
    [0, 'e4 c5', [['Nc3', 2, 0, 2], ['Nf3', 1, 0, 0]]],
    [1, 'e5', [['Nf3', 1, 0, 1]]],
  ],
  black: [],
  least: 2,
  chesscom_games: 0,
  lichess_games: 8,
  built_at: '2026-12-01T10:00:00.000Z',
}

/** Stands in for the engine: it knows the start, the Sicilian and the position after 2. Nc3, and says for which positions it was asked. */
const ENGINE = `
  let fen = ''
  const known = { '${START}': 'score cp 30 nodes 1 pv e2e4', '${SICILIAN}': 'score cp 40 nodes 1 pv g1f3 d7d6', '${AFTER_NC3}': 'score cp 60 nodes 1 pv', '${OPEN_GAME}': 'score cp 30 nodes 1 pv g1f3' }
  onmessage = ({ data }) => {
    if (data === 'isready') postMessage('readyok')
    if (data.startsWith('position fen ')) fen = data.slice(13).split(' ').slice(0, 4).join(' ')
    if (data.startsWith('go')) {
      postMessage('info depth 16 ' + (known[fen] ?? 'score cp 0 nodes 1 pv'))
      postMessage('bestmove 0000')
    }
  }
`
const ISOLATION = { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-opener-policy': 'same-origin' }

const rows = (page: import('@playwright/test').Page) => page.getByTestId('report-positions').getByRole('listitem').filter({ has: page.getByRole('list') })

test('with stored evaluations the position where the usual move loses ground comes first; one click adds the better move to the repertoire, another makes a card', async ({ page, db, context }) => {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: ISOLATION, body: ENGINE }))
  db.seed('opening_reports', [{ ...REPORT, evals: { [START_KEY]: ['e4', 30], [SICILIAN_KEY]: ['Nf3', 40, 'Nc3', -60] } }])

  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-evaluation')).toContainText('The engine has looked at all 2 positions you reached at least three times (Stockfish, depth 16).')
  // The Sicilian was reached less often than the start, but the usual move there costs ten points.
  await expect(rows(page)).toHaveCount(3)
  await expect(rows(page).nth(0)).toContainText('5×')
  await expect(rows(page).nth(0)).toContainText('1. e4 c5')
  await expect(rows(page).nth(0).getByRole('listitem')).toHaveText(['Nc3 4× · 50 %', 'Nf3 1× · 100 %'])
  await expect(rows(page).nth(0).getByTestId('report-ground')).toContainText('Nc3 costs 10 points; better is Nf3.')
  await expect(rows(page).nth(1)).toContainText('Starting position')
  await expect(rows(page).nth(2)).toContainText('1. e4 e5')
  await expect(page.getByTestId('report-ground')).toHaveCount(1)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // No repertoire as White yet: one is made, with the moves that lead to the position and the better move.
  await page.getByRole('button', { name: 'Add Nf3 to the repertoire' }).click()
  await expect(page.getByText('Nf3 is now in the repertoire "White".')).toBeVisible()
  expect(db.rows('repertoires')).toMatchObject([{ name: 'White', color: 'white' }])
  const moves = db.rows('repertoire_moves')
  expect(moves.map((row) => [row.san, row.uci, row.sort])).toEqual([['e4', 'e2e4', 0], ['c5', 'c7c5', 0], ['Nf3', 'g1f3', 0]])
  expect(moves.map((row) => row.parent_id)).toEqual([null, moves[0].id, moves[1].id])
  expect(moves[2]).toMatchObject({ repertoire_id: db.rows('repertoires')[0].id, from_epd: SICILIAN })
  // The button gives way to a link into the repertoire at that position.
  await expect(page.getByRole('link', { name: 'Nf3 is in the repertoire' })).toHaveAttribute('href', new RegExp(`/repertoire/${db.rows('repertoires')[0].id}\\?at=`))
  await expect(page.getByRole('button', { name: 'Add Nf3 to the repertoire' })).toHaveCount(0)

  // The card asks for the better move and knows the move usually played and the opponent's move before.
  await page.getByRole('button', { name: 'Make a card' }).click()
  await expect(page.getByText('Card made. It is due now.')).toBeVisible()
  expect(db.rows('cards')).toHaveLength(1)
  expect(db.rows('cards')[0]).toMatchObject({ kind: 'game', fen: `${SICILIAN} 0 2`, answer: 'Nf3', played: 'Nc3', lead_fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', lead_uci: 'c7c5' })
  expect(db.rows('cards')[0].game_id ?? null).toBeNull()
  await expect(rows(page).nth(0).getByTestId('report-ground')).toContainText('Has a card')
})

test('the engine goes on where the stored evaluations end, in the background, and what it finds is stored', async ({ page, db, context }) => {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: ISOLATION, body: ENGINE }))
  // The start was looked at on an earlier visit; its stored value is not what the stand-in would say.
  db.seed('opening_reports', [{ ...REPORT, evals: { [START_KEY]: ['e4', 77] } }])

  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-evaluation')).toContainText('The engine has looked at all 2 positions')
  await expect(page.getByTestId('report-ground')).toContainText('Nc3 costs 10 points; better is Nf3.')
  // Stored: the engine's move and its worth, and the worth of the other move played there, seen from the player.
  await expect.poll(() => db.rows('opening_reports')[0].evals).toEqual({ [START_KEY]: ['e4', 77], [SICILIAN_KEY]: ['Nf3', 40, 'Nc3', -60] })
  expect(db.rows('opening_reports')[0]).toMatchObject({ white: REPORT.white, lichess_games: 8 })
})

test('an engine that cannot run says so and leaves the report as it is', async ({ page, db, context }) => {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 404, body: '' }))
  db.seed('opening_reports', [{ ...REPORT, evals: {} }])

  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-evaluation').getByRole('alert')).toHaveText('The engine could not be started or stopped answering. "Go on" tries again.')
  await expect(page.getByTestId('report-evaluation')).toContainText('The engine has looked at 0 of 2 positions')
  await expect(rows(page)).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Go on' })).toBeVisible()
})

test('the report marks where the games left the repertoire and where it ends, and opens the repertoire there', async ({ page, db, context }) => {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: ISOLATION, body: ENGINE }))
  const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -'
  const AFTER_NF3 = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -'
  // The repertoire as White: 1. e4 c5 2. Nf3. It has nothing against 1... e5.
  const [repertoire] = db.seed('repertoires', [{ color: 'white', name: 'White lines' }])
  const [e4] = db.seed('repertoire_moves', [{ repertoire_id: repertoire.id, parent_id: null, san: 'e4', uci: 'e2e4', from_epd: START, to_epd: AFTER_E4, created_at: '2026-12-01T10:00:00.000Z' }])
  const [c5] = db.seed('repertoire_moves', [{ repertoire_id: repertoire.id, parent_id: e4.id, san: 'c5', uci: 'c7c5', from_epd: AFTER_E4, to_epd: SICILIAN, created_at: '2026-12-01T10:00:01.000Z' }])
  db.seed('repertoire_moves', [{ repertoire_id: repertoire.id, parent_id: c5.id, san: 'Nf3', uci: 'g1f3', from_epd: SICILIAN, to_epd: AFTER_NF3, created_at: '2026-12-01T10:00:02.000Z' }])
  // 1. e4 e5 was reached three times here. No usual move loses ground, so the positions stay in the order of how often they were reached.
  const white = [REPORT.white[0], REPORT.white[1], [1, 'e5', [['Nf3', 2, 0, 1]]]]
  db.seed('opening_reports', [{ ...REPORT, white, evals: { [START_KEY]: ['e4', 30], [SICILIAN_KEY]: ['Nc3', 40, 'Nf3', 35] } }])

  await page.goto('/games?tab=openings')
  await expect(page.getByTestId('report-evaluation')).toContainText('The engine has looked at all 3 positions')
  await expect(rows(page)).toHaveCount(3)
  await expect(page.getByTestId('report-ground')).toHaveCount(0)
  // The start: the own move is the repertoire's, nothing to say.
  await expect(rows(page).nth(0).getByTestId('report-repertoire')).toHaveCount(0)
  // 1. e4 c5: Nc3 was played four times where the repertoire has Nf3.
  const left = rows(page).nth(1).getByTestId('report-repertoire')
  await expect(left).toContainText('Left the repertoire here 4 times (Nc3 4×); it has Nf3.')
  await expect(left.getByRole('link', { name: 'Open in the repertoire' })).toHaveAttribute('href', new RegExp(`/repertoire/${repertoire.id}\\?at=`))
  // 1. e4 e5: the repertoire has no answer to 1... e5, and the games keep coming here.
  const ends = rows(page).nth(2).getByTestId('report-repertoire')
  await expect(ends).toContainText('The repertoire ends here, and your games keep coming here: a place to extend it.')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The editor opens on the last position the repertoire has on the way: after 1. e4.
  await ends.getByRole('link', { name: 'Extend the repertoire' }).click()
  await expect(page.getByTestId('repertoire-name')).toHaveText('White lines')
  await expect(page.getByTestId('moves').locator('[aria-current="step"]')).toHaveText('e4')
})

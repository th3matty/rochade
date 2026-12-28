import type { BrowserContext } from '@playwright/test'
import { expect, test } from './test.ts'

const API = 'https://api.chess.com/pub/player/anna_example'

// Black's third move allows mate; the names are made up.
const PGN = '[White "ben_sample"]\n[Black "anna_example"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
const BEFORE_BLUNDER = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'

/**
 * Stands in for the engine: a worker that speaks just enough UCI. It calls every position even
 * and has no move to offer, except the two around Black's blunder: before it Black is fine with
 * g6, after it White mates. Asked for several lines before the blunder, it has a second move
 * that is as good: Qe7.
 */
const ENGINE = `
  const KNOWN = {
    'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b': 'multipv 1 score cp 0 nodes 1 pv g7g6|multipv 2 score cp -5 nodes 1 pv d8e7|multipv 3 score cp -90 nodes 1 pv a7a6',
    'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w': 'score mate 1 nodes 1 pv h5f7',
  }
  let fen = ''
  let lines = 1
  onmessage = ({ data }) => {
    if (data === 'isready') postMessage('readyok')
    if (data.startsWith('setoption name MultiPV value ')) lines = Number(data.slice(29))
    if (data.startsWith('position fen ')) fen = data.slice(13)
    if (data.startsWith('go')) {
      for (const line of (KNOWN[fen.split(' ').slice(0, 2).join(' ')] ?? 'score cp 0 nodes 1 pv').split('|').slice(0, lines)) postMessage('info depth 16 ' + line)
      postMessage('bestmove 0000')
    }
  }
`

// The page is cross-origin isolated, as in production; a worker's script must say that it may run there.
const ISOLATION = { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-opener-policy': 'same-origin' }

/** `known` adds positions the engine has something to say about, as lines of the table above. */
async function fakeEngine(context: BrowserContext, known = ''): Promise<void> {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: ISOLATION, body: ENGINE.replace('const KNOWN = {', `const KNOWN = {${known}`) }))
}

async function chesscom(context: BrowserContext, games: unknown[]): Promise<void> {
  await context.route('https://api.chess.com/**', (route) => {
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' }
    if (route.request().url() === `${API}/games/2026/12`) return route.fulfill({ status: 200, headers, body: JSON.stringify({ games }) })
    return route.fulfill({ status: 404, headers, body: '{}' })
  })
}

/** A game line as the fetch stores it, still waiting for its review. */
function line(id: number, day: number, fields: Record<string, unknown> = {}) {
  return {
    source: 'chesscom',
    url: `https://www.chess.com/game/live/${id}`,
    played_at: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
    time_class: 'rapid',
    time_control: '600',
    result: '1-0',
    eco: 'C20',
    opening: 'Kings Pawn Opening',
    my_color: 'black',
    player: 'anna_example',
    reviewed_at: null,
    ...fields,
  }
}

test('fetched games are reviewed one after the other and own blunders become cards', async ({ page, db, context }) => {
  await fakeEngine(context)
  await chesscom(context, [{ url: 'https://www.chess.com/game/live/1', pgn: PGN }, { url: 'https://www.chess.com/game/live/2', pgn: PGN }])
  // Game 3 is no longer on the site; game 4 was reviewed on an earlier visit.
  const [first, second, gone] = db.seed('online_games', [
    line(1, 10),
    line(2, 12),
    line(3, 8),
    line(4, 14, { reviewed_at: '2026-12-15T08:00:00.000Z', inaccuracies: 2, mistakes: 1, blunders: 0, cards: 1 }),
  ])

  await page.goto('/games')
  const lines = page.getByTestId('online-games').getByRole('listitem')
  await expect(lines).toHaveCount(4)
  await expect(lines.nth(0).getByTestId('game-review')).toHaveText('?! 2 · ? 1 · ?? 0' + '1 card ▸')

  // The newest waiting game is reviewed first; when all are done the progress line goes.
  await expect(page.getByTestId('review-queue')).toBeHidden()
  await expect(lines.nth(1).getByTestId('game-review')).toHaveText('?! 0 · ? 0 · ?? 1' + '1 card ▸')
  await expect(lines.nth(1).getByRole('img', { name: 'Your moves: 0 inaccuracies, 0 mistakes, 1 blunders' })).toBeVisible()
  // The same position from a second game makes no second card.
  await expect(lines.nth(2).getByTestId('game-review')).toHaveText('?! 0 · ? 0 · ?? 1' + '0 cards')
  await expect(lines.nth(3).getByTestId('game-review')).toHaveText('No longer available on its site')
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)

  // The card: the position before the blunder, the better move, the opponent's move as the lead-in, and its game line.
  const cards = db.rows('cards')
  expect(cards).toHaveLength(1)
  // Qe7 keeps about the same share of the bar as g6 and is accepted too; a6 does not.
  expect(cards[0]).toMatchObject({ kind: 'game', fen: BEFORE_BLUNDER, answer: 'g6', played: 'Nf6', also: ['Qe7'], lead_uci: 'f1c4', online_game_id: second.id, state: 0 })
  expect(cards[0].lead_fen).toBe('r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3')
  // The lines record the review; nothing of the evaluations is stored.
  expect(db.rows('online_games').find((row) => row.id === second.id)).toMatchObject({ inaccuracies: 0, mistakes: 0, blunders: 1, cards: 1 })
  expect(db.rows('online_games').find((row) => row.id === first.id)).toMatchObject({ inaccuracies: 0, mistakes: 0, blunders: 1, cards: 0 })
  expect(db.rows('online_games').find((row) => row.id === gone.id)).toMatchObject({ inaccuracies: null, cards: null })
  expect(db.rows('online_games').every((row) => typeof row.reviewed_at === 'string')).toBe(true)
  expect(db.rows('game_analyses')).toEqual([])

  // The card is due in training.
  await page.goto('/train')
  await expect(page.locator('cg-board')).toBeVisible()
})

test('a review that cannot run says so, and the queue goes on from where it stopped', async ({ page, db, context }) => {
  // No engine yet: the test set-up keeps it from loading.
  await chesscom(context, [{ url: 'https://www.chess.com/game/live/1', pgn: PGN }])
  db.seed('online_games', [line(1, 10), line(4, 14, { reviewed_at: '2026-12-15T08:00:00.000Z', inaccuracies: 0, mistakes: 0, blunders: 0, cards: 0 })])

  await page.goto('/games')
  const queue = page.getByTestId('review-queue')
  await expect(queue.getByRole('alert')).toHaveText('The engine could not review a game. The review goes on when you press "Go on".')
  await expect(queue.getByRole('status')).toHaveText('1 of 2 games reviewed, 1 waiting.')
  await expect(page.getByTestId('online-games').getByRole('listitem').nth(1).getByTestId('game-review')).toHaveText('Waits for its review')
  expect(db.rows('online_games')[0].reviewed_at).toBeNull()

  // Leaving the page and coming back keeps what is done and what waits.
  await page.reload()
  await expect(queue.getByRole('status')).toHaveText('1 of 2 games reviewed, 1 waiting.')

  await fakeEngine(context)
  await queue.getByRole('button', { name: 'Go on' }).click()
  await expect(queue).toBeHidden()
  expect(db.rows('cards')).toHaveLength(1)
})

test('a game with one card that has a second good move and one that has none is recorded', async ({ page, db, context }) => {
  // Black's first move is a blunder too here, and the engine has only one move to offer before it.
  await fakeEngine(
    context,
    `'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b': 'multipv 1 score cp 0 nodes 1 pv c7c5',
     'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w': 'score cp 600 nodes 1 pv g1f3',`,
  )
  await chesscom(context, [{ url: 'https://www.chess.com/game/live/1', pgn: PGN }])
  db.seed('online_games', [line(1, 10)])

  await page.goto('/games')
  await expect(page.getByTestId('online-games').getByRole('listitem').first().getByTestId('game-review')).toContainText('2 cards')
  await expect(page.getByTestId('review-queue')).toBeHidden()
  // The stand-in keeps no column defaults: the card without a second move has none stored.
  expect(db.rows('cards').map((card) => [card.answer, card.also ?? []])).toEqual([['c5', []], ['g6', ['Qe7']]])
})

test('a game that cannot be recorded does not hold up the games after it', async ({ page, db, context }) => {
  await fakeEngine(context)
  await chesscom(context, [{ url: 'https://www.chess.com/game/live/1', pgn: PGN }, { url: 'https://www.chess.com/game/live/2', pgn: PGN.replace('3. Bc4 Nf6 4. Qxf7# 1-0', '3. Bc4 g6 4. Qf3 1-0') }])
  const [older, newer] = db.seed('online_games', [line(1, 10), line(2, 12)])

  // The newest game goes first, and its result is refused.
  db.failWrites = true
  await page.goto('/games')
  const queue = page.getByTestId('review-queue')
  await expect(queue.getByRole('alert')).toHaveText('The result of a review could not be saved. The review goes on when you press "Go on".')
  await expect(queue.getByRole('status')).toContainText('0 of 2 games reviewed, 2 waiting.')
  db.failWrites = false

  // "Go on" takes the next game first and comes back to the one that failed.
  await queue.getByRole('button', { name: 'Go on' }).click()
  await expect(queue).toBeHidden()
  const done = (id: unknown) => db.rows('online_games').find((row) => row.id === id)!.reviewed_at as string
  expect(new Date(done(older.id)).getTime()).toBeLessThanOrEqual(new Date(done(newer.id)).getTime())
})

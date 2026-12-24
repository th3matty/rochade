import type { BrowserContext } from '@playwright/test'
import { expect, test } from './test.ts'

const GAMES = 'https://lichess.org/api/games/user/anna_example'

/** A game as the Lichess export returns it; the names are made up. `day` is the day of December 2026 it ended on. */
function game(id: string, day: number, fields: Record<string, unknown> = {}) {
  return {
    id,
    variant: 'standard',
    speed: 'rapid',
    lastMoveAt: Date.UTC(2026, 11, day, 12),
    status: 'mate',
    winner: 'white',
    players: { white: { user: { name: 'ben_sample', id: 'ben_sample' } }, black: { user: { name: 'Anna_Example', id: 'anna_example' } } },
    opening: { eco: 'C20', name: "King's Pawn Game: Wayward Queen Attack" },
    moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
    clock: { initial: 600, increment: 5 },
    ...fields,
  }
}

// Black's third move allows mate: Lichess marks it and names the better move.
const ANALYSIS = [{ eval: 20 }, { eval: 25 }, { eval: -40 }, { eval: -30 }, { eval: -20 }, { mate: 1, best: 'g7g6', judgment: { name: 'Blunder' } }, { mate: 0 }]
const BEFORE_BLUNDER = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'
const PGN = '[White "ben_sample"]\n[Black "anna_example"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'

/** Stands in for the engine: every position is even, except that after Black's third move White mates. Before it, it offers another move than Lichess does. */
const ENGINE = `
  let fen = ''
  onmessage = ({ data }) => {
    if (data === 'isready') postMessage('readyok')
    if (data.startsWith('position fen ')) fen = data.slice(13)
    if (data.startsWith('go')) {
      const before = fen.startsWith('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b')
      const after = fen.startsWith('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w')
      postMessage('info depth 16 ' + (before ? 'score cp 0 nodes 1 pv d8e7' : after ? 'score mate 1 nodes 1 pv h5f7' : 'score cp 0 nodes 1 pv'))
      postMessage('bestmove 0000')
    }
  }
`
const ISOLATION = { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-opener-policy': 'same-origin' }

/** Stands in for Lichess: `answer` for the list of games, a PGN for each game in `pgns`. Returns the addresses asked for. */
async function lichess(context: BrowserContext, answer: { status?: number; games?: unknown[] }, pgns: Record<string, string> = {}): Promise<string[]> {
  const asked: string[] = []
  await context.route('https://lichess.org/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.href)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.pathname.startsWith('/api/games/user/')) {
      if (!url.pathname.endsWith('/anna_example')) return route.fulfill({ status: 404, headers, body: '' })
      const body = (answer.games ?? []).map((item) => JSON.stringify(item)).join('\n')
      return route.fulfill({ status: answer.status ?? 200, headers: { ...headers, 'content-type': 'application/x-ndjson' }, body })
    }
    const pgn = pgns[url.pathname.replace('/game/export/', '')]
    return route.fulfill({ status: pgn ? 200 : 404, headers: { ...headers, 'content-type': 'application/x-chess-pgn' }, body: pgn ?? '' })
  })
  return asked
}

test('games are fetched by Lichess username; an analysed game gets its cards at once, another is reviewed here', async ({ page, db, context }) => {
  await context.route('**/engine/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: ISOLATION, body: ENGINE }))
  const games = [
    game('analysed', 12, { analysis: ANALYSIS }),
    game('plain001', 10),
    game('bullet01', 9, { speed: 'bullet' }),
    game('variant1', 8, { variant: 'chess960' }),
  ]
  const asked = await lichess(context, { games }, { plain001: PGN })

  await page.goto('/settings')
  const name = page.getByRole('textbox', { name: 'Lichess username' })
  await name.fill('Anna_Example')
  await name.press('Enter')

  // The same dialog as for Chess.com, with the time controls of Lichess.
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Fetch games of Anna_Example')
  await expect(dialog).toContainText('Rapid, classical and correspondence games are taken')
  await expect(dialog.getByRole('radio', { name: 'The last 50' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()

  await expect(page.getByText('Games fetched: 2. New: 2.')).toBeVisible()
  expect(asked).toEqual([`${GAMES}?max=50&perfType=rapid,classical,correspondence&opening=true&evals=true`])
  await expect.poll(() => db.rows('profiles')[0].lichess_username).toBe('Anna_Example')

  // The analysed game is recorded as reviewed by the fetch itself, with the card from Lichess's better move.
  const [analysed, plain] = db.rows('online_games')
  expect(analysed).toMatchObject({ source: 'lichess', url: 'https://lichess.org/analysed', played_at: '2026-12-12T12:00:00.000Z', time_class: 'rapid', time_control: '600+5', result: '1-0', eco: 'C20', my_color: 'black', player: 'anna_example' })
  expect(analysed).toMatchObject({ inaccuracies: 0, mistakes: 0, blunders: 1, cards: 1 })
  expect(typeof analysed.reviewed_at).toBe('string')
  expect(plain.reviewed_at ?? null).toBeNull()
  expect(db.rows('cards')).toHaveLength(1)
  expect(db.rows('cards')[0]).toMatchObject({ kind: 'game', fen: BEFORE_BLUNDER, answer: 'g6', played: 'Nf6', lead_uci: 'f1c4', online_game_id: analysed.id, state: 0 })
  // Nothing more than the line and the cards is stored.
  expect(Object.keys(analysed).some((key) => ['moves', 'pgn', 'analysis'].includes(key))).toBe(false)
  expect(db.rows('game_analyses')).toEqual([])

  // The list marks the source and links to the game; the game without an analysis is reviewed with the engine.
  await page.getByRole('link', { name: 'To the games' }).click()
  const lines = page.getByTestId('online-games').getByRole('listitem')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0).getByRole('link', { name: 'Lichess' })).toHaveAttribute('href', 'https://lichess.org/analysed')
  await expect(lines.nth(0)).toContainText('Rapid · 10+5')
  await expect(lines.nth(0).getByTestId('game-review')).toHaveText('?! 0 · ? 0 · ?? 1' + '1 card ▸')
  // The same position is one card, whichever way it was found.
  await expect(lines.nth(1).getByTestId('game-review')).toHaveText('?! 0 · ? 0 · ?? 1' + '0 cards')
  expect(asked.at(-1)).toBe('https://lichess.org/game/export/plain001?clocks=false&evals=false')
  expect(asked).toHaveLength(2)
  expect(db.rows('cards')).toHaveLength(1)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('a name Lichess does not know, "too many requests" and a failed request are reported next to the field', async ({ page, db, context }) => {
  const answer: { status?: number } = { status: 429 }
  await lichess(context, answer)
  await page.goto('/settings')
  const name = page.getByRole('textbox', { name: 'Lichess username' })
  const dialog = page.getByRole('alertdialog')
  const fetchGames = async () => {
    await name.press('Enter')
    await dialog.getByRole('button', { name: 'Fetch', exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  await name.fill('nobody_here')
  await fetchGames()
  await expect(page.getByRole('alert')).toHaveText('Lichess does not know a player named "nobody_here".')

  await name.fill('anna_example')
  await expect(page.getByRole('alert')).toBeHidden()
  await fetchGames()
  await expect(page.getByRole('alert')).toHaveText('Lichess answers "too many requests". Wait a minute, then try again.')

  answer.status = 503
  await fetchGames()
  await expect(page.getByRole('alert')).toHaveText('The games could not be fetched from Lichess. Try again later.')
  expect(db.rows('online_games')).toEqual([])
})

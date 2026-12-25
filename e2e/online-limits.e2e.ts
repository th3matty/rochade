import { card, expect, test } from './test.ts'

/** A game as the Lichess export returns it; the names are made up. */
function game(id: string, end: number, fields: Record<string, unknown> = {}) {
  return {
    id,
    variant: 'standard',
    speed: 'rapid',
    lastMoveAt: end,
    status: 'mate',
    winner: 'white',
    players: { white: { user: { name: 'ben_sample', id: 'ben_sample' } }, black: { user: { name: 'Anna_Example', id: 'anna_example' } } },
    moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
    clock: { initial: 600, increment: 5 },
    ...fields,
  }
}

// Black's third move allows mate: Lichess marks it and names the better move, which makes one card.
const ANALYSIS = [{ eval: 20 }, { eval: 25 }, { eval: -40 }, { eval: -30 }, { eval: -20 }, { mate: 1, best: 'g7g6', judgment: { name: 'Blunder' } }, { mate: 0 }]

test('at the limits the best known card and the oldest game line make room, and Settings shows the cards in use', async ({ page, db, context }) => {
  // An account at both limits: 500 game lines, one per hour of November 2026, and 1,000 cards from online games.
  const hour = (index: number) => new Date(Date.UTC(2026, 10, 1) + index * 3_600_000).toISOString()
  const lines = db.seed(
    'online_games',
    Array.from({ length: 500 }, (_, index) => ({ source: 'lichess', url: `https://lichess.org/seeded${index}`, played_at: hour(index), time_class: 'rapid', time_control: '600', result: '1-0', eco: null, opening: null, my_color: 'white', player: 'anna_example', reviewed_at: hour(index), inaccuracies: 0, mistakes: 0, blunders: 0, cards: index === 250 ? 1 : 0 })),
  )
  const due = new Date(Date.UTC(2027, 5, 1))
  const [best, good] = db.seed('cards', [
    card('game', due, { online_game_id: lines[250].id, state: 2, reps: 5, scheduled_days: 90 }),
    card('game', due, { state: 2, reps: 2, scheduled_days: 10 }),
    ...Array.from({ length: 998 }, () => card('game', due)),
  ])
  // Known better than any of them, but not from an online game: these never go.
  const [repertoire, library] = db.seed('cards', [card('repertoire', due, { state: 2, reps: 9, scheduled_days: 300 }), card('game', due, { game_id: crypto.randomUUID(), state: 2, reps: 9, scheduled_days: 300 })])

  const games = [game('analysed', Date.UTC(2026, 11, 12, 12), { analysis: ANALYSIS }), game('ancient1', Date.UTC(2020, 0, 5, 12))]
  await context.route('https://lichess.org/**', (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/x-ndjson' }, body: games.map((item) => JSON.stringify(item)).join('\n') }))

  await page.goto('/settings')
  await expect(page.getByTestId('online-limits')).toContainText('Cards from online games: 1,000 of 1,000.')
  const name = page.getByRole('textbox', { name: 'Lichess username' })
  await name.fill('anna_example')
  await name.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Fetch', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Games fetched' })).toContainText('Games fetched: 2. New: 1. Left out, because only the 500 newest games are kept: 1.')

  // The newest 500 games keep their line: the new one came, the oldest went, the game of 2020 never got one.
  const urls = db.rows('online_games').map((row) => row.url)
  expect(urls).toHaveLength(500)
  expect(urls).toContain('https://lichess.org/analysed')
  expect(urls).not.toContain('https://lichess.org/seeded0')
  expect(urls).not.toContain('https://lichess.org/ancient1')

  // The card of the new game took the place of the card known best; its line counts one card less.
  const ids = db.rows('cards').map((row) => row.id)
  expect(ids).toHaveLength(1002)
  expect(ids).not.toContain(best.id)
  expect(ids).toEqual(expect.arrayContaining([good.id, repertoire.id, library.id]))
  const added = db.rows('online_games').find((row) => row.url === 'https://lichess.org/analysed')!
  expect(db.rows('cards').filter((row) => row.online_game_id === added.id)).toHaveLength(1)
  expect(added.cards).toBe(1)
  expect(db.rows('online_games').find((row) => row.id === lines[250].id)!.cards).toBe(0)
  await expect(page.getByTestId('online-limits')).toContainText('Cards from online games: 1,000 of 1,000.')
})

test('Settings counts only the cards from online games', async ({ page, db }) => {
  const due = new Date()
  db.seed('cards', [card('game', due), card('game', due), card('game', due, { game_id: crypto.randomUUID() }), card('repertoire', due), card('exercise', due)])
  await page.goto('/settings')
  await expect(page.getByTestId('online-limits')).toContainText('Cards from online games: 2 of 1,000.')
})

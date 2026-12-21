import { test as base, expect, type Page } from '@playwright/test'
import { FakeSupabase, SESSION_KEY, session } from './fake-supabase.ts'

/**
 * The `test` every end-to-end test imports: the browser starts signed in, and `db` is the
 * Supabase stand-in, empty until the test seeds it. A request the stand-in cannot answer fails
 * the test. The chess engine does not load unless the test asks for it.
 */
/** What a browser holds that is signed in and has nothing else stored. */
export function signedIn(baseURL: string) {
  return { cookies: [], origins: [{ origin: baseURL, localStorage: [{ name: SESSION_KEY, value: JSON.stringify(session()) }] }] }
}

export const test = base.extend<{ db: FakeSupabase; engine: boolean }>({
  // The engine is kept from loading unless a test asks for it with `test.use({ engine: true })`.
  // It takes every processor core it gets, and a handful of them at once make the other tests time out.
  engine: [false, { option: true }],
  storageState: async ({ baseURL }, provide) => {
    await provide(signedIn(baseURL!))
  },
  db: [
    async ({ context, engine }, provide) => {
      const db = new FakeSupabase()
      await db.attach(context)
      if (!engine) await context.route('**/engine/**', (route) => route.abort())
      await provide(db)
      expect(db.unhandled, 'requests the Supabase stand-in could not answer').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** A review card with a fresh schedule, due at `due`. */
export function card(kind: 'repertoire' | 'exercise' | 'game', due: Date, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind,
    ref_id: crypto.randomUUID(),
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    answer: 'e4',
    lead_fen: null,
    lead_uci: null,
    due: due.toISOString(),
    stability: 0,
    difficulty: 0,
    scheduled_days: 0,
    learning_steps: 0,
    state: 0,
    reps: 0,
    lapses: 0,
    last_review: null,
    ...fields,
  }
}

/**
 * Plays a move on the board by clicking its two squares, e.g. `move(page, 'e2', 'e4')`.
 * `bottom` is the side at the bottom of the board.
 */
export async function move(page: Page, from: string, to: string, bottom: 'white' | 'black' = 'white'): Promise<void> {
  const board = page.locator('cg-board')
  // A click can only land on what is inside the window. A page that goes from one position to
  // the next replaces its board, so finding it is tried again if it vanishes meanwhile.
  let box = null as Awaited<ReturnType<typeof board.boundingBox>>
  await expect(async () => {
    await board.scrollIntoViewIfNeeded({ timeout: 1000 })
    box = await board.boundingBox({ timeout: 1000 })
    expect(box).not.toBeNull()
  }).toPass()
  if (!box) throw new Error('There is no board on the page')
  const click = (square: string) => {
    const file = square.charCodeAt(0) - 'a'.charCodeAt(0)
    const rank = Number(square[1]) - 1
    const column = bottom === 'white' ? file : 7 - file
    const row = bottom === 'white' ? 7 - rank : rank
    return page.mouse.click(box!.x + ((column + 0.5) * box!.width) / 8, box!.y + ((row + 0.5) * box!.height) / 8)
  }
  // A page may show a position a moment before its pieces can be moved. The marks on the squares
  // a piece can go to tell that the board took the first click; until then it is tried again.
  const targets = board.locator('square.move-dest')
  // The board redraws a frame after a move; until then the marks of the move before are still there.
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))')
  await expect(async () => {
    await click(from)
    await expect(targets).not.toHaveCount(0, { timeout: 300 })
  }).toPass()
  await click(to)
}

/**
 * Takes the connection away or gives it back: the Supabase stand-in stops answering and the
 * browser says it is offline. The headless browser keeps `navigator.onLine` true whatever
 * happens, so the value is replaced. The app's own files stay reachable, as they are for an
 * installed app.
 */
export async function setOffline(page: Page, db: FakeSupabase, offline: boolean): Promise<void> {
  db.offline = offline
  await page.evaluate(`{
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => ${!offline} })
    window.dispatchEvent(new Event('${offline ? 'offline' : 'online'}'))
  }`)
}

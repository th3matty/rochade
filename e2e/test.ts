import { test as base, expect } from '@playwright/test'
import { FakeSupabase, SESSION_KEY, session } from './fake-supabase.ts'

/**
 * The `test` every end-to-end test imports: the browser starts signed in, and `db` is the
 * Supabase stand-in, empty until the test seeds it. A request the stand-in cannot answer fails
 * the test.
 */
export const test = base.extend<{ db: FakeSupabase }>({
  storageState: async ({ baseURL }, provide) => {
    await provide({ cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: SESSION_KEY, value: JSON.stringify(session()) }] }] })
  },
  db: [
    async ({ context }, provide) => {
      const db = new FakeSupabase()
      await db.attach(context)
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

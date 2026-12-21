import { useEffect, useSyncExternalStore } from 'react'
import { lessonStorageKey, mergeProgress, readProgress, sameProgress, type LessonProgress } from '@/features/course/lesson'
import { readPlayerNames, storePlayerNames } from '@/features/games/my-color'
import { requireSupabase } from '@/lib/supabase'

/**
 * Player names and lesson progress belong to the account, so they follow a person from one
 * device to the next. The browser keeps a copy that the pages read and write at once; this
 * module brings copy and account together when the app starts and sends every change.
 *
 * Nothing here may stop the app: without a connection, or with a database that does not have
 * the columns yet, the copy in the browser simply stays what it is.
 */

/** The account the copy in this browser belongs to. */
const OWNER_KEY = 'rochade.account'
/** Set while a change of the names has not reached the account. */
const NAMES_UNSENT_KEY = 'rochade.names.unsent'
const NAMES_KEY = 'rochade.names'
const LESSON_PREFIX = lessonStorageKey('')
const SEND_DELAY = 600

let version = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Changes whenever the account brought something new into this browser; a page that shows names or progress reads them again. */
export function useAccountVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}

function warn(what: string, error: unknown): void {
  console.warn(`Account sync: ${what} failed; the copy in this browser stays as it is.`, error)
}

function storedLessonIds(): string[] {
  const ids: string[] = []
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (key?.startsWith(LESSON_PREFIX)) ids.push(key.slice(LESSON_PREFIX.length))
  }
  return ids
}

/**
 * What is in the browser goes to the account that first signs in here. Another account that
 * signs in later starts without it. True when something was removed.
 */
function claim(userId: string): boolean {
  const owner = localStorage.getItem(OWNER_KEY)
  localStorage.setItem(OWNER_KEY, userId)
  if (!owner || owner === userId) return false
  localStorage.removeItem(NAMES_KEY)
  localStorage.removeItem(NAMES_UNSENT_KEY)
  for (const id of storedLessonIds()) localStorage.removeItem(lessonStorageKey(id))
  return true
}

async function sendNames(userId: string): Promise<void> {
  const { error } = await requireSupabase().from('profiles').update({ player_names: readPlayerNames() }).eq('id', userId)
  if (error) throw error
  localStorage.removeItem(NAMES_UNSENT_KEY)
}

/** True when the names in this browser were replaced by those of the account. */
async function syncNames(userId: string): Promise<boolean> {
  const { data, error } = await requireSupabase().from('profiles').select('player_names').eq('id', userId).maybeSingle()
  if (error) throw error
  if (!data) return false
  const account = (data as { player_names: string | null }).player_names ?? ''
  const local = readPlayerNames()
  if (account === local) {
    localStorage.removeItem(NAMES_UNSENT_KEY)
    return false
  }
  // A change made here that never arrived, or names from before the account kept them.
  if (localStorage.getItem(NAMES_UNSENT_KEY) !== null || account === '') {
    await sendNames(userId)
    return false
  }
  storePlayerNames(account)
  return true
}

type ProgressRow = { chapter_id: string; step: number; shown: string[] | null; done: boolean; updated_at: string }

function toRow(userId: string, chapterId: string, progress: LessonProgress) {
  return { user_id: userId, chapter_id: chapterId, step: progress.step, shown: progress.shown, done: progress.done === true, updated_at: progress.at ?? new Date().toISOString() }
}

/** True when progress in this browser was changed by what the account holds. */
async function syncLessons(userId: string): Promise<boolean> {
  const db = requireSupabase()
  const [stored, chapters] = await Promise.all([
    db.from('lesson_progress').select('chapter_id, step, shown, done, updated_at').eq('user_id', userId),
    db.from('chapters').select('id'),
  ])
  if (stored.error) throw stored.error
  if (chapters.error) throw chapters.error
  // Progress on a chapter that no longer exists cannot be stored and is left alone.
  const existing = new Set((chapters.data as { id: string }[]).map((chapter) => chapter.id))
  const account = new Map(
    (stored.data as ProgressRow[]).map((row) => [row.chapter_id, { step: row.step, shown: row.shown ?? [], ...(row.done ? { done: true } : {}), at: row.updated_at } satisfies LessonProgress]),
  )

  let changed = false
  const send: ReturnType<typeof toRow>[] = []
  for (const id of new Set([...account.keys(), ...storedLessonIds()])) {
    const raw = localStorage.getItem(lessonStorageKey(id))
    const local = raw === null ? null : readProgress(raw, Number.MAX_SAFE_INTEGER)
    const remote = account.get(id) ?? null
    const merged = local && remote ? mergeProgress(local, remote) : (local ?? remote)!
    if (!local || !sameProgress(local, merged)) {
      localStorage.setItem(lessonStorageKey(id), JSON.stringify(merged))
      changed = true
    }
    if (existing.has(id) && (!remote || !sameProgress(remote, merged))) send.push(toRow(userId, id, merged))
  }
  if (send.length > 0) {
    const { error } = await db.from('lesson_progress').upsert(send, { onConflict: 'user_id,chapter_id' })
    if (error) throw error
  }
  return changed
}

/** Brings the copy in this browser and the account together. Never throws. */
export async function syncAccount(userId: string): Promise<void> {
  let changed = claim(userId)
  for (const [what, run] of [['player names', syncNames], ['lesson progress', syncLessons]] as const) {
    try {
      changed = (await run(userId)) || changed
    } catch (error) {
      warn(what, error)
    }
  }
  if (changed) {
    version += 1
    for (const listener of listeners) listener()
  }
}

/** Runs the sync when the app starts for an account and whenever the connection comes back. Mount once. */
export function useAccountSync(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return
    const run = () => void syncAccount(userId)
    run()
    window.addEventListener('online', run)
    return () => window.removeEventListener('online', run)
  }, [userId])
}

let namesTimer: ReturnType<typeof setTimeout> | undefined

/** Keeps the names as typed; they are sent to the account a moment after the last keystroke. */
export function savePlayerNames(userId: string | undefined, text: string): void {
  storePlayerNames(text)
  if (!userId) return
  localStorage.setItem(NAMES_UNSENT_KEY, '1')
  clearTimeout(namesTimer)
  namesTimer = setTimeout(() => void sendNames(userId).catch((error: unknown) => warn('sending the player names', error)), SEND_DELAY)
}

/** Keeps where a lesson was left, in this browser at once and in the account. Returns what was stored. */
export function saveLessonProgress(userId: string | undefined, chapterId: string, progress: LessonProgress): LessonProgress {
  const stamped = { ...progress, at: new Date().toISOString() }
  localStorage.setItem(lessonStorageKey(chapterId), JSON.stringify(stamped))
  if (userId) {
    void requireSupabase()
      .from('lesson_progress')
      .upsert(toRow(userId, chapterId, stamped), { onConflict: 'user_id,chapter_id' })
      .then(({ error }) => {
        if (error) warn('sending the lesson progress', error)
      })
  }
  return stamped
}

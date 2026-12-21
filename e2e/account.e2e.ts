import { expect, signedIn, test } from './test.ts'
import { USER } from './fake-supabase.ts'

const CHAPTER_FILE = 'docs/chapter-file.example.json'

test('player names and lesson progress follow the account to a second device', async ({ page, db, browser, baseURL }) => {
  // The first device: the names are typed, a chapter is imported and its lesson read to the end.
  await page.goto('/settings')
  await page.getByRole('textbox', { name: 'Your player names' }).fill('Anna Example, anna_chess')
  await expect.poll(() => db.rows('profiles')[0].player_names).toBe('Anna Example, anna_chess')

  await page.goto('/course')
  await page.getByTestId('chapter-file').setInputFiles(CHAPTER_FILE)
  await page.getByTestId('chapter').getByRole('link', { name: 'Lesson' }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Skip the clock and show the line' }).click()
  await expect(page.getByText('This is the end of the lesson.')).toBeVisible()
  const [chapter] = db.rows('chapters')
  const [diagram] = db.rows('exercises').filter((exercise) => exercise.kind === 'lesson')
  await expect
    .poll(() => db.rows('lesson_progress').map((row) => [row.user_id, row.chapter_id, row.step, row.shown, row.done]))
    .toEqual([[USER.id, chapter.id, 1, [diagram.id], true]])

  // A second device: signed in to the same account, with nothing else in the browser.
  const second = await browser.newContext({ storageState: signedIn(baseURL!), baseURL, locale: 'en-US', serviceWorkers: 'block' })
  await db.attach(second)
  const other = await second.newPage()

  // Today knows the lesson is read and asks for the test.
  await other.goto('/')
  await expect(other.getByTestId('book-current').getByRole('link', { name: 'Take the test' })).toBeVisible()

  await other.goto('/settings')
  await expect(other.getByRole('textbox', { name: 'Your player names' })).toHaveValue('Anna Example, anna_chess')

  // The lesson opens where it was left, with the line shown.
  await other.goto(`/course/${chapter.id}/lesson`)
  await expect(other.getByTestId('lesson-step')).toHaveText('Step 2 of 2')
  await expect(other.getByTestId('lesson-diagram').getByRole('button', { name: 'Ra8#' })).toBeVisible()

  // Going back on the second device is where the first finds the lesson next time.
  await other.getByRole('button', { name: 'Back', exact: true }).click()
  await expect.poll(() => db.rows('lesson_progress')[0].step).toBe(0)
  await page.reload()
  await expect(page.getByTestId('lesson-step')).toHaveText('Step 1 of 2')
  expect(db.rows('lesson_progress')).toHaveLength(1)
  expect(db.rows('lesson_progress')[0].done).toBe(true)
  await second.close()
})

test('names and progress from before the account kept them are carried over', async ({ page, db }) => {
  const [course] = db.seed('courses', [{ key: 'example', title: 'Example course' }])
  const [chapter] = db.seed('chapters', [{ course_id: course.id, number: 1, title: 'Forks', area: 'tactics', page_from: 7, page_to: 16, max_points: 1, excellent: 1, good: 1, pass_mark: 1, lesson: [] }])
  db.seed('exercises', [
    { chapter_id: chapter.id, kind: 'lesson', verified: true, stars: null },
    { chapter_id: chapter.id, kind: 'test', verified: true, stars: 1 },
  ])
  // What an earlier version of the app left in the browser, including progress on a chapter that is gone.
  await page.addInitScript(`
    if (!localStorage.getItem('rochade.account')) {
      localStorage.setItem('rochade.names', 'Anna Example')
      localStorage.setItem('rochade.lesson.${chapter.id}', '{"step":3,"shown":["x"],"done":true}')
      localStorage.setItem('rochade.lesson.00000000-0000-4000-8000-00000000dead', '{"step":1,"shown":[]}')
    }
  `)

  await page.goto('/')
  await expect(page.getByTestId('book-current').getByRole('link', { name: 'Take the test' })).toBeVisible()
  await expect.poll(() => db.rows('profiles')[0].player_names).toBe('Anna Example')
  await expect.poll(() => db.rows('lesson_progress').map((row) => [row.chapter_id, row.step, row.shown, row.done])).toEqual([[chapter.id, 3, ['x'], true]])
})

test('another account that signs in on the same browser does not inherit what is stored there', async ({ page, db }) => {
  await page.addInitScript(`
    if (!localStorage.getItem('rochade.account')) {
      localStorage.setItem('rochade.account', 'somebody-else')
      localStorage.setItem('rochade.names', 'Somebody Else')
    }
  `)
  await page.goto('/settings')
  await expect(page.getByRole('textbox', { name: 'Your player names' })).toHaveValue('')
  expect(db.rows('profiles')[0].player_names).toBe('')
})

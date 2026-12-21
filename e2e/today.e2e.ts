import { card, expect, test } from './test.ts'
import { USER } from './fake-supabase.ts'

const HOUR = 3_600_000

test('Today shows the cards that are due and the next step in the book', async ({ page, db }) => {
  const now = Date.now()
  db.seed('cards', [
    card('repertoire', new Date(now - 2 * HOUR)),
    card('exercise', new Date(now - HOUR)),
    card('game', new Date(now + 30 * 24 * HOUR)),
  ])
  const [course] = db.seed('courses', [{ key: 'example', title: 'Example course' }])
  const [chapter] = db.seed('chapters', [
    { course_id: course.id, number: 1, title: 'Forks', area: 'tactics', page_from: 7, page_to: 16, max_points: 4, excellent: 4, good: 3, pass_mark: 2 },
  ])
  db.seed('exercises', [
    { chapter_id: chapter.id, kind: 'lesson', verified: true, stars: null },
    { chapter_id: chapter.id, kind: 'test', verified: true, stars: 1 },
    { chapter_id: chapter.id, kind: 'test', verified: true, stars: 2 },
  ])

  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.getByText(`Signed in as ${USER.email}`)).toBeVisible()

  const due = page.getByTestId('due')
  await expect(due).toContainText('2 cards are due.')
  await expect(due).toContainText('1 repertoire move')
  await expect(due).toContainText('1 book exercise')
  await expect(due).not.toContainText('mistake')
  await expect(due.getByRole('link', { name: 'Train' })).toBeVisible()

  const plan = page.getByTestId('book-plan')
  await expect(plan).toContainText('Example course')
  await expect(plan).toContainText('0 of 1 chapters passed')
  await expect(plan.getByTestId('book-current')).toContainText('Forks')
  await expect(plan.getByRole('link', { name: 'Read the lesson' })).toBeVisible()

  // Nothing may stick out sideways, least of all in the narrow window.
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('an empty account is told that nothing is due and no book is imported', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('due')).toContainText('Nothing is due right now.')
  await expect(page.getByTestId('book-empty')).toContainText('No book course has been imported yet.')
})

test.describe('without a session', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('the app sends the visitor to the login page', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
  })
})

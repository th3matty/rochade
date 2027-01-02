import { expect, move, test } from './test.ts'

/** The example from the documentation of the chapter file format: one lesson diagram and three exercises worth four points. */
const CHAPTER_FILE = 'docs/chapter-file.example.json'

const fits = 'document.documentElement.scrollWidth <= document.documentElement.clientWidth'

test('a chapter is imported, its lesson read and its test taken', async ({ page, db }) => {
  await page.goto('/course')
  await expect(page.getByTestId('course-empty')).toBeVisible()

  await page.getByTestId('chapter-file').setInputFiles(CHAPTER_FILE)
  await expect(page.getByTestId('import-outcome')).toContainText('Chapter 1, "Mate on the back rank", is imported: 1 diagram · 3 exercises')
  expect(db.rows('exercises').map((exercise) => `${exercise.kind} ${exercise.label}`).sort()).toEqual(['lesson 1-1', 'test 1-1', 'test 1-2', 'test 1-3'])

  const chapter = page.getByTestId('chapter')
  await expect(chapter).toContainText('Mate on the back rank')
  await expect(chapter).toContainText('1 diagram')
  await expect(chapter).toContainText('3 exercises')
  expect(await page.evaluate(fits)).toBe(true)

  // The lesson: the notes first, then the diagram, whose line stays hidden until it is asked for.
  await chapter.getByRole('link', { name: 'Lesson' }).click()
  await expect(page.getByRole('heading', { name: 'Chapter 1: Mate on the back rank' })).toBeVisible()
  await expect(page.getByTestId('lesson-step')).toHaveText('Step 1 of 2')
  await expect(page.getByTestId('lesson-notes')).toContainText('a king behind its own pawns has no flight square')
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  await expect(page.getByTestId('lesson-step')).toHaveText('Step 2 of 2')
  const diagram = page.getByTestId('lesson-diagram')
  await expect(diagram).toContainText('Diagram 1-1')
  await expect(diagram).toContainText('White to move')
  await expect(page.getByTestId('lesson-question')).toHaveText('What does the open a-file offer?')
  await expect(diagram.getByRole('timer')).toBeVisible()
  await expect(diagram.getByRole('button', { name: 'Ra8#' })).toHaveCount(0)
  await diagram.getByRole('button', { name: 'Skip the clock and show the line' }).click()
  // The line is walked with the buttons under the board, which is all a phone has, or by picking a move.
  await page.getByRole('button', { name: 'Next move' }).click()
  await expect(diagram.locator('[aria-current="step"]')).toHaveText('Ra8#')
  await expect(page.getByRole('button', { name: 'Next move' })).toBeDisabled()
  await page.getByRole('button', { name: 'Previous move' }).click()
  await expect(diagram.locator('[aria-current="step"]')).toHaveCount(0)
  await diagram.getByRole('button', { name: 'Ra8#' }).click()
  await expect(diagram.locator('[aria-current="step"]')).toHaveText('Ra8#')
  await expect(diagram).toContainText('The pawns shut their own king in.')
  await expect(page.getByText('This is the end of the lesson.')).toBeVisible()
  expect(await page.evaluate(fits)).toBe(true)

  // A move of one's own beside the book's line: both get a colour, and a legend under the board names them.
  const legend = page.getByTestId('lesson-legend')
  await expect(legend).toHaveCount(0)
  await expect(diagram.getByRole('button', { name: 'Ra8#' })).not.toHaveAttribute('data-tone')
  await page.getByRole('button', { name: 'Previous move' }).click()
  await move(page, 'a1', 'a7')
  await move(page, 'h7', 'h6')
  await expect(legend.getByRole('listitem')).toHaveText(['Book line', 'Your line'])
  await expect(legend.locator('[aria-current="true"]')).toHaveText('Your line')
  await expect(diagram.getByRole('button', { name: 'Ra8#' })).toHaveAttribute('data-tone', 'book')
  await expect(diagram.getByRole('button', { name: 'Ra7' })).toHaveAttribute('data-tone', 'own')
  await expect(diagram.getByRole('button', { name: 'h6' })).toHaveAttribute('data-tone', 'own')
  // The move that led to the position is drawn on the board in the colour of its line.
  await expect(page.locator('cg-container svg.cg-shapes g line')).toHaveCount(1)
  await diagram.getByRole('button', { name: 'Ra8#' }).click()
  await expect(legend.locator('[aria-current="true"]')).toHaveText('Book line')
  expect(await page.evaluate(fits)).toBe(true)

  // The test: two exercises solved, the third answered with the move that only wins a pawn.
  await page.getByRole('link', { name: 'Book' }).first().click()
  await page.getByTestId('chapter').getByRole('link', { name: 'Test' }).click()
  await expect(page.getByRole('heading', { name: 'Chapter 1: test' })).toBeVisible()
  const progress = page.getByTestId('test-progress')
  const solve = page.getByTestId('test-solve')
  const award = page.getByTestId('test-award')

  await expect(progress).toHaveText('0 of 3 answered')
  await expect(solve).toContainText('Exercise 1-1')
  await expect(solve).toContainText('This position has not been compared with the book yet.')
  await move(page, 'd1', 'd8')
  await expect(solve.locator('[aria-current="step"]')).toHaveText('Rd8#')
  await page.getByRole('button', { name: 'First move' }).click()
  await expect(solve.locator('[aria-current="step"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Last move' }).click()
  await expect(solve.locator('[aria-current="step"]')).toHaveText('Rd8#')
  await solve.getByRole('button', { name: 'Submit answer' }).click()
  await expect(award).toContainText('Comparing your main line with the solution gives 1 of 1.')
  expect(await page.evaluate(fits)).toBe(true)
  await award.getByRole('button', { name: 'Save and continue' }).click()

  await expect(progress).toHaveText('1 of 3 answered')
  await expect(solve).toContainText('Exercise 1-2')
  await expect(solve).toContainText('Black to move')
  await move(page, 'd8', 'd1', 'black')
  await solve.getByRole('button', { name: 'Submit answer' }).click()
  await expect(award).toContainText('gives 1 of 1.')
  await award.getByRole('button', { name: 'Save and continue' }).click()

  await expect(progress).toHaveText('2 of 3 answered')
  await expect(solve).toContainText('Exercise 1-3')
  // Only a position that was compared with the book can become a review card; the importer ticks this one.
  await solve.getByRole('checkbox', { name: 'Checked against the book' }).click()
  await expect(solve.getByRole('checkbox', { name: 'Checked against the book' })).toBeChecked()
  await expect(solve).not.toContainText('This position has not been compared with the book yet.')
  await move(page, 'c4', 'f7')
  await solve.getByRole('button', { name: 'Submit answer' }).click()
  await expect(award).toContainText('gives 0 of 2.')
  await award.getByRole('button', { name: 'Save and continue' }).click()

  // Two of four points is the pass mark of the example. Of the missed exercises only a checked one goes to the review queue.
  const summary = page.getByTestId('test-summary')
  await expect(summary).toContainText('You scored 2 of 4 points.')
  await expect(summary).toContainText('Passed')
  await expect(summary).toContainText('1 missed exercise is in your review queue.')
  expect(await page.evaluate(fits)).toBe(true)
  expect(db.rows('attempts').map((attempt) => attempt.points)).toEqual([1, 1, 0])
  await expect.poll(() => db.rows('cards').map((card) => [card.kind, card.answer])).toEqual([['exercise', 'Qxf7#']])

  // An answered exercise shows the answer beside the solution.
  await page.getByRole('navigation', { name: 'Exercises' }).getByRole('button', { name: '1-3' }).click()
  await expect(page.getByTestId('test-result')).toContainText('0 of 2 points')
  await expect(page.getByTestId('test-answer')).toContainText('Bxf7+')
  await expect(page.getByTestId('test-solution')).toContainText('Qxf7#')
  await page.getByRole('button', { name: 'Next move' }).click()
  await expect(page.getByTestId('test-solution').locator('[aria-current="step"]')).toHaveText('Qxf7#')
  await page.getByTestId('test-answer').getByRole('button', { name: 'Bxf7+' }).click()
  await page.getByRole('button', { name: 'Previous move' }).click()
  await expect(page.getByTestId('test-compare').locator('[aria-current="step"]')).toHaveCount(0)
  expect(await page.evaluate(fits)).toBe(true)

  // The result shows on the course map and on Today, where the missed exercise is due.
  await page.getByRole('link', { name: 'Book' }).first().click()
  await expect(page.getByTestId('chapter-result')).toHaveText('2 of 4 points · Passed')
  await page.goto('/')
  await expect(page.getByTestId('book-plan')).toContainText('1 of 1 chapters passed')
  await expect(page.getByTestId('due')).toContainText('1 book exercise')
})

test('a chapter file with a mistake is refused and says why', async ({ page, db }) => {
  await page.goto('/course')
  await page.getByTestId('chapter-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{ "format": 1, ') })
  await expect(page.getByTestId('import-problems')).toContainText('The file is not valid JSON.')
  expect(db.rows('chapters')).toHaveLength(0)
})

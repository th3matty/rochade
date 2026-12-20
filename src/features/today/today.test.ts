import { describe, expect, it } from 'vitest'
import type { CourseMap } from '@/features/course/course-map'
import type { ChapterResult } from '@/features/course/score'
import { coursePlan } from './today'

type Item = CourseMap['chapters'][number]

function item(number: number, result: Partial<ChapterResult> = {}, content: Partial<Item['content']> = {}): Item {
  return {
    chapter: { id: `c${number}`, course_id: 'k', number, title: `Chapter ${number}`, area: 'tactics', page_from: null, page_to: null, max_points: 16, excellent: 14, good: 12, pass_mark: 9 },
    content: { lesson: 3, test: 12, unverified: 0, ...content },
    result: { finished: null, open: null, total: 12, ...result },
  }
}

const course = { id: 'k', user_id: 'u', key: 'book', title: 'Book' }
const plan = (chapters: Item[], read: string[] = []) => coursePlan({ course, chapters }, (id) => read.includes(id))
const passed = { finished: { points: 12, max: 16, grade: 'good' as const } }
const failed = { finished: { points: 5, max: 16, grade: 'fail' as const } }

describe('coursePlan', () => {
  it('starts a fresh course with the lesson of the first chapter', () => {
    expect(plan([item(1), item(2)])).toMatchObject({ total: 2, passed: 0, repeats: [], current: { chapter: { id: 'c1' }, step: 'lesson', answered: 0, exercises: 12 } })
  })

  it('moves on to the test once the lesson is read, and for a chapter without a lesson', () => {
    expect(plan([item(1)], ['c1']).current?.step).toBe('test')
    expect(plan([item(1, {}, { lesson: 0 })]).current?.step).toBe('test')
  })

  it('goes on with a test that is under way, whatever the lesson says', () => {
    expect(plan([item(1, { open: 5 })]).current).toMatchObject({ step: 'continueTest', answered: 5 })
  })

  it('takes the first chapter without a finished test as the current one', () => {
    expect(plan([item(1, passed), item(2, failed), item(3), item(4)]).current?.chapter.id).toBe('c3')
  })

  it('counts passed chapters and lists failed ones for a repeat', () => {
    const result = plan([item(1, passed), item(2, failed), item(3, { finished: { points: 3, max: 3, grade: null } })])
    expect(result).toMatchObject({ total: 3, passed: 2, current: null })
    expect(result.repeats.map((chapter) => chapter.id)).toEqual(['c2'])
  })

  it('leaves out chapters that have no test positions', () => {
    expect(plan([item(1, {}, { test: 0 }), item(2)])).toMatchObject({ total: 1, current: { chapter: { id: 'c2' } } })
  })

  it('has nothing current in an empty course', () => {
    expect(plan([])).toMatchObject({ total: 0, passed: 0, current: null, repeats: [] })
  })
})

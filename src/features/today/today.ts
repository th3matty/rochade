import type { Chapter, Course, CourseMap } from '@/features/course/course-map'

/** Pure logic of the Today page: what the book asks for next. */

/** What to do next in a chapter: read the lesson, take the test, or go on with a test under way. */
export type NextStep = 'lesson' | 'test' | 'continueTest'

export type CoursePlan = {
  course: Course
  /** Chapters with a test, and how many of them are passed. */
  total: number
  passed: number
  /** The first chapter in book order that has no finished test yet; null when every chapter has one. */
  current: { chapter: Chapter; step: NextStep; answered: number; exercises: number } | null
  /** Chapters whose last finished test was below the pass mark, in book order. */
  repeats: Chapter[]
}

/**
 * The plan for one course. A chapter counts as passed when its last finished test reached the
 * pass mark, or when it has no pass mark to measure against. `lessonRead` says whether the
 * lesson of a chapter has been read to its end.
 */
export function coursePlan(map: CourseMap, lessonRead: (chapterId: string) => boolean): CoursePlan {
  const tested = map.chapters.filter((item) => item.content.test > 0)
  const repeats = tested.filter((item) => item.result.finished?.grade === 'fail').map((item) => item.chapter)
  const passed = tested.filter((item) => item.result.finished && item.result.finished.grade !== 'fail').length
  const next = tested.find((item) => !item.result.finished)
  let current: CoursePlan['current'] = null
  if (next) {
    const answered = next.result.open ?? 0
    const step: NextStep = answered > 0 ? 'continueTest' : next.content.lesson > 0 && !lessonRead(next.chapter.id) ? 'lesson' : 'test'
    current = { chapter: next.chapter, step, answered, exercises: next.result.total }
  }
  return { course: map.course, total: tested.length, passed, current, repeats }
}

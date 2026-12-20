import { chapterResult, type ChapterResult } from './score'
import type { Attempt } from './test-mode'

/** Pure logic of the course map: the areas a chapter can belong to and what a chapter holds. */

export const AREAS = ['tactics', 'positional', 'strategy', 'calculation', 'opening', 'endgame'] as const
export type Area = (typeof AREAS)[number]

/** `user_id` is the account that imported the course; only that account can change it. */
export type Course = { id: string; user_id: string; key: string; title: string }

export type Chapter = {
  id: string
  course_id: string
  number: number
  title: string
  area: Area | null
  page_from: number | null
  page_to: number | null
  max_points: number | null
  excellent: number | null
  good: number | null
  pass_mark: number | null
}

export type ExerciseKind = 'lesson' | 'test'
export type ExerciseInfo = { id: string; chapter_id: string; kind: ExerciseKind; verified: boolean; stars: number | null }

/** How many lesson diagrams and test positions a chapter has, and how many still await checking. */
export type ChapterContent = { lesson: number; test: number; unverified: number }

const EMPTY: ChapterContent = { lesson: 0, test: 0, unverified: 0 }

export function contentByChapter(exercises: ExerciseInfo[]): Map<string, ChapterContent> {
  const byChapter = new Map<string, ChapterContent>()
  for (const exercise of exercises) {
    const content = byChapter.get(exercise.chapter_id) ?? { ...EMPTY }
    content[exercise.kind] += 1
    if (!exercise.verified) content.unverified += 1
    byChapter.set(exercise.chapter_id, content)
  }
  return byChapter
}

function groupBy<Item, Key>(items: Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>()
  for (const item of items) {
    const group = groups.get(keyOf(item))
    if (group) group.push(item)
    else groups.set(keyOf(item), [item])
  }
  return groups
}

export type CourseMap = { course: Course; chapters: { chapter: Chapter; content: ChapterContent; result: ChapterResult }[] }

/** Every course with its chapters in book order; a course without chapters is still listed. */
export function buildCourseMaps(courses: Course[], chapters: Chapter[], exercises: ExerciseInfo[], attempts: Attempt[] = []): CourseMap[] {
  const content = contentByChapter(exercises)
  const tests = groupBy(exercises.filter((exercise) => exercise.kind === 'test'), (exercise) => exercise.chapter_id)
  const chapterOf = new Map(exercises.map((exercise) => [exercise.id, exercise.chapter_id]))
  const tried = groupBy(attempts, (attempt) => chapterOf.get(attempt.exercise_id))
  return courses.map((course) => ({
    course,
    chapters: chapters
      .filter((chapter) => chapter.course_id === course.id)
      .sort((a, b) => a.number - b.number)
      .map((chapter) => ({
        chapter,
        content: content.get(chapter.id) ?? { ...EMPTY },
        result: chapterResult(chapter, tests.get(chapter.id) ?? [], tried.get(chapter.id) ?? []),
      })),
  }))
}

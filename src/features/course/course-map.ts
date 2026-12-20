/** Pure logic of the course map: the areas a chapter can belong to and what a chapter holds. */

export const AREAS = ['tactics', 'positional', 'strategy', 'calculation', 'opening', 'endgame'] as const
export type Area = (typeof AREAS)[number]

export type Course = { id: string; key: string; title: string }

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
export type ExerciseInfo = { id: string; chapter_id: string; kind: ExerciseKind; verified: boolean }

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

export type CourseMap = { course: Course; chapters: { chapter: Chapter; content: ChapterContent }[] }

/** Every course with its chapters in book order; a course without chapters is still listed. */
export function buildCourseMaps(courses: Course[], chapters: Chapter[], exercises: ExerciseInfo[]): CourseMap[] {
  const content = contentByChapter(exercises)
  return courses.map((course) => ({
    course,
    chapters: chapters
      .filter((chapter) => chapter.course_id === course.id)
      .sort((a, b) => a.number - b.number)
      .map((chapter) => ({ chapter, content: content.get(chapter.id) ?? { ...EMPTY } })),
  }))
}

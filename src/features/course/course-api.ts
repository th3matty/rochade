import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import { readChapterFile, type ChapterImport, type ChapterProblem, type ChapterWarning, type LessonSection } from './chapter-file'
import type { LessonDiagram } from './lesson'
import { insertCards } from '@/features/training/cards-api'
import type { Attempt, ExerciseCard, TestExercise } from './test-mode'
import { buildCourseMaps, type Chapter, type Course, type CourseMap, type ExerciseInfo } from './course-map'

/** The courses, chapters and exercises tables: the course map and the import of chapter files. */

const CHAPTER_COLUMNS = 'id, course_id, number, title, area, page_from, page_to, max_points, excellent, good, pass_mark'
// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000

async function listCourses(): Promise<Course[]> {
  const { data, error } = await requireSupabase().from('courses').select('id, user_id, key, title').order('created_at')
  if (error) throw error
  return data as Course[]
}

async function listChapters(): Promise<Chapter[]> {
  const { data, error } = await requireSupabase().from('chapters').select(CHAPTER_COLUMNS).order('number')
  if (error) throw error
  return data as Chapter[]
}

async function listExerciseInfo(): Promise<ExerciseInfo[]> {
  const rows: ExerciseInfo[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('exercises')
      .select('id, chapter_id, kind, verified, stars')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as ExerciseInfo[]))
    if (data.length < PAGE) return rows
  }
}

async function currentUserId(): Promise<string> {
  const { data, error } = await requireSupabase().auth.getSession()
  if (error) throw error
  if (!data.session) throw new Error('Not signed in')
  return data.session.user.id
}

/** Whether the signed-in account is the one that imported the course. */
async function ownsCourse(courseId: string): Promise<boolean> {
  const [userId, course] = await Promise.all([currentUserId(), requireSupabase().from('courses').select('user_id').eq('id', courseId).maybeSingle()])
  if (course.error) throw course.error
  return course.data?.user_id === userId
}

const ATTEMPT_COLUMNS = 'id, exercise_id, moves, points, seconds, created_at'

/** Every attempt, or those on the given exercises, oldest first. */
async function listAttempts(exerciseIds?: string[]): Promise<Attempt[]> {
  const rows: Attempt[] = []
  if (exerciseIds?.length === 0) return rows
  for (let from = 0; ; from += PAGE) {
    let query = requireSupabase().from('attempts').select(ATTEMPT_COLUMNS)
    if (exerciseIds) query = query.in('exercise_id', exerciseIds)
    const { data, error } = await query.order('created_at').order('id').range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as Attempt[]))
    if (data.length < PAGE) return rows
  }
}

async function loadCourseMaps(): Promise<CourseMap[]> {
  const [courses, chapters, exercises, attempts] = await Promise.all([listCourses(), listChapters(), listExerciseInfo(), listAttempts()])
  return buildCourseMaps(courses, chapters, exercises, attempts)
}

export function useCourseMaps() {
  return useQuery({ queryKey: ['courses', 'map'], queryFn: loadCourseMaps })
}

export type ChapterImportOutcome =
  | { ok: false; problems: ChapterProblem[] }
  | { ok: true; number: number; title: string; diagrams: number; exercises: number; removed: number; warnings: ChapterWarning[] }

/**
 * Stores a chapter that was read from a file. A chapter that is already there is updated in place:
 * positions keep their id, and with it their attempts and review cards. Positions the file no
 * longer has are removed. Returns how many were removed.
 */
async function storeChapter({ course, chapter, positions }: ChapterImport): Promise<number> {
  const db = requireSupabase()
  const userId = await currentUserId()

  // Courses of other accounts are readable too; an import only ever writes to one's own.
  const foundCourse = await db.from('courses').select('id').eq('key', course.key).eq('user_id', userId).maybeSingle()
  if (foundCourse.error) throw foundCourse.error
  let courseId = foundCourse.data?.id as string | undefined
  if (courseId) {
    const { error } = await db.from('courses').update({ title: course.title }).eq('id', courseId)
    if (error) throw error
  } else {
    const { data, error } = await db.from('courses').insert(course).select('id').single()
    if (error) throw error
    courseId = data.id as string
  }

  const foundChapter = await db.from('chapters').select('id').eq('course_id', courseId).eq('number', chapter.number).maybeSingle()
  if (foundChapter.error) throw foundChapter.error
  let chapterId = foundChapter.data?.id as string | undefined
  if (chapterId) {
    const { error } = await db.from('chapters').update(chapter).eq('id', chapterId)
    if (error) throw error
  } else {
    const { data, error } = await db.from('chapters').insert({ course_id: courseId, ...chapter }).select('id').single()
    if (error) throw error
    chapterId = data.id as string
  }

  const stored = await db.from('exercises').select('id, kind, label, verified').eq('chapter_id', chapterId)
  if (stored.error) throw stored.error
  const before = new Map((stored.data as { id: string; kind: string; label: string; verified: boolean }[]).map((row) => [`${row.kind} ${row.label}`, row]))

  if (positions.length > 0) {
    const rows = positions.map((position) => ({
      chapter_id: chapterId,
      ...position,
      // A file that does not say whether a position was checked leaves the stored answer alone.
      verified: position.verified ?? before.get(`${position.kind} ${position.label}`)?.verified ?? false,
    }))
    const { error } = await db.from('exercises').upsert(rows, { onConflict: 'chapter_id,kind,label' })
    if (error) throw error
  }

  const kept = new Set(positions.map((position) => `${position.kind} ${position.label}`))
  const gone = [...before].filter(([key]) => !kept.has(key)).map(([, row]) => row.id)
  if (gone.length > 0) {
    const { error } = await db.from('exercises').delete().in('id', gone)
    if (error) throw error
  }
  return gone.length
}

export type ChapterFileOutcome = { name: string; outcome: ChapterImportOutcome | { ok: false; failed: string } }

/** Reads chapter files one after the other and stores every chapter that has no problems. */
export function useImportChapters() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (files: { name: string; text: string }[]): Promise<ChapterFileOutcome[]> => {
      const outcomes: ChapterFileOutcome[] = []
      for (const { name, text } of files) {
        const read = readChapterFile(text)
        if (!read.ok) {
          outcomes.push({ name, outcome: read })
          continue
        }
        try {
          const removed = await storeChapter(read.chapter)
          const diagrams = read.chapter.positions.filter((position) => position.kind === 'lesson').length
          outcomes.push({
            name,
            outcome: {
              ok: true,
              number: read.chapter.chapter.number,
              title: read.chapter.chapter.title,
              diagrams,
              exercises: read.chapter.positions.length - diagrams,
              removed,
              warnings: read.warnings,
            },
          })
        } catch (error) {
          // One chapter that cannot be stored does not stop the others.
          outcomes.push({ name, outcome: { ok: false, failed: error instanceof Error ? error.message : String(error) } })
        }
      }
      return outcomes
    },
    // Also after a failure: part of a chapter may have been stored.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['courses'] }),
  })
}

/** `owned`: the signed-in account imported this course and may mark positions as checked. */
export type ChapterLesson = { chapter: Chapter & { lesson: LessonSection[] }; diagrams: LessonDiagram[]; owned: boolean }

async function loadLesson(chapterId: string): Promise<ChapterLesson | null> {
  const db = requireSupabase()
  const [chapter, diagrams] = await Promise.all([
    db.from('chapters').select(`${CHAPTER_COLUMNS}, lesson`).eq('id', chapterId).maybeSingle(),
    db.from('exercises').select('id, label, sort, fen, solution_pgn, page, verified').eq('chapter_id', chapterId).eq('kind', 'lesson').order('sort'),
  ])
  if (chapter.error) throw chapter.error
  if (diagrams.error) throw diagrams.error
  if (!chapter.data) return null
  const lesson = chapter.data as ChapterLesson['chapter']
  return { chapter: lesson, diagrams: diagrams.data as LessonDiagram[], owned: await ownsCourse(lesson.course_id) }
}

/** A chapter with its lesson sections and lesson diagrams. Null data when the chapter does not exist. */
export function useChapterLesson(chapterId: string) {
  return useQuery({ queryKey: ['courses', 'lesson', chapterId], queryFn: () => loadLesson(chapterId) })
}

/** Records whether a lesson diagram has been compared with the book; the page shows the change at once. */
export function useSetDiagramVerified(chapterId: string) {
  const queryClient = useQueryClient()
  const key = ['courses', 'lesson', chapterId]
  return useMutation({
    mutationFn: async ({ id, verified }: { id: string; verified: boolean }) => {
      const { error } = await requireSupabase().from('exercises').update({ verified }).eq('id', id)
      if (error) throw error
    },
    onMutate: ({ id, verified }) => {
      const before = queryClient.getQueryData<ChapterLesson | null>(key)
      queryClient.setQueryData<ChapterLesson | null>(key, (lesson) =>
        lesson ? { ...lesson, diagrams: lesson.diagrams.map((diagram) => (diagram.id === id ? { ...diagram, verified } : diagram)) } : lesson,
      )
      return { before }
    },
    onError: (_error, _input, context) => queryClient.setQueryData(key, context?.before),
    // The course map counts the positions still to check.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['courses', 'map'] }),
  })
}

export type ChapterTest = { chapter: Chapter; exercises: TestExercise[]; attempts: Attempt[]; owned: boolean }

async function loadTest(chapterId: string): Promise<ChapterTest | null> {
  const db = requireSupabase()
  const [chapter, exercises] = await Promise.all([
    db.from('chapters').select(CHAPTER_COLUMNS).eq('id', chapterId).maybeSingle(),
    db.from('exercises').select('id, label, sort, fen, stars, solution_pgn, page, verified').eq('chapter_id', chapterId).eq('kind', 'test').order('sort'),
  ])
  if (chapter.error) throw chapter.error
  if (exercises.error) throw exercises.error
  if (!chapter.data) return null
  const list = exercises.data as TestExercise[]
  const attempts = await listAttempts(list.map((exercise) => exercise.id))
  const found = chapter.data as Chapter
  return { chapter: found, exercises: list, attempts, owned: await ownsCourse(found.course_id) }
}

/** A chapter with its test positions and every attempt on them. Null data when the chapter does not exist. */
export function useChapterTest(chapterId: string) {
  return useQuery({ queryKey: ['courses', 'test', chapterId], queryFn: () => loadTest(chapterId) })
}

/** Saves one answer of a test. Attempts are a history: they are only ever added. */
export function useSaveAttempt(chapterId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { exercise_id: string; moves: string; points: number; seconds: number }) => {
      const { data, error } = await requireSupabase().from('attempts').insert(input).select(ATTEMPT_COLUMNS).single()
      if (error) throw error
      return data as Attempt
    },
    onSuccess: (attempt) => {
      queryClient.setQueryData<ChapterTest | null>(['courses', 'test', chapterId], (test) => (test ? { ...test, attempts: [...test.attempts, attempt] } : test))
      // The course map shows the chapter's result.
      void queryClient.invalidateQueries({ queryKey: ['courses', 'map'] })
    },
  })
}

/** Records whether a test position has been compared with the book; the page shows the change at once. */
export function useSetExerciseVerified(chapterId: string) {
  const queryClient = useQueryClient()
  const key = ['courses', 'test', chapterId]
  return useMutation({
    mutationFn: async ({ id, verified }: { id: string; verified: boolean }) => {
      const { error } = await requireSupabase().from('exercises').update({ verified }).eq('id', id)
      if (error) throw error
    },
    onMutate: ({ id, verified }) => {
      const before = queryClient.getQueryData<ChapterTest | null>(key)
      queryClient.setQueryData<ChapterTest | null>(key, (test) =>
        test ? { ...test, exercises: test.exercises.map((exercise) => (exercise.id === id ? { ...exercise, verified } : exercise)) } : test,
      )
      return { before }
    },
    onError: (_error, _input, context) => queryClient.setQueryData(key, context?.before),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['courses', 'map'] }),
  })
}

/** Puts the missed exercises into the review queue. Cards that exist already keep their schedule. */
export function useAddExerciseCards() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (cards: ExerciseCard[]) => insertCards('exercise', cards),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cards'] }),
  })
}

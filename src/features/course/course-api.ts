import { useQuery } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import { buildCourseMaps, type Chapter, type Course, type CourseMap, type ExerciseInfo } from './course-map'

/** The courses, chapters and exercises tables, as far as the course map needs them. */

const CHAPTER_COLUMNS = 'id, course_id, number, title, area, page_from, page_to, max_points, excellent, good, pass_mark'
// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000

async function listCourses(): Promise<Course[]> {
  const { data, error } = await requireSupabase().from('courses').select('id, key, title').order('created_at')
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
      .select('id, chapter_id, kind, verified')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as ExerciseInfo[]))
    if (data.length < PAGE) return rows
  }
}

async function loadCourseMaps(): Promise<CourseMap[]> {
  const [courses, chapters, exercises] = await Promise.all([listCourses(), listChapters(), listExerciseInfo()])
  return buildCourseMaps(courses, chapters, exercises)
}

export function useCourseMaps() {
  return useQuery({ queryKey: ['courses', 'map'], queryFn: loadCourseMaps })
}

import { describe, expect, it } from 'vitest'
import { buildCourseMaps, contentByChapter, type Chapter, type ExerciseInfo } from './course-map'

function chapter(id: string, course_id: string, number: number): Chapter {
  return { id, course_id, number, title: `Chapter ${number}`, area: 'tactics', page_from: null, page_to: null, max_points: null, excellent: null, good: null, pass_mark: null }
}

function exercise(id: string, chapter_id: string, kind: ExerciseInfo['kind'], verified: boolean): ExerciseInfo {
  return { id, chapter_id, kind, verified, stars: kind === 'test' ? 1 : null }
}

describe('contentByChapter', () => {
  it('counts lesson diagrams, test positions and unchecked positions per chapter', () => {
    const content = contentByChapter([
      exercise('a', 'c1', 'lesson', true),
      exercise('b', 'c1', 'test', false),
      exercise('c', 'c1', 'test', true),
      exercise('d', 'c2', 'lesson', false),
    ])
    expect(content.get('c1')).toEqual({ lesson: 1, test: 2, unverified: 1 })
    expect(content.get('c2')).toEqual({ lesson: 1, test: 0, unverified: 1 })
  })
})

describe('buildCourseMaps', () => {
  const courses = [
    { id: 'k1', user_id: 'u1', key: 'one', title: 'One' },
    { id: 'k2', user_id: 'u1', key: 'two', title: 'Two' },
  ]

  it('puts chapters under their course in book order', () => {
    const maps = buildCourseMaps(courses, [chapter('c3', 'k1', 3), chapter('c1', 'k1', 1), chapter('x', 'k2', 1)], [])
    expect(maps[0].chapters.map((item) => item.chapter.id)).toEqual(['c1', 'c3'])
    expect(maps[1].chapters.map((item) => item.chapter.id)).toEqual(['x'])
  })

  it('lists a course without chapters and a chapter without positions', () => {
    const maps = buildCourseMaps(courses, [chapter('c1', 'k1', 1)], [])
    expect(maps[1].chapters).toEqual([])
    expect(maps[0].chapters[0].content).toEqual({ lesson: 0, test: 0, unverified: 0 })
  })

  it('gives each chapter the result of its own test', () => {
    const exercises = [exercise('a', 'c1', 'test', true), exercise('b', 'c2', 'test', true), exercise('d', 'c1', 'lesson', true)]
    const attempts = [{ id: 'x', exercise_id: 'a', moves: '', points: 1, seconds: 0, created_at: '2026-01-01T00:00:00Z' }]
    const maps = buildCourseMaps(courses, [chapter('c1', 'k1', 1), chapter('c2', 'k1', 2)], exercises, attempts)
    expect(maps[0].chapters[0].result).toEqual({ finished: { points: 1, max: 1, grade: null }, open: null, total: 1 })
    expect(maps[0].chapters[1].result).toEqual({ finished: null, open: null, total: 1 })
  })

  it('does not share one count between chapters', () => {
    const maps = buildCourseMaps(courses, [chapter('c1', 'k1', 1), chapter('c2', 'k1', 2)], [exercise('a', 'c1', 'test', true)])
    expect(maps[0].chapters[1].content.test).toBe(0)
  })
})

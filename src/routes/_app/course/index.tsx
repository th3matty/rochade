import { createFileRoute, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/auth-context'
import { useCourseMaps } from '@/features/course/course-api'
import { ImportChapter } from '@/features/course/import-chapter'
import { AREAS, type Area, type Chapter, type ChapterContent, type CourseMap } from '@/features/course/course-map'
import type { ChapterResult } from '@/features/course/score'

export const Route = createFileRoute('/_app/course/')({ component: Courses })

// The colour repeats what the area's name on the card already says.
const AREA_COLOR: Record<Area, string> = {
  tactics: 'bg-red-500',
  positional: 'bg-blue-500',
  strategy: 'bg-violet-500',
  calculation: 'bg-amber-500',
  opening: 'bg-emerald-500',
  endgame: 'bg-cyan-600',
}

function Courses() {
  const { t } = useTranslation()
  const maps = useCourseMaps()
  const userId = useAuth().session?.user.id
  // Importing is for whoever brings a course in: the owner of one, or anyone while there is none.
  const mayImport = maps.data !== undefined && (maps.data.length === 0 || maps.data.some((map) => map.course.user_id === userId))
  const empty = maps.data?.every((map) => map.chapters.length === 0)

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('course.title')}</h1>
      {mayImport ? <ImportChapter /> : null}
      {maps.isPending ? <p className="text-sm text-muted-foreground">{t('course.loading')}</p> : null}
      {maps.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('course.loadError')} <span className="text-xs">({maps.error.message})</span>
        </p>
      ) : null}
      {empty ? (
        <section className="rounded-lg border p-4" data-testid="course-empty">
          <p className="text-sm font-medium">{t('course.empty')}</p>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">{t(mayImport ? 'course.emptyHow' : 'course.emptyShared')}</p>
        </section>
      ) : null}
      {maps.data?.filter((map) => map.chapters.length > 0).map((map) => <CourseSection key={map.course.id} map={map} />)}
    </div>
  )
}

function CourseSection({ map }: { map: CourseMap }) {
  const { t } = useTranslation()
  const used = AREAS.filter((area) => map.chapters.some((item) => item.chapter.area === area))
  return (
    <section className="flex flex-col gap-3" data-testid="course">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">{map.course.title}</h2>
        <ul className="flex flex-wrap gap-3" aria-label={t('course.areasLabel')}>
          {used.map((area) => (
            <li key={area} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden className={`size-2.5 rounded-full ${AREA_COLOR[area]}`} />
              {t(`course.areas.${area}`)}
            </li>
          ))}
        </ul>
      </div>
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {map.chapters.map(({ chapter, content, result }) => (
          <ChapterCard key={chapter.id} chapter={chapter} content={content} result={result} />
        ))}
      </ol>
    </section>
  )
}

function ChapterCard({ chapter, content, result }: { chapter: Chapter; content: ChapterContent; result: ChapterResult }) {
  const { t } = useTranslation()
  const hasContent = content.lesson + content.test > 0
  return (
    <li className="relative flex flex-col gap-1 overflow-hidden rounded-lg border p-3 pl-4" data-testid="chapter" data-area={chapter.area ?? ''}>
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${chapter.area ? AREA_COLOR[chapter.area] : 'bg-muted-foreground/40'}`} />
      <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums">{chapter.number}</span>
        {chapter.area ? <span>{t(`course.areas.${chapter.area}`)}</span> : null}
      </div>
      <h3 className="text-sm font-medium leading-snug">{chapter.title}</h3>
      <p className="mt-auto pt-1 text-xs text-muted-foreground">
        {hasContent
          ? [
              content.lesson > 0 ? t('course.diagrams', { count: content.lesson }) : null,
              content.test > 0 ? t('course.exercises', { count: content.test }) : null,
            ].filter(Boolean).join(' · ')
          : t('course.noPositions')}
      </p>
      {result.finished ? (
        <p className={`text-xs font-medium ${result.finished.grade === 'fail' ? 'text-destructive' : ''}`} data-testid="chapter-result" data-grade={result.finished.grade ?? ''}>
          {t('course.result', { points: result.finished.points, max: result.finished.max })}
          {result.finished.grade ? ` · ${t(result.finished.grade === 'fail' ? 'course.repeat' : `test.grade.${result.finished.grade}`)}` : ''}
        </p>
      ) : null}
      {result.open !== null ? <p className="text-xs text-muted-foreground">{t('course.testOpen', { done: result.open, total: result.total })}</p> : null}
      {hasContent ? (
        <div className="flex gap-3 text-xs font-medium">
          {content.lesson > 0 ? <Link to="/course/$id/lesson" params={{ id: chapter.id }} className="hover:underline">{t('lesson.open')} ›</Link> : null}
          {content.test > 0 ? <Link to="/course/$id/test" params={{ id: chapter.id }} className="hover:underline">{t('test.open')} ›</Link> : null}
        </div>
      ) : null}
      {content.unverified > 0 ? <p className="text-xs text-amber-700 dark:text-amber-400">{t('course.unverified', { count: content.unverified })}</p> : null}
    </li>
  )
}

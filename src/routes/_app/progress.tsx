import { createFileRoute } from '@tanstack/react-router'
import { confirmAction, toast } from '@/lib/feedback'
import { lazy, Suspense, useMemo, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCourseMaps } from '@/features/course/course-api'
import type { Area } from '@/features/course/course-map'
import { areaPoints, chapterScores, countByDay, lastDays, streaks } from '@/features/progress/activity'
import { DWZ_GOAL, ratingProblem, summarize } from '@/features/progress/rating'
import { useDeleteRating, useRatings, useSaveRating } from '@/features/progress/rating-api'
import { useReviewTimes } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/progress')({ component: Progress })

// The chart library is large; it is fetched when there is something to draw.
const RatingChart = lazy(() => import('@/features/progress/rating-chart').then((module) => ({ default: module.RatingChart })))

const todayIso = () => new Date().toISOString().slice(0, 10)
const ActivityChart = lazy(() => import('@/features/progress/activity-chart').then((module) => ({ default: module.ActivityChart })))

/** How far back reviews are read: enough for a year-long streak. */
const HISTORY_DAYS = 400
/** The days shown as bars: six weeks. */
const CHART_DAYS = 42

// The same colours the course map gives the areas; the area's name always stands beside its colour.
const AREA_COLOR: Record<Area, string> = {
  tactics: 'bg-red-500',
  positional: 'bg-blue-500',
  strategy: 'bg-violet-500',
  calculation: 'bg-amber-500',
  opening: 'bg-emerald-500',
  endgame: 'bg-cyan-600',
}

function Progress() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('progress.title')}</h1>
      <ReviewsSection />
      <BookSection />
      <DwzSection />
    </div>
  )
}

function Figure({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function ReviewsSection() {
  const { t } = useTranslation()
  const times = useReviewTimes(HISTORY_DAYS)
  // The day the page was opened; streaks and bars are counted back from it.
  const [today] = useState(() => new Date())
  const view = useMemo(() => {
    if (!times.data) return null
    const counts = countByDay(times.data)
    const days = lastDays(counts, today, CHART_DAYS)
    return { days, streak: streaks(counts, today), week: days.slice(-7).reduce((sum, day) => sum + day.count, 0), any: times.data.length > 0 }
  }, [times.data, today])

  return (
    <section className="flex flex-col gap-4 rounded-lg border p-4" data-testid="reviews">
      <div>
        <h2 className="text-sm font-medium">{t('progress.reviews.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('progress.reviews.intro')}</p>
      </div>
      {times.isPending ? <p className="text-sm text-muted-foreground">{t('progress.loading')}</p> : null}
      {times.isError ? <p role="alert" className="text-sm text-destructive">{t('progress.loadError')}</p> : null}
      {view && !view.any ? <p className="text-sm text-muted-foreground">{t('progress.reviews.empty')}</p> : null}
      {view?.any ? (
        <>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="reviews-summary">
            <Figure label={view.streak.today || view.streak.current === 0 ? t('progress.reviews.streak') : t('progress.reviews.streakOpen')} value={t('progress.reviews.days', { count: view.streak.current })} />
            <Figure label={t('progress.reviews.longest')} value={t('progress.reviews.days', { count: view.streak.longest })} />
            <Figure label={t('progress.reviews.week')} value={view.week} />
          </dl>
          <Suspense fallback={<div className="h-40" aria-hidden />}>
            <ActivityChart days={view.days} />
          </Suspense>
        </>
      ) : null}
    </section>
  )
}

function BookSection() {
  const { t } = useTranslation()
  const maps = useCourseMaps()
  const scores = useMemo(() => chapterScores(maps.data ?? []), [maps.data])
  const areas = useMemo(() => areaPoints(scores), [scores])

  return (
    <section className="flex flex-col gap-4 rounded-lg border p-4" data-testid="book-progress">
      <div>
        <h2 className="text-sm font-medium">{t('progress.book.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('progress.book.intro')}</p>
      </div>
      {maps.isPending ? <p className="text-sm text-muted-foreground">{t('progress.loading')}</p> : null}
      {maps.isError ? <p role="alert" className="text-sm text-destructive">{t('progress.loadError')}</p> : null}
      {maps.data && scores.length === 0 ? <p className="text-sm text-muted-foreground">{t('progress.book.empty')}</p> : null}

      {areas.length > 0 ? (
        <div data-testid="area-points">
          <h3 className="mb-2 text-xs text-muted-foreground">{t('progress.book.areas')}</h3>
          <ul className="flex flex-col gap-2">
            {areas.map((item) => {
              const share = item.possible > 0 ? Math.round((item.earned / item.possible) * 100) : 0
              return (
                <li key={item.area} className="grid grid-cols-[9rem_minmax(0,1fr)_7.5rem] items-center gap-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${AREA_COLOR[item.area]}`} />
                    <span className="truncate">{t(`course.areas.${item.area}`)}</span>
                  </span>
                  {/* One hue for every bar: the length is the message, the area is named beside it. */}
                  <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-muted-foreground">{t('progress.book.share', { earned: item.earned, possible: item.possible, share })}</span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {scores.length > 0 ? (
        <table className="w-full text-sm" data-testid="chapter-scores">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="font-normal">{t('progress.book.chapter')}</th>
              <th scope="col" className="text-right font-normal">{t('progress.book.points')}</th>
              <th scope="col" className="pl-3 font-normal">{t('progress.book.result')}</th>
            </tr>
          </thead>
          <tbody>
            {scores.map((score) => (
              <tr key={score.chapter.id} className="border-t">
                <td className="py-1.5">
                  <Link to="/course/$id/test" params={{ id: score.chapter.id }} className="hover:underline">
                    {score.chapter.number}. {score.chapter.title}
                  </Link>
                </td>
                <td className="py-1.5 text-right tabular-nums">{score.points}/{score.max}</td>
                <td className={`py-1.5 pl-3 ${score.grade === 'fail' ? 'text-destructive' : ''}`}>{score.grade ? t(`test.grade.${score.grade}`) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}


function DwzSection() {
  const { t, i18n } = useTranslation()
  const ratings = useRatings()
  const save = useSaveRating()
  const remove = useDeleteRating()
  const [date, setDate] = useState(todayIso)
  const [dwz, setDwz] = useState('')
  const [problem, setProblem] = useState<ReturnType<typeof ratingProblem>>(null)
  const summary = useMemo(() => summarize(ratings.data ?? []), [ratings.data])
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }), [i18n.language])
  const showDate = (iso: string) => dateFormat.format(new Date(`${iso}T00:00:00Z`))
  const existing = ratings.data?.find((item) => item.date === date)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const found = ratingProblem(date, dwz, todayIso())
    setProblem(found)
    if (found) return
    save.mutate({ date, dwz: Number(dwz) }, { onSuccess: () => setDwz('') })
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border p-4" data-testid="dwz">
      <div>
        <h2 className="text-sm font-medium">{t('progress.dwz.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('progress.dwz.intro', { goal: DWZ_GOAL })}</p>
      </div>

      {ratings.isPending ? <p className="text-sm text-muted-foreground">{t('progress.loading')}</p> : null}
      {ratings.isError ? <p role="alert" className="text-sm text-destructive">{t('progress.loadError')}</p> : null}

      {summary ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="dwz-summary">
          <div>
            <dt className="text-xs text-muted-foreground">{t('progress.dwz.current', { date: showDate(summary.latest.date) })}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{summary.latest.dwz}</dd>
          </div>
          {summary.change !== null ? (
            <div>
              <dt className="text-xs text-muted-foreground">{t('progress.dwz.since', { date: showDate(summary.first.date) })}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{summary.change > 0 ? `+${summary.change}` : summary.change}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-muted-foreground">{t('progress.dwz.toGoal', { goal: DWZ_GOAL })}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{summary.toGoal > 0 ? summary.toGoal : t('progress.dwz.reached')}</dd>
          </div>
        </dl>
      ) : null}

      {ratings.data && ratings.data.length > 0 ? (
        <Suspense fallback={<div className="h-64" aria-hidden />}>
          <RatingChart ratings={ratings.data} />
        </Suspense>
      ) : null}
      {ratings.data?.length === 0 ? <p className="text-sm text-muted-foreground">{t('progress.dwz.empty')}</p> : null}

      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 border-t pt-4">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('progress.dwz.date')}
          <Input type="date" className="w-40" value={date} max={todayIso()} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('progress.dwz.rating')}
          <Input inputMode="numeric" className="w-24" placeholder="1650" value={dwz} onChange={(event) => setDwz(event.target.value)} />
        </label>
        <Button type="submit" size="sm" disabled={save.isPending || !dwz.trim()}>
          {existing ? t('progress.dwz.change') : t('progress.dwz.add')}
        </Button>
        {problem ? <p role="alert" className="w-full text-sm text-destructive">{t(`progress.dwz.problem.${problem}`)}</p> : null}
        {save.isError || remove.isError ? <p role="alert" className="w-full text-sm text-destructive">{t('progress.saveError')}</p> : null}
      </form>

      {ratings.data && ratings.data.length > 0 ? (
        <table className="w-full max-w-sm text-sm" data-testid="dwz-entries">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="font-normal">{t('progress.dwz.date')}</th>
              <th scope="col" className="text-right font-normal">{t('progress.dwz.rating')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ratings.data.toReversed().map((item) => (
              <tr key={item.id} className="border-t">
                <td className="py-1.5">{showDate(item.date)}</td>
                <td className="py-1.5 text-right tabular-nums">{item.dwz}</td>
                <td className="py-1.5 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDate(item.date)
                      setDwz(String(item.dwz))
                    }}
                  >
                    {t('progress.dwz.edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={() => {
                      const date = showDate(item.date)
                      void confirmAction({ title: t('progress.dwz.confirmDelete', { date }), confirm: t('progress.dwz.delete'), destructive: true }).then(
                        (yes) => yes && remove.mutate(item.id, { onSuccess: () => toast(t('progress.dwz.deleted', { date })) }),
                      )
                    }}
                  >
                    {t('progress.dwz.delete')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}

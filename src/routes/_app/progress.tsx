import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DWZ_GOAL, ratingProblem, summarize } from '@/features/progress/rating'
import { useDeleteRating, useRatings, useSaveRating } from '@/features/progress/rating-api'

export const Route = createFileRoute('/_app/progress')({ component: Progress })

// The chart library is large; it is fetched when there is something to draw.
const RatingChart = lazy(() => import('@/features/progress/rating-chart').then((module) => ({ default: module.RatingChart })))

const todayIso = () => new Date().toISOString().slice(0, 10)

function Progress() {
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
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('progress.title')}</h1>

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
                      onClick={() => window.confirm(t('progress.dwz.confirmDelete', { date: showDate(item.date) })) && remove.mutate(item.id)}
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
    </div>
  )
}

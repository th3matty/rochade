import { createFileRoute, Link } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccountVersion } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { useCourseMaps } from '@/features/course/course-api'
import { lessonRead, lessonStorageKey } from '@/features/course/lesson'
import { coursePlan, type CoursePlan } from '@/features/today/today'
import { useDueByKind, useOutboxCount, useRepertoireDues } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/')({ component: Home })

// The overview of the repertoires brings the trees and the opening names; it is fetched when the page shows.
const RepertoireToday = lazy(() => import('@/features/repertoire/repertoire-today').then((module) => ({ default: module.RepertoireToday })))

const KINDS = ['repertoire', 'exercise', 'game'] as const
const LINK = 'inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90'

function Home() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const due = useDueByKind()
  const maps = useCourseMaps()
  const repertoireDues = useRepertoireDues()
  // Lesson progress arriving from the account changes what the book asks for next: the page
  // draws again then, and the plan is worked out afresh each time from what the browser holds.
  useAccountVersion()
  const plans = (maps.data ?? []).filter((map) => map.chapters.length > 0).map((map) => coursePlan(map, (id) => lessonRead(localStorage.getItem(lessonStorageKey(id)))))
  const waiting = useOutboxCount()
  const total = due.data ? due.data.repertoire + due.data.exercise + due.data.game : 0

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{t('home.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('home.signedInAs', { email: session?.user.email ?? '' })}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="flex flex-col items-start gap-2 rounded-lg border p-4" data-testid="due">
          <h2 className="text-sm font-medium">{t('home.reviews')}</h2>
          {due.isPending ? <p className="text-sm text-muted-foreground">{t('home.loading')}</p> : null}
          {due.isError ? <p role="alert" className="text-sm text-destructive">{t('home.loadError')}</p> : null}
          {due.data ? (
            total > 0 ? (
              <>
                <p className="text-sm">{t('home.due', { count: total })}</p>
                <ul className="text-sm text-muted-foreground">
                  {KINDS.filter((kind) => due.data[kind] > 0).map((kind) => (
                    <li key={kind}>{t(`home.kind.${kind}`, { count: due.data[kind] })}</li>
                  ))}
                </ul>
                <Link to="/train" className={LINK}>{t('home.train')}</Link>
              </>
            ) : (
              <p className="text-sm">{t('home.nothingDue')}</p>
            )
          ) : null}
          {waiting > 0 ? <p className="text-xs text-muted-foreground" data-testid="due-waiting">{t('train.waiting', { count: waiting })}</p> : null}
        </section>

        {repertoireDues.data && repertoireDues.data.size > 0 ? (
          <Suspense fallback={null}>
            <RepertoireToday dues={repertoireDues.data} />
          </Suspense>
        ) : null}

        {maps.isError ? <p role="alert" className="text-sm text-destructive">{t('home.loadError')}</p> : null}
        {maps.data && plans.length === 0 ? (
          <section className="flex flex-col items-start gap-2 rounded-lg border p-4" data-testid="book-empty">
            <h2 className="text-sm font-medium">{t('home.book')}</h2>
            <p className="text-sm text-muted-foreground">{t('home.noBook')}</p>
            <Link to="/course" className="text-sm font-medium hover:underline">{t('home.toBook')} ›</Link>
          </section>
        ) : null}
        {plans.map((plan) => <BookPlan key={plan.course.id} plan={plan} />)}
      </div>
    </div>
  )
}

function BookPlan({ plan }: { plan: CoursePlan }) {
  const { t } = useTranslation()
  const { current, repeats } = plan
  const share = plan.total > 0 ? Math.round((plan.passed / plan.total) * 100) : 0
  return (
    <section className="flex flex-col items-start gap-3 rounded-lg border p-4" data-testid="book-plan">
      <div className="w-full">
        <h2 className="text-sm font-medium">{plan.course.title}</h2>
        <p className="text-sm text-muted-foreground">{t('home.passed', { passed: plan.passed, total: plan.total })}</p>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={plan.passed} aria-valuemin={0} aria-valuemax={plan.total} aria-label={t('home.passed', { passed: plan.passed, total: plan.total })}>
          <div className="h-full bg-primary" style={{ width: `${share}%` }} />
        </div>
      </div>

      {current ? (
        <div className="flex flex-col items-start gap-1.5" data-testid="book-current">
          <p className="text-sm">
            <span className="text-muted-foreground">{t('home.current')}</span> {t('lesson.title', { number: current.chapter.number, title: current.chapter.title })}
          </p>
          {current.step === 'lesson' ? (
            <Link to="/course/$id/lesson" params={{ id: current.chapter.id }} className={LINK}>{t('home.step.lesson')}</Link>
          ) : (
            <Link to="/course/$id/test" params={{ id: current.chapter.id }} className={LINK}>
              {current.step === 'continueTest' ? t('home.step.continueTest', { done: current.answered, total: current.exercises }) : t('home.step.test')}
            </Link>
          )}
        </div>
      ) : plan.total > 0 && repeats.length === 0 ? (
        <p className="text-sm">{t('home.allPassed')}</p>
      ) : null}

      {repeats.length > 0 ? (
        <div data-testid="book-repeats">
          <p className="text-sm text-destructive">{t('home.repeats', { count: repeats.length })}</p>
          <ul className="text-sm">
            {repeats.map((chapter) => (
              <li key={chapter.id}>
                <Link to="/course/$id/test" params={{ id: chapter.id }} className="hover:underline">
                  {t('lesson.title', { number: chapter.number, title: chapter.title })} ›
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Link to="/course" className="text-sm font-medium hover:underline">{t('home.toBook')} ›</Link>
    </section>
  )
}

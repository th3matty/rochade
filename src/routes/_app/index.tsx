import { createFileRoute, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/auth-context'
import { useDueCount } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/')({ component: Home })

function Home() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const due = useDueCount()
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">{t('app.tagline')}</h1>
      <p className="text-sm text-muted-foreground">{t('home.signedInAs', { email: session?.user.email ?? '' })}</p>
      {due.data !== undefined ? (
        <section className="mt-2 flex max-w-md items-center justify-between rounded-lg border p-4" data-testid="due">
          <span className="text-sm">{due.data > 0 ? t('home.due', { count: due.data }) : t('home.nothingDue')}</span>
          {due.data > 0 ? (
            <Link to="/train" className="text-sm font-medium hover:underline">{t('home.train')} ›</Link>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

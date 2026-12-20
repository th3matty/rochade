import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/auth-context'

export const Route = createFileRoute('/_app/')({ component: Home })

function Home() {
  const { t } = useTranslation()
  const { session } = useAuth()
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">{t('app.tagline')}</h1>
      <p className="text-sm text-muted-foreground">{t('home.signedInAs', { email: session?.user.email ?? '' })}</p>
      <p className="text-sm text-muted-foreground">{t('home.comingNext')}</p>
    </div>
  )
}

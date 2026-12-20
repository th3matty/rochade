import { createRootRoute, Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthCard } from '@/features/auth/auth-card'
import { isSupabaseConfigured } from '@/lib/supabase'

export const Route = createRootRoute({ component: Root })

function Root() {
  const { t } = useTranslation()
  if (!isSupabaseConfigured) {
    return (
      <AuthCard title={t('setup.title')}>
        <p className="text-sm text-muted-foreground">{t('setup.body')}</p>
      </AuthCard>
    )
  }
  return <Outlet />
}

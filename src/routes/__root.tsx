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
        {/* On a built site there is no .env.local to fill in: the values come from the host at build time. */}
        <p className="text-sm text-muted-foreground">{t(import.meta.env.DEV ? 'setup.body' : 'setup.deployed')}</p>
      </AuthCard>
    )
  }
  return <Outlet />
}

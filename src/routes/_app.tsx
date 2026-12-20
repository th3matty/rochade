import { createFileRoute, Link, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '@/components/language-switch'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/auth-context'
import { requireSupabase, supabase } from '@/lib/supabase'

/** Everything under this layout requires a session. New signed-in pages go in routes/_app/. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    if (!supabase) return
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw redirect({ to: '/login' })
  },
  component: AppLayout,
})

function AppLayout() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, loading } = useAuth()

  // Covers sign-out in another tab and expired sessions.
  useEffect(() => {
    if (!loading && !session) void navigate({ to: '/login' })
  }, [loading, session, navigate])

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <nav className="flex items-center gap-6">
          <span className="font-semibold">{t('app.name')}</span>
          <Link to="/" className="text-sm text-muted-foreground [&.active]:text-foreground" activeOptions={{ exact: true }}>
            {t('nav.home')}
          </Link>
          <Link to="/games" className="text-sm text-muted-foreground [&.active]:text-foreground">
            {t('nav.games')}
          </Link>
          <Link to="/train" className="text-sm text-muted-foreground [&.active]:text-foreground">
            {t('nav.train')}
          </Link>
          <Link to="/repertoire" className="text-sm text-muted-foreground [&.active]:text-foreground">
            {t('nav.repertoire')}
          </Link>
          <Link to="/course" className="text-sm text-muted-foreground [&.active]:text-foreground">
            {t('nav.course')}
          </Link>
          <Link to="/analysis" className="text-sm text-muted-foreground [&.active]:text-foreground">
            {t('nav.analysis')}
          </Link>
        </nav>
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <Button variant="outline" size="sm" onClick={() => void requireSupabase().auth.signOut()}>
            {t('auth.signOut')}
          </Button>
        </div>
      </header>
      <main className="flex-1 p-6">
        <Outlet />
      </main>
    </div>
  )
}

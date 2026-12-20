import { createFileRoute, Link, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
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

const NAV = [
  { to: '/', key: 'home', exact: true },
  { to: '/games', key: 'games', exact: false },
  { to: '/train', key: 'train', exact: false },
  { to: '/repertoire', key: 'repertoire', exact: false },
  { to: '/course', key: 'course', exact: false },
  { to: '/progress', key: 'progress', exact: false },
  { to: '/analysis', key: 'analysis', exact: false },
  { to: '/settings', key: 'settings', exact: false },
] as const

function AppLayout() {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()
  const { session, loading } = useAuth()

  // Covers sign-out in another tab and expired sessions.
  useEffect(() => {
    if (!loading && !session) void navigate({ to: '/login' })
  }, [loading, session, navigate])

  const links = NAV.map(({ to, key, exact }) => (
    <Link
      key={to}
      to={to}
      className="rounded py-1.5 text-sm text-muted-foreground lg:py-0 [&.active]:text-foreground"
      activeOptions={exact ? { exact: true } : undefined}
      onClick={() => setMenuOpen(false)}
    >
      {t(`nav.${key}`)}
    </Link>
  ))
  const account = (
    <>
      <LanguageSwitch />
      <Button variant="outline" size="sm" onClick={() => void requireSupabase().auth.signOut()}>
        {t('auth.signOut')}
      </Button>
    </>
  )

  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="flex items-center justify-between px-4 py-3 md:px-6">
          <div className="flex items-center gap-6">
            <span className="font-semibold">{t('app.name')}</span>
            <nav className="hidden items-center gap-6 lg:flex">{links}</nav>
          </div>
          <div className="hidden items-center gap-2 lg:flex">{account}</div>
          {/* On a narrow screen the links fold into a menu. */}
          <Button className="lg:hidden" variant="outline" size="sm" aria-expanded={menuOpen} aria-controls="app-menu" onClick={() => setMenuOpen((open) => !open)}>
            {t('nav.menu')}
          </Button>
        </div>
        {menuOpen ? (
          <div id="app-menu" className="flex flex-col gap-2 border-t px-4 py-3 lg:hidden">
            <nav className="flex flex-col">{links}</nav>
            <div className="flex items-center justify-between gap-2">{account}</div>
          </div>
        ) : null}
      </header>
      <main className="flex-1 p-4 md:p-6">
        <Outlet />
      </main>
    </div>
  )
}

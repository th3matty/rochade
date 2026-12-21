import { createFileRoute, Link, Outlet, redirect, useLocation, useNavigate } from '@tanstack/react-router'
import { ChevronDownIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FeedbackHost } from '@/components/feedback-host'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAccountSync } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { useOutboxSync } from '@/features/training/cards-api'
import { storedUserId } from '@/features/training/offline-cards'
import { requireSupabase, supabase } from '@/lib/supabase'

/** Everything under this layout requires a session. New signed-in pages go in routes/_app/. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    if (!supabase) return
    // A stored session opens the app at once. Asking the client first would wait for a session
    // that has run out to be renewed, which without a connection takes half a minute to give up.
    // If the server has ended the session, the client removes it and the layout below sends
    // the user to the login page.
    if (sessionKept()) return
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw redirect({ to: '/login' })
  },
  component: AppLayout,
})

/**
 * A session that has run out is renewed over the network. Where that fails for lack of a
 * connection, the client reports no session but keeps the stored one for the next try; a
 * session the server has ended is removed from storage. So a stored session without a live one
 * means "could not ask", and the app stays open on it.
 */
function sessionKept(): boolean {
  return storedUserId(import.meta.env.VITE_SUPABASE_URL as string | undefined) !== null
}

/** The pages in the header. An entry with `pages` is a group: a menu on a wide screen, a headed list in the folded menu. */
const NAV = [
  { to: '/', key: 'home', exact: true },
  { to: '/games', key: 'games', exact: false },
  // Training sits with the repertoires: learning their moves is where most cards come from.
  {
    key: 'repertoire',
    pages: [
      { to: '/repertoire', key: 'repertoires' },
      { to: '/train', key: 'train' },
    ],
  },
  { to: '/course', key: 'course', exact: false },
  { to: '/progress', key: 'progress', exact: false },
  { to: '/analysis', key: 'analysis', exact: false },
] as const

const LINK = 'rounded py-1.5 text-sm text-muted-foreground hover:text-foreground lg:py-0 [&.active]:text-foreground'

function AppLayout() {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  useOutboxSync()
  const navigate = useNavigate()
  const { session, loading } = useAuth()
  useAccountSync(session?.user.id)

  // Covers sign-out in another tab and expired sessions.
  useEffect(() => {
    if (!loading && !session && !sessionKept()) void navigate({ to: '/login' })
  }, [loading, session, navigate])

  const { pathname } = useLocation()
  const close = () => setMenuOpen(false)

  const wide = NAV.map((entry) =>
    'pages' in entry ? (
      <DropdownMenu key={entry.key}>
        <DropdownMenuTrigger
          className={`inline-flex cursor-pointer items-center gap-1 rounded text-sm hover:text-foreground ${entry.pages.some((page) => pathname.startsWith(page.to)) ? 'text-foreground' : 'text-muted-foreground'}`}
        >
          {t(`nav.${entry.key}`)}
          <ChevronDownIcon className="size-3.5" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {entry.pages.map((page) => (
            <DropdownMenuItem key={page.to} render={<Link to={page.to} />}>
              {t(`nav.${page.key}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      <Link key={entry.to} to={entry.to} className={LINK} activeOptions={entry.exact ? { exact: true } : undefined}>
        {t(`nav.${entry.key}`)}
      </Link>
    ),
  )
  const narrow = NAV.map((entry) =>
    'pages' in entry ? (
      <div key={entry.key} className="flex flex-col" role="group" aria-labelledby={`nav-${entry.key}`}>
        <span id={`nav-${entry.key}`} className="py-1.5 text-sm text-muted-foreground">{t(`nav.${entry.key}`)}</span>
        {entry.pages.map((page) => (
          <Link key={page.to} to={page.to} className={`${LINK} pl-4`} onClick={close}>
            {t(`nav.${page.key}`)}
          </Link>
        ))}
      </div>
    ) : (
      <Link key={entry.to} to={entry.to} className={LINK} activeOptions={entry.exact ? { exact: true } : undefined} onClick={close}>
        {t(`nav.${entry.key}`)}
      </Link>
    ),
  )
  const account = (
    <>
      <Link to="/settings" className={LINK} onClick={close}>
        {t('nav.settings')}
      </Link>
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
            <nav className="hidden items-center gap-6 lg:flex">{wide}</nav>
          </div>
          <div className="hidden items-center gap-4 lg:flex">{account}</div>
          {/* On a narrow screen the links fold into a menu. */}
          <Button className="lg:hidden" variant="outline" size="sm" aria-expanded={menuOpen} aria-controls="app-menu" onClick={() => setMenuOpen((open) => !open)}>
            {t('nav.menu')}
          </Button>
        </div>
        {menuOpen ? (
          <div id="app-menu" className="flex flex-col gap-2 border-t px-4 py-3 lg:hidden">
            <nav className="flex flex-col">{narrow}</nav>
            <div className="flex items-center justify-between gap-2">{account}</div>
          </div>
        ) : null}
      </header>
      <main className="flex-1 p-4 md:p-6">
        <Outlet />
      </main>
      <FeedbackHost />
    </div>
  )
}

import { createFileRoute, Link } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { GameList } from '@/features/games/game-list'
import { useGames } from '@/features/games/games-api'
import { ImportPanel } from '@/features/games/import-panel'
import { OnlineGameList } from '@/features/online-games/online-game-list'

// The opening report is fetched when its tab is first shown.
const OpeningsTab = lazy(() => import('@/features/opening-report/openings-tab').then((module) => ({ default: module.OpeningsTab })))

const TABS = ['online', 'library', 'openings'] as const
type Tab = (typeof TABS)[number]

export const Route = createFileRoute('/_app/games')({
  // ?tab=library or ?tab=openings; without it the games fetched from the chess sites are shown.
  validateSearch: (search: Record<string, unknown>): { tab?: Exclude<Tab, 'online'> } => (search.tab === 'library' || search.tab === 'openings' ? { tab: search.tab } : {}),
  component: Games,
})

/** The games imported as PGN, as the page was before it had tabs. */
function Library() {
  const { t } = useTranslation()
  const games = useGames()
  return (
    <>
      <ImportPanel />
      {games.data ? <p className="text-sm text-muted-foreground">{t('games.count', { count: games.data.length })}</p> : null}
      {games.isPending ? <p className="text-sm text-muted-foreground">{t('games.loading')}</p> : null}
      {games.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('games.loadError')} <span className="text-xs">({games.error.message})</span>
        </p>
      ) : null}
      {games.data?.length === 0 ? <p className="text-sm text-muted-foreground">{t('games.empty')}</p> : null}
      {games.data && games.data.length > 0 ? <GameList games={games.data} /> : null}
    </>
  )
}

function Games() {
  const { t } = useTranslation()
  const tab: Tab = Route.useSearch().tab ?? 'online'

  return (
    // Fills the space under the header so the list scrolls inside the page.
    <div className="mx-auto flex h-[calc(100svh-7rem)] max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('games.title')}</h1>
      <nav className="flex gap-1 border-b text-sm" aria-label={t('games.title')}>
        {TABS.map((name) => (
          <Link
            key={name}
            to="/games"
            search={name === 'online' ? {} : { tab: name }}
            aria-current={tab === name ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === name ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t(`games.tabs.${name}`)}
          </Link>
        ))}
      </nav>
      {tab === 'online' ? <OnlineGameList /> : null}
      {tab === 'library' ? <Library /> : null}
      {tab === 'openings' ? (
        <Suspense fallback={null}>
          <OpeningsTab />
        </Suspense>
      ) : null}
    </div>
  )
}

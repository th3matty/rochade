import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { GameList } from '@/features/games/game-list'
import { useGames } from '@/features/games/games-api'
import { ImportPanel } from '@/features/games/import-panel'

export const Route = createFileRoute('/_app/games')({ component: Games })

function Games() {
  const { t } = useTranslation()
  const games = useGames()

  return (
    // Fills the space under the header so the list scrolls inside the page.
    <div className="mx-auto flex h-[calc(100svh-7rem)] max-w-5xl flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">{t('games.title')}</h1>
        {games.data ? <span className="text-sm text-muted-foreground">{t('games.count', { count: games.data.length })}</span> : null}
      </div>
      <ImportPanel />
      {games.isPending ? <p className="text-sm text-muted-foreground">{t('games.loading')}</p> : null}
      {games.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('games.loadError')} <span className="text-xs">({games.error.message})</span>
        </p>
      ) : null}
      {games.data?.length === 0 ? <p className="text-sm text-muted-foreground">{t('games.empty')}</p> : null}
      {games.data && games.data.length > 0 ? <GameList games={games.data} /> : null}
    </div>
  )
}

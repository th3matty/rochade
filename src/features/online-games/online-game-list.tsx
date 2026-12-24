import { Link } from '@tanstack/react-router'
import { ExternalLinkIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { OnlineGameLine } from './online-games-api'
import { useOnlineGames } from './online-games-api'
import { readTimeControl } from './time-control'

const SITE = { chesscom: 'Chess.com', lichess: 'Lichess' } as const

function outcome(game: OnlineGameLine): 'won' | 'lost' | 'draw' {
  if (game.result === '1/2-1/2') return 'draw'
  return (game.result === '1-0') === (game.myColor === 'white') ? 'won' : 'lost'
}

/** The "Online games" tab: the games fetched from the chess sites, one line each, newest first. */
export function OnlineGameList() {
  const { t, i18n } = useTranslation()
  const games = useOnlineGames()
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }), [i18n.language])

  if (games.isPending) return <p className="text-sm text-muted-foreground">{t('games.loading')}</p>
  if (games.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('games.loadError')} <span className="text-xs">({games.error.message})</span>
      </p>
    )
  }
  if (games.data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="online-empty">
        {t('games.online.empty')}{' '}
        <Link to="/settings" className="font-medium text-foreground hover:underline">{t('games.online.toSettings')} ›</Link>
      </p>
    )
  }

  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border text-sm" data-testid="online-games" aria-label={t('games.tabs.online')}>
      {games.data.map((game) => {
        const control = readTimeControl(game.timeControl)
        const time = control === null ? null : 'clock' in control ? control.clock : t('games.online.perMove', { count: control.days })
        const result = outcome(game)
        return (
          // On a narrow screen time control and opening drop to a second row.
          <li key={game.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
            <span className="w-24 shrink-0 text-muted-foreground">{dateFormat.format(new Date(game.playedAt))}</span>
            <span className="flex w-20 shrink-0 items-center gap-1.5">
              <span
                role="img"
                aria-label={t(`games.online.color.${game.myColor}`)}
                title={t(`games.online.color.${game.myColor}`)}
                className={`size-3 shrink-0 rounded-full border border-foreground/40 ${game.myColor === 'white' ? 'bg-white' : 'bg-neutral-900'}`}
              />
              <span className={result === 'won' ? 'font-medium' : result === 'lost' ? 'text-destructive' : 'text-muted-foreground'}>{t(`games.online.${result}`)}</span>
            </span>
            <a href={game.url} target="_blank" rel="noopener noreferrer" className="ml-auto flex shrink-0 items-center gap-1 font-medium hover:underline sm:order-last sm:ml-0">
              {SITE[game.source]}
              <ExternalLinkIcon className="size-3.5" aria-hidden />
              <span className="sr-only">{t('games.online.newTab')}</span>
            </a>
            <span className="flex w-full min-w-0 gap-x-3 text-muted-foreground sm:w-auto sm:flex-1">
              <span className="shrink-0 sm:w-36">{[t(`games.online.timeClass.${game.timeClass}`), time].filter(Boolean).join(' · ')}</span>
              <span className="min-w-0 truncate">{[game.eco, game.opening].filter(Boolean).join(' · ') || '–'}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

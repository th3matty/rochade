import { Link } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { GameListItem } from './games-api'
import { openingName } from './pgn-import'

const ROW_HEIGHT = 40
// A narrow screen has no room for the opening; date, players and result stay.
const COLUMNS = 'grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 px-3 sm:grid-cols-[7rem_minmax(0,2fr)_4rem_minmax(0,2fr)] sm:gap-3'

/** The library table. Only the rows in view are in the DOM, so thousands of games scroll smoothly. */
export function GameList({ games }: { games: GameListItem[] }) {
  const { t, i18n } = useTranslation()
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: games.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }), [i18n.language])

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border text-sm" role="table" aria-rowcount={games.length + 1}>
      <div role="row" className={`${COLUMNS} border-b py-2 text-xs font-medium text-muted-foreground`}>
        <span role="columnheader">{t('games.date')}</span>
        <span role="columnheader">{t('games.players')}</span>
        <span role="columnheader">{t('games.result')}</span>
        <span role="columnheader" className="hidden sm:block">{t('games.opening')}</span>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" data-testid="game-rows">
        <div role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((row) => {
            const game = games[row.index]
            const opening = openingName(game)
            return (
              <Link
                key={game.id}
                to="/analysis"
                search={{ game: game.id }}
                role="row"
                aria-rowindex={row.index + 2}
                className={`${COLUMNS} absolute inset-x-0 top-0 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none`}
                style={{ height: row.size, transform: `translateY(${row.start}px)` }}
              >
                <span role="cell" className="text-muted-foreground">
                  {game.played_at ? dateFormat.format(new Date(`${game.played_at}T00:00:00Z`)) : '–'}
                </span>
                <span role="cell" className="truncate">
                  {game.white ?? '?'} – {game.black ?? '?'}
                </span>
                <span role="cell" className="font-mono text-xs">{game.result ?? '*'}</span>
                <span role="cell" className="hidden truncate text-muted-foreground sm:block">
                  {[game.eco, opening].filter(Boolean).join(' · ') || '–'}
                </span>
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}

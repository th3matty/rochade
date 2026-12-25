import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ExternalLinkIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { readAccountText, useAccountVersion } from '@/features/account/account-sync'
import { MARK_GLYPH } from '@/features/analysis/review'
import { SITE_NAME, type Site } from './chesscom'
import { knownSpan, type FetchRequest, type FetchResult } from './fetch-games'
import { MOST_GAME_LINES } from './limits'
import type { OnlineGameLine } from './online-games-api'
import { useOnlineGames } from './online-games-api'
import { pauseReviewQueue, startReviewQueue, useReviewQueue, waiting } from './review-queue'
import { readTimeControl } from './time-control'

// The dialog and the reading of the games are fetched when the dialog is first opened.
// The boards of a line's cards are fetched when a line is first unfolded.
const LineCards = lazy(() => import('./line-cards').then((module) => ({ default: module.LineCards })))
const FetchDialog = lazy(() => import('./fetch-dialog').then((module) => ({ default: module.FetchDialog })))

const SITES = Object.keys(SITE_NAME) as Site[]
/** How many games "more" takes, and how many new ones a fetch takes at most. */
const MORE = 50
const MOST_NEW = 100

/**
 * Fetching from the tab, for each site with a name in Settings: the games newer than the newest
 * one known, or 50 from before the oldest one known. What is already here is never touched.
 */
function useFetching(games: OnlineGameLine[]) {
  const { t } = useTranslation()
  useAccountVersion()
  const named = SITES.map((site) => ({ site, username: readAccountText(site).trim() })).filter((item) => item.username)
  const [asking, setAsking] = useState<{ title: string; intro: string; count: number; requests: FetchRequest[] } | null>(null)
  const [results, setResults] = useState<FetchResult[]>([])

  const open = (plan: NonNullable<typeof asking>) => {
    setResults([])
    setAsking(plan)
  }
  const fetchNew = () =>
    open({
      title: t('games.online.fetch.new'),
      intro: t('games.online.fetch.newIntro'),
      count: MOST_NEW,
      requests: named.map((item) => ({ ...item, range: { after: knownSpan(games, item.site).newest } })),
    })
  const older = named.filter((item) => knownSpan(games, item.site).oldest)
  const fetchOlder = (item: (typeof named)[number]) =>
    open({
      title: t('games.online.fetch.more', { count: MORE, site: SITE_NAME[item.site] }),
      intro: t('games.online.fetch.moreIntro', { count: MORE, site: SITE_NAME[item.site] }),
      count: MORE,
      requests: [{ ...item, range: { before: knownSpan(games, item.site).oldest } }],
    })

  const added = results.filter((result) => result.outcome)
  const left = added.reduce((sum, result) => sum + result.outcome!.left, 0)
  const bar =
    named.length === 0 ? null : (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Button size="sm" onClick={fetchNew}>{t('games.online.fetch.new')}</Button>
        {added.length > 0 ? (
          <p role="status" data-testid="fetch-result">
            {t('games.online.fetch.added', { list: added.map((result) => t('games.online.fetch.from', { count: result.outcome!.added, site: SITE_NAME[result.site] })).join(', ') })}
            {left > 0 ? ` ${t('settings.sites.left', { left, most: MOST_GAME_LINES })}` : null}
          </p>
        ) : null}
        {results.map((result) =>
          result.failure ? (
            <p key={result.site} role="alert" className="w-full text-destructive">
              {t(`settings.sites.error.${result.failure}`, { site: SITE_NAME[result.site], name: named.find((item) => item.site === result.site)?.username })}
            </p>
          ) : null,
        )}
      </div>
    )
  const more =
    older.length === 0 ? null : (
      <div className="flex flex-wrap items-center gap-2">
        {older.map((item) => (
          <Button key={item.site} size="sm" variant="outline" onClick={() => fetchOlder(item)}>
            {t('games.online.fetch.more', { count: MORE, site: SITE_NAME[item.site] })}
          </Button>
        ))}
      </div>
    )
  const dialog = asking ? (
    <Suspense fallback={null}>
      <FetchDialog
        {...asking}
        onDone={(done) => {
          setResults(done)
          setAsking(null)
        }}
        onCancel={() => setAsking(null)}
      />
    </Suspense>
  ) : null
  return { bar, more, dialog }
}

function outcome(game: OnlineGameLine): 'won' | 'lost' | 'draw' {
  if (game.result === '1/2-1/2') return 'draw'
  return (game.result === '1-0') === (game.myColor === 'white') ? 'won' : 'lost'
}

/** What the review of a game found, or where the game stands in the queue. Nothing where reviews cannot be recorded yet. */
function ReviewCell({ game, inWork, open, onToggle }: { game: OnlineGameLine; inWork: boolean; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  if (game.reviewedAt === undefined) return null
  if (game.reviewedAt === null) return <span className="text-muted-foreground">{t(inWork ? 'games.online.review.inWork' : 'games.online.review.waiting')}</span>
  if (game.cards == null) return <span className="text-muted-foreground">{t('games.online.review.gone')}</span>
  const counts = { inaccuracies: game.inaccuracies ?? 0, mistakes: game.mistakes ?? 0, blunders: game.blunders ?? 0 }
  return (
    <>
      <span className="font-mono text-xs text-muted-foreground" role="img" aria-label={t('games.online.review.marks', counts)} title={t('games.online.review.marks', counts)}>
        {MARK_GLYPH.inaccuracy} {counts.inaccuracies} · {MARK_GLYPH.mistake} {counts.mistakes} · {MARK_GLYPH.blunder} {counts.blunders}
      </span>
      {game.cards > 0 ? (
        <button type="button" className="font-medium underline-offset-2 hover:underline" aria-expanded={open} onClick={onToggle}>
          {t('games.online.review.cards', { count: game.cards })} {open ? '▾' : '▸'}
        </button>
      ) : (
        <span className="text-muted-foreground">{t('games.online.review.cards', { count: game.cards })}</span>
      )}
    </>
  )
}

/** How far the review of the fetched games is, with the way to pause it. Nothing when no game was ever queued. */
function QueueStatus({ games }: { games: OnlineGameLine[] }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const queue = useReviewQueue()
  const reviewable = games.filter((game) => game.reviewedAt !== undefined)
  const left = waiting(games).length
  // The queue starts by itself whenever the tab is shown with games waiting.
  useEffect(() => {
    if (left > 0) startReviewQueue(queryClient)
  }, [left, queryClient])
  if (reviewable.length === 0 || (left === 0 && queue.status !== 'failed')) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="review-queue">
      <p role="status">
        {t('games.online.review.progress', { done: reviewable.length - left, total: reviewable.length, left })}
        {queue.reviewed > 0 ? ` ${t('games.online.review.perGame', { seconds: Math.round(queue.seconds / queue.reviewed) })}` : ''}
      </p>
      {queue.status === 'running' ? (
        <Button size="sm" variant="outline" onClick={pauseReviewQueue}>{t('games.online.review.pause')}</Button>
      ) : left > 0 ? (
        <Button size="sm" variant="outline" onClick={() => startReviewQueue(queryClient, true)}>{t('games.online.review.resume')}</Button>
      ) : null}
      {queue.status === 'failed' && queue.failure ? <p role="alert" className="w-full text-destructive">{t(`games.online.review.error.${queue.failure}`)}</p> : null}
    </div>
  )
}

/** The "Online games" tab: the games fetched from the chess sites, one line each, newest first. */
export function OnlineGameList() {
  const { t, i18n } = useTranslation()
  const games = useOnlineGames()
  const queue = useReviewQueue()
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }), [i18n.language])
  const fetching = useFetching(games.data ?? [])
  /** The line whose cards are shown. */
  const [unfolded, setUnfolded] = useState<string | null>(null)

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
      <>
        {fetching.bar}
        <p className="text-sm text-muted-foreground" data-testid="online-empty">
          {t('games.online.empty')}{' '}
          <Link to="/settings" className="font-medium text-foreground hover:underline">{t('games.online.toSettings')} ›</Link>
        </p>
        {fetching.dialog}
      </>
    )
  }

  return (
    <>
    {fetching.bar}
    <QueueStatus games={games.data} />
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border text-sm" data-testid="online-games" aria-label={t('games.tabs.online')}>
      {games.data.map((game) => {
        const control = readTimeControl(game.timeControl)
        const time = control === null ? null : 'clock' in control ? control.clock : t('games.online.perMove', { count: control.days })
        const result = outcome(game)
        const site = (
          <a href={game.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 font-medium hover:underline">
            {SITE_NAME[game.source]}
            <ExternalLinkIcon className="size-3.5" aria-hidden />
            <span className="sr-only">{t('games.online.newTab')}</span>
          </a>
        )
        return (
          // On a narrow screen time control and opening drop to a second row, the review to a third.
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
            {/* On a narrow screen the link to the site ends the second row; from "sm" on both links end the line. */}
            <span className="ml-auto flex shrink-0 items-center justify-end gap-3 sm:order-last sm:ml-0 sm:w-36 lg:w-60">
              <Link to="/analysis" search={{ online: game.id }} className="font-medium hover:underline" aria-label={t('games.online.open')}>
                <span className="lg:hidden">{t('games.online.openShort')}</span>
                <span className="hidden lg:inline">{t('games.online.open')}</span>
              </Link>
              <span className="hidden sm:flex">{site}</span>
            </span>
            <span className="flex w-full min-w-0 gap-x-3 text-muted-foreground sm:w-auto sm:flex-1">
              <span className="shrink-0 sm:w-36">{[t(`games.online.timeClass.${game.timeClass}`), time].filter(Boolean).join(' · ')}</span>
              <span className="min-w-0 flex-1 truncate">{[game.eco, game.opening].filter(Boolean).join(' · ') || '–'}</span>
              <span className="shrink-0 text-foreground sm:hidden">{site}</span>
            </span>
            <span className="flex w-full items-center gap-x-3 sm:w-52 sm:shrink-0" data-testid="game-review">
              <ReviewCell game={game} inWork={queue.current === game.id} open={unfolded === game.id} onToggle={() => setUnfolded(unfolded === game.id ? null : game.id)} />
            </span>
            {unfolded === game.id && (game.cards ?? 0) > 0 ? (
              <Suspense fallback={null}>
                <LineCards game={game} />
              </Suspense>
            ) : null}
          </li>
        )
      })}
    </ul>
    {fetching.more}
    {fetching.dialog}
    </>
  )
}

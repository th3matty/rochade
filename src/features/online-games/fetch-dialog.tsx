import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { fetchLatestGames, SITE_NAME, TooManyRequests, UnknownPlayer, type FetchChoice, type Site } from './chesscom'
import { fetchLichessGames, type FetchedGame } from './lichess'
import { addOnlineGames, ONLINE_GAMES_KEY } from './online-games-api'
import { recordAnalysed } from './review-queue'

export type FetchOutcome = { found: number; added: number }
/** `unknown`: the site does not know the name. `busy`: it answered "too many requests". `fetch`: it could not be read. `store`: the games were read but could not be kept. */
export type FetchFailure = 'unknown' | 'busy' | 'fetch' | 'store'

const COUNTS = [50, 100] as const

/**
 * Asks how many games to fetch and whether blitz counts, then reads them (from Chess.com month
 * by month, from Lichess in one request) and stores their lines. A game Lichess has analysed
 * gets its cards at once. Loaded when it is first opened. `months` is the player's list of
 * months on Chess.com.
 */
export function FetchDialog({
  site,
  username,
  months,
  onDone,
  onFailed,
  onCancel,
}: {
  site: Site
  username: string
  months: string[]
  onDone: (outcome: FetchOutcome) => void
  onFailed: (failure: FetchFailure) => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<FetchChoice>({ count: 50, blitz: false })
  /** Set while the games are read: the month or site in work and the games found so far. */
  const [progress, setProgress] = useState<{ from: string; found: number } | null>(null)
  const stop = useRef<AbortController | null>(null)
  // Closing the dialog, by whatever way, ends the reading.
  useEffect(() => () => stop.current?.abort(), [])

  async function start() {
    const controller = new AbortController()
    stop.current = controller
    const monthFormat = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    setProgress({ from: '', found: 0 })
    let games: FetchedGame[]
    try {
      if (site === 'lichess') {
        games = await fetchLichessGames(username, choice, { signal: controller.signal, onProgress: (found) => setProgress({ from: SITE_NAME.lichess, found }) })
      } else {
        const lines = await fetchLatestGames(username, months, choice, {
          signal: controller.signal,
          onProgress: (month, found) => {
            const [year, number] = month.split('/').map(Number)
            setProgress({ from: monthFormat.format(Date.UTC(year, number - 1, 1)), found })
          },
        })
        games = lines.map((game) => ({ game }))
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (!(error instanceof UnknownPlayer)) console.warn('Fetching the games failed.', error)
        onFailed(error instanceof UnknownPlayer ? 'unknown' : error instanceof TooManyRequests ? 'busy' : 'fetch')
      }
      return
    }
    let added: { id: string; url: string }[] = []
    try {
      added = await addOnlineGames(games.map((item) => item.game))
      // A new game that Lichess has analysed is recorded as reviewed before the list shows it.
      const found = new Map(games.map((item) => [item.game.url, item.found]))
      await recordAnalysed(queryClient, added.flatMap(({ id, url }) => (found.get(url) ? [{ id, found: found.get(url)! }] : [])))
      onDone({ found: games.length, added: added.length })
    } catch (error) {
      console.warn('Storing the fetched games failed.', error)
      onFailed('store')
    } finally {
      if (added.length > 0) await queryClient.invalidateQueries({ queryKey: ONLINE_GAMES_KEY })
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('settings.sites.dialog.title', { name: username })}</AlertDialogTitle>
          <AlertDialogDescription>{t('settings.sites.dialog.intro', { kinds: t(`settings.sites.dialog.kinds.${site}`) })}</AlertDialogDescription>
        </AlertDialogHeader>
        {progress === null ? (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('settings.sites.dialog.count')}>
              {COUNTS.map((count) => (
                <Button key={count} type="button" role="radio" aria-checked={choice.count === count} size="sm" variant={choice.count === count ? 'default' : 'outline'} onClick={() => setChoice({ ...choice, count })}>
                  {t('settings.sites.dialog.last', { count })}
                </Button>
              ))}
            </div>
            <label className="flex items-center gap-3">
              <Switch checked={choice.blitz} onCheckedChange={(blitz) => setChoice({ ...choice, blitz })} />
              <span>{t('settings.sites.dialog.blitz')}</span>
            </label>
          </div>
        ) : (
          <p className="text-sm" role="status" data-testid="fetch-progress">
            {progress.from ? t('settings.sites.dialog.progress', { from: progress.from, found: progress.found, count: choice.count }) : t('settings.sites.dialog.starting')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('feedback.cancel')}</AlertDialogCancel>
          <AlertDialogAction disabled={progress !== null} onClick={() => void start()}>
            {t('settings.sites.dialog.start')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

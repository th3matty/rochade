import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { fetchLatestGames, type FetchChoice } from './chesscom'
import { addOnlineGames, ONLINE_GAMES_KEY } from './online-games-api'

export type FetchOutcome = { found: number; added: number }
/** `fetch`: the site could not be read. `store`: the games were read but could not be kept. */
export type FetchFailure = 'fetch' | 'store'

const COUNTS = [50, 100] as const

/**
 * Asks how many games to fetch and whether blitz counts, then reads them month by month and
 * stores their lines. Loaded when it is first opened. `months` is the player's list of months.
 */
export function FetchDialog({
  username,
  months,
  onDone,
  onFailed,
  onCancel,
}: {
  username: string
  months: string[]
  onDone: (outcome: FetchOutcome) => void
  onFailed: (failure: FetchFailure) => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<FetchChoice>({ count: 50, blitz: false })
  /** Set while the games are read: the month in work and the games found so far. */
  const [progress, setProgress] = useState<{ month: string; found: number } | null>(null)
  const stop = useRef<AbortController | null>(null)
  // Closing the dialog, by whatever way, ends the reading.
  useEffect(() => () => stop.current?.abort(), [])

  async function start() {
    const controller = new AbortController()
    stop.current = controller
    const monthFormat = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    setProgress({ month: '', found: 0 })
    let games
    try {
      games = await fetchLatestGames(username, months, choice, {
        signal: controller.signal,
        onProgress: (month, found) => {
          const [year, number] = month.split('/').map(Number)
          setProgress({ month: monthFormat.format(Date.UTC(year, number - 1, 1)), found })
        },
      })
    } catch (error) {
      if (!controller.signal.aborted) {
        console.warn('Fetching the games failed.', error)
        onFailed('fetch')
      }
      return
    }
    try {
      const added = await addOnlineGames(games)
      if (added > 0) await queryClient.invalidateQueries({ queryKey: ONLINE_GAMES_KEY })
      onDone({ found: games.length, added })
    } catch (error) {
      console.warn('Storing the fetched games failed.', error)
      onFailed('store')
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('settings.chesscom.dialog.title', { name: username })}</AlertDialogTitle>
          <AlertDialogDescription>{t('settings.chesscom.dialog.intro')}</AlertDialogDescription>
        </AlertDialogHeader>
        {progress === null ? (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('settings.chesscom.dialog.count')}>
              {COUNTS.map((count) => (
                <Button key={count} type="button" role="radio" aria-checked={choice.count === count} size="sm" variant={choice.count === count ? 'default' : 'outline'} onClick={() => setChoice({ ...choice, count })}>
                  {t('settings.chesscom.dialog.last', { count })}
                </Button>
              ))}
            </div>
            <label className="flex items-center gap-3">
              <Switch checked={choice.blitz} onCheckedChange={(blitz) => setChoice({ ...choice, blitz })} />
              <span>{t('settings.chesscom.dialog.blitz')}</span>
            </label>
          </div>
        ) : (
          <p className="text-sm" role="status" data-testid="fetch-progress">
            {progress.month ? t('settings.chesscom.dialog.progress', { month: progress.month, found: progress.found, count: choice.count }) : t('settings.chesscom.dialog.starting')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('feedback.cancel')}</AlertDialogCancel>
          <AlertDialogAction disabled={progress !== null} onClick={() => void start()}>
            {t('settings.chesscom.dialog.start')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

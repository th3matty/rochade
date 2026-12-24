import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { SITE_NAME, type Site } from './chesscom'
import { fetchGames, readBlitz, saveBlitz, type FetchRequest, type FetchResult } from './fetch-games'

const COUNTS = [50, 100] as const

/**
 * Asks whether blitz counts (and, for a first fetch, how many games), then runs the fetches one
 * after the other: Chess.com month by month, Lichess in one request. The choice of blitz is
 * remembered for each site. Loaded when it is first opened.
 */
export function FetchDialog({
  title,
  intro,
  requests,
  count: fixed,
  onDone,
  onCancel,
}: {
  title: string
  intro: string
  /** One fetch per site. */
  requests: FetchRequest[]
  /** How many games at most from each site; without it the dialog asks for 50 or 100. */
  count?: number
  onDone: (results: FetchResult[]) => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [count, setCount] = useState<number>(fixed ?? 50)
  const [blitz, setBlitz] = useState<Partial<Record<Site, boolean>>>(() => Object.fromEntries(requests.map(({ site }) => [site, readBlitz(site)])))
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
    const results: FetchResult[] = []
    for (const request of requests) {
      saveBlitz(request.site, blitz[request.site] === true)
      const result = await fetchGames(queryClient, request, { count, blitz: blitz[request.site] === true }, {
        signal: controller.signal,
        onProgress: (month, found) => {
          const [year, number] = (month ?? '').split('/').map(Number)
          setProgress({ from: month ? monthFormat.format(Date.UTC(year, number - 1, 1)) : SITE_NAME[request.site], found })
        },
      })
      if (!result) return
      results.push(result)
    }
    onDone(results)
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{intro}</AlertDialogDescription>
        </AlertDialogHeader>
        {progress === null ? (
          <div className="flex flex-col gap-3 text-sm">
            {fixed === undefined ? (
              <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('settings.sites.dialog.count')}>
                {COUNTS.map((option) => (
                  <Button key={option} type="button" role="radio" aria-checked={count === option} size="sm" variant={count === option ? 'default' : 'outline'} onClick={() => setCount(option)}>
                    {t('settings.sites.dialog.last', { count: option })}
                  </Button>
                ))}
              </div>
            ) : null}
            {requests.map(({ site }) => (
              <label key={site} className="flex items-center gap-3">
                <Switch checked={blitz[site] === true} onCheckedChange={(on) => setBlitz({ ...blitz, [site]: on })} />
                <span>{(requests.length > 1 ? `${SITE_NAME[site]}: ` : '') + t('settings.sites.dialog.blitz')}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm" role="status" data-testid="fetch-progress">
            {progress.from ? t('settings.sites.dialog.progress', { from: progress.from, found: progress.found }) : t('settings.sites.dialog.starting')}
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

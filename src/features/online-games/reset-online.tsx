import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { confirmAction, toast } from '@/lib/feedback'
import { SITE_NAME, type Site } from './chesscom'
import { countGameCards, ONLINE_GAMES_KEY, removeOnlineGames, useOnlineGames, type OnlineGameLine } from './online-games-api'
import { pauseReviewQueue, reviewRunning, startReviewQueue } from './review-queue'

const SITES = Object.keys(SITE_NAME) as Site[]

/**
 * A fresh start for the training from online games: after the app's own confirmation, the game
 * lines of the given sites go, with their cards and the learning progress of those cards.
 * Games in the library and cards from repertoires and the book are not touched.
 */
export async function resetOnline(queryClient: QueryClient, t: TFunction, games: OnlineGameLine[], sites: Site[]): Promise<void> {
  const ids = games.filter((game) => sites.includes(game.source)).map((game) => game.id)
  const site = sites.length > 1 ? t('settings.sites.reset.both') : SITE_NAME[sites[0]]
  try {
    const cards = await countGameCards(ids)
    if (!(await confirmAction({ title: t('settings.sites.reset.confirmTitle', { site }), description: t('settings.sites.reset.confirm', { games: ids.length, cards }), confirm: t('settings.sites.reset.go'), destructive: true }))) return
    // A review in work would write to a line that is about to go.
    const reviewing = reviewRunning()
    if (reviewing) pauseReviewQueue()
    try {
      const removed = await removeOnlineGames(ids)
      toast(t('settings.sites.reset.done', { games: ids.length, cards: removed }))
    } finally {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ONLINE_GAMES_KEY }), queryClient.invalidateQueries({ queryKey: ['cards'] })])
      if (reviewing) startReviewQueue(queryClient, true)
    }
  } catch (error) {
    console.warn('The reset of the training from online games failed.', error)
    toast(t('settings.sites.reset.failed'), 'error')
  }
}

/** The reset for one site or for all, offered for the sites that have games here. */
export function ResetOnline() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const games = useOnlineGames().data ?? []
  const present = SITES.filter((site) => games.some((game) => game.source === site))
  if (present.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5 border-t pt-3">
      <p className="text-sm font-medium">{t('settings.sites.reset.title')}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('settings.sites.reset.title')}>
        {present.map((site) => (
          <Button key={site} size="sm" variant="outline" onClick={() => void resetOnline(queryClient, t, games, [site])}>{SITE_NAME[site]}</Button>
        ))}
        {present.length > 1 ? <Button size="sm" variant="outline" onClick={() => void resetOnline(queryClient, t, games, present)}>{t('settings.sites.reset.both')}</Button> : null}
      </div>
    </div>
  )
}

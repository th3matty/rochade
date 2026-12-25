import { useTranslation } from 'react-i18next'
import { MOST_GAME_CARDS, MOST_GAME_LINES } from './limits'
import { useOnlineCardCount } from './online-games-api'

/** How many of the cards from online games the account may hold are in use, and what happens at the limits. */
export function OnlineLimits() {
  const { t, i18n } = useTranslation()
  const used = useOnlineCardCount().data
  if (used === undefined) return null
  const number = new Intl.NumberFormat(i18n.language)
  return (
    <p className="text-sm text-muted-foreground" data-testid="online-limits">
      <span className="font-medium text-foreground">{t('settings.sites.limits.cards', { used: number.format(used), most: number.format(MOST_GAME_CARDS) })}</span>{' '}
      {t('settings.sites.limits.rule', { lines: MOST_GAME_LINES })}
    </p>
  )
}

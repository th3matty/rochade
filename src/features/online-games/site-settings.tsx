import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { readAccountText, saveAccountText } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { listArchives, SITE_NAME, TooManyRequests, UnknownPlayer, type Site } from './chesscom'
import type { FetchFailure, FetchOutcome } from './fetch-games'
import { MOST_GAME_LINES } from './limits'
import { useOnlineGames } from './online-games-api'
import { resetOnline } from './reset-online'

// The dialog and the reading of the games are fetched when the dialog is first opened.
const FetchDialog = lazy(() => import('./fetch-dialog').then((module) => ({ default: module.FetchDialog })))

type State =
  | { kind: 'idle' | 'checking' | FetchFailure }
  | { kind: 'asking'; months: string[] }
  | ({ kind: 'done' } & FetchOutcome)

/** The username on one of the chess sites, kept with the account, and the way to fetch the latest games played under it. */
export function SiteSettings({ site }: { site: Site }) {
  const { t } = useTranslation()
  const userId = useAuth().session?.user.id
  const [name, setName] = useState(() => readAccountText(site))
  const [state, setState] = useState<State>({ kind: 'idle' })
  const trimmed = name.trim()
  const queryClient = useQueryClient()
  const games = useOnlineGames().data ?? []
  // The games here were fetched under another name: a fresh start may be wanted.
  const fetchedAs = games.find((game) => game.source === site && game.player && trimmed && game.player !== trimmed.toLowerCase())?.player

  async function check() {
    // Lichess answers with the games in one request; whether it knows the name shows then.
    if (site === 'lichess') return setState({ kind: 'asking', months: [] })
    setState({ kind: 'checking' })
    try {
      // Asking for the months also tells whether the site knows the name.
      setState({ kind: 'asking', months: await listArchives(trimmed) })
    } catch (error) {
      if (!(error instanceof UnknownPlayer)) console.warn('Asking Chess.com for the months failed.', error)
      setState({ kind: error instanceof UnknownPlayer ? 'unknown' : error instanceof TooManyRequests ? 'busy' : 'fetch' })
    }
  }

  const failed = state.kind === 'unknown' || state.kind === 'busy' || state.kind === 'fetch' || state.kind === 'store'
  const label = t('settings.sites.name', { site: SITE_NAME[site] })
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${site}-name`} className="text-sm font-medium">{label}</label>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed && state.kind !== 'checking') void check()
        }}
      >
        <Input
          className="min-w-0 flex-1 basis-48"
          id={`${site}-name`}
          aria-invalid={failed || undefined}
          aria-describedby={`${site}-message`}
          placeholder={t('settings.sites.placeholder')}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={50}
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            saveAccountText(userId, site, event.target.value.trim())
            setState({ kind: 'idle' })
          }}
        />
        <Button type="submit" disabled={!trimmed || state.kind === 'checking'}>
          {state.kind === 'checking' ? t('settings.sites.checking') : t('settings.sites.fetch')}
        </Button>
      </form>
      <div id={`${site}-message`} className="text-sm empty:hidden">
        {failed ? <p role="alert" className="text-destructive">{t(`settings.sites.error.${state.kind}`, { name: trimmed, site: SITE_NAME[site] })}</p> : null}
        {state.kind === 'done' ? (
          <p role="status">
            {state.found === 0 ? t('settings.sites.none') : t('settings.sites.done', { found: state.found, added: state.added })}{' '}
            {state.left > 0 ? `${t('settings.sites.left', { left: state.left, most: MOST_GAME_LINES })} ` : null}
            {state.found > 0 ? <Link to="/games" className="font-medium hover:underline">{t('settings.sites.toGames')} ›</Link> : null}
          </p>
        ) : null}
      </div>
      {fetchedAs ? (
        <p className="text-sm text-muted-foreground" data-testid={`${site}-other-name`}>
          {t('settings.sites.reset.otherName', { name: fetchedAs })}{' '}
          <button type="button" className="font-medium text-foreground hover:underline" onClick={() => void resetOnline(queryClient, t, games, [site])}>
            {t('settings.sites.reset.confirmTitle', { site: SITE_NAME[site] })}
          </button>
        </p>
      ) : null}
      {state.kind === 'asking' ? (
        <Suspense fallback={null}>
          <FetchDialog
            title={t('settings.sites.dialog.title', { name: trimmed })}
            intro={t('settings.sites.dialog.intro', { kinds: t(`settings.sites.dialog.kinds.${site}`) })}
            requests={[{ site, username: trimmed, months: site === 'chesscom' ? state.months : undefined }]}
            onDone={([result]) => setState(result.outcome ? { kind: 'done', ...result.outcome } : { kind: result.failure! })}
            onCancel={() => setState({ kind: 'idle' })}
          />
        </Suspense>
      ) : null}
    </div>
  )
}

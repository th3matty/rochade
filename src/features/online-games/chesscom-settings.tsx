import { Link } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { readAccountText, saveAccountText } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { listArchives, UnknownPlayer } from './chesscom'
import type { FetchOutcome } from './fetch-dialog'

// The dialog and the reading of the games are fetched when the dialog is first opened.
const FetchDialog = lazy(() => import('./fetch-dialog').then((module) => ({ default: module.FetchDialog })))

type State =
  | { kind: 'idle' | 'checking' | 'unknown' | 'fetch' | 'store' }
  | { kind: 'asking'; months: string[] }
  | ({ kind: 'done' } & FetchOutcome)

/** The Chess.com username, kept with the account, and the way to fetch the latest games played under it. */
export function ChesscomSettings() {
  const { t } = useTranslation()
  const userId = useAuth().session?.user.id
  const [name, setName] = useState(() => readAccountText('chesscom'))
  const [state, setState] = useState<State>({ kind: 'idle' })
  const trimmed = name.trim()

  async function check() {
    setState({ kind: 'checking' })
    try {
      // Asking for the months also tells whether the site knows the name.
      setState({ kind: 'asking', months: await listArchives(trimmed) })
    } catch (error) {
      if (!(error instanceof UnknownPlayer)) console.warn('Asking Chess.com for the months failed.', error)
      setState({ kind: error instanceof UnknownPlayer ? 'unknown' : 'fetch' })
    }
  }

  const failed = state.kind === 'unknown' || state.kind === 'fetch' || state.kind === 'store'
  return (
    <>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (trimmed && state.kind !== 'checking') void check()
        }}
      >
        <Input
          className="min-w-0 flex-1 basis-48"
          aria-label={t('settings.chesscom.title')}
          aria-invalid={failed || undefined}
          aria-describedby="chesscom-message"
          placeholder={t('settings.chesscom.placeholder')}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={50}
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            saveAccountText(userId, 'chesscom', event.target.value.trim())
            setState({ kind: 'idle' })
          }}
        />
        <Button type="submit" disabled={!trimmed || state.kind === 'checking'}>
          {state.kind === 'checking' ? t('settings.chesscom.checking') : t('settings.chesscom.fetch')}
        </Button>
      </form>
      <div id="chesscom-message" className="text-sm empty:hidden">
        {failed ? <p role="alert" className="text-destructive">{t(`settings.chesscom.error.${state.kind}`, { name: trimmed })}</p> : null}
        {state.kind === 'done' ? (
          <p role="status">
            {state.found === 0 ? t('settings.chesscom.none') : t('settings.chesscom.done', { found: state.found, added: state.added })}{' '}
            {state.found > 0 ? <Link to="/games" className="font-medium hover:underline">{t('settings.chesscom.toGames')} ›</Link> : null}
          </p>
        ) : null}
      </div>
      {state.kind === 'asking' ? (
        <Suspense fallback={null}>
          <FetchDialog
            username={trimmed}
            months={state.months}
            onDone={(outcome) => setState({ kind: 'done', ...outcome })}
            onFailed={(failure) => setState({ kind: failure })}
            onCancel={() => setState({ kind: 'idle' })}
          />
        </Suspense>
      ) : null}
    </>
  )
}

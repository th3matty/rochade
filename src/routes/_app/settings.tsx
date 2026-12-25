import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  checkFullBuild,
  downloadFullBuild,
  FULL_BUILD_BYTES,
  fullBuildDownloaded,
  fullBuildKnownAvailable,
  readEngineChoice,
  storeEngineChoice,
} from '@/features/engine/engine-settings'
import { needsIsolation, resolveBuild, type EngineChoice } from '@/features/engine/uci'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { savePlayerNames, useAccountVersion } from '@/features/account/account-sync'
import { useAuth } from '@/features/auth/auth-context'
import { readPlayerNames } from '@/features/games/my-color'
import { OnlineLimits } from '@/features/online-games/online-limits'
import { ResetOnline } from '@/features/online-games/reset-online'
import { SiteSettings } from '@/features/online-games/site-settings'
import { setTheme, THEMES, useTheme } from '@/lib/theme'

export const Route = createFileRoute('/_app/settings')({ component: Settings })

const CHOICES: readonly EngineChoice[] = ['auto', 'lite-single', 'lite', 'full']

/** The names as typed; they are kept in this browser at once and sent to the account. */
function NamesInput() {
  const { t } = useTranslation()
  const userId = useAuth().session?.user.id
  const [names, setNames] = useState(readPlayerNames)
  return (
    <Input
      aria-label={t('settings.names.title')}
      placeholder={t('settings.names.placeholder')}
      value={names}
      onChange={(event) => {
        setNames(event.target.value)
        savePlayerNames(userId, event.target.value)
      }}
    />
  )
}

function Settings() {
  const { t, i18n } = useTranslation()
  const english = i18n.resolvedLanguage === 'en'
  const [choice, setChoice] = useState<EngineChoice>(readEngineChoice)
  const theme = useTheme()
  // Names arriving from the account replace what the field shows.
  const synced = useAccountVersion()
  const [fullAvailable, setFullAvailable] = useState(fullBuildKnownAvailable)
  const isolated = window.crossOriginIsolated
  const cores = navigator.hardwareConcurrency || 1

  useEffect(() => {
    let current = true
    void checkFullBuild().then((available) => current && setFullAvailable(available))
    return () => {
      current = false
    }
  }, [])

  /** Why a build cannot be chosen here, or null when it can. */
  function blocked(option: EngineChoice): string | null {
    if (option === 'auto') return null
    if (needsIsolation(option) && !isolated) return t('settings.engine.notIsolated')
    if (option === 'full' && !fullAvailable) return t('settings.engine.fullMissing')
    return null
  }

  // The full build: whether this browser has it, and a download in progress.
  const [full, setFull] = useState<{ state: 'unknown' | 'missing' | 'loading' | 'ready' | 'failed'; received: number }>({ state: 'unknown', received: 0 })
  const [saved, setSaved] = useState(false)
  const download = useRef<AbortController | null>(null)
  useEffect(() => {
    let current = true
    void fullBuildDownloaded().then((has) => current && setFull((now) => (now.state === 'unknown' ? { state: has ? 'ready' : 'missing', received: 0 } : now)))
    return () => {
      current = false
      // Leaving the page stops a download; what has arrived is not kept.
      download.current?.abort()
    }
  }, [])

  function startDownload() {
    download.current?.abort()
    const controller = new AbortController()
    download.current = controller
    setFull({ state: 'loading', received: 0 })
    downloadFullBuild((received) => setFull({ state: 'loading', received }), controller.signal).then(
      () => setFull({ state: 'ready', received: FULL_BUILD_BYTES }),
      () => !controller.signal.aborted && setFull({ state: 'failed', received: 0 }),
    )
  }

  function choose(option: EngineChoice) {
    storeEngineChoice(option)
    setChoice(option)
    setSaved(true)
    // Choosing the full build fetches it right away, so the wait happens here and is visible.
    if (option === 'full' && (full.state === 'missing' || full.state === 'failed')) startDownload()
  }

  const megabytes = (bytes: number) => Math.round(bytes / 1_000_000)
  const share = Math.min(99, Math.round((full.received / FULL_BUILD_BYTES) * 100))

  const running = resolveBuild(choice, { isolated, cores, fullAvailable })

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('settings.title')}</h1>
      <section className="flex flex-col gap-2 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium" id="theme-title">{t('settings.theme.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.theme.intro')}</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby="theme-title">
          {THEMES.map((option) => (
            <Button key={option} type="button" role="radio" aria-checked={theme === option} size="sm" variant={theme === option ? 'default' : 'outline'} onClick={() => setTheme(option)}>
              {t(`settings.theme.option.${option}`)}
            </Button>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium">{t('settings.language.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.language.intro')}</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span lang="de" className={english ? 'text-muted-foreground' : 'font-medium'}>Deutsch</span>
          <Switch aria-label={t('settings.language.english')} checked={english} onCheckedChange={(on) => void i18n.changeLanguage(on ? 'en' : 'de')} />
          <span lang="en" className={english ? 'font-medium' : 'text-muted-foreground'}>English</span>
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium">{t('settings.names.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.names.intro')}</p>
        </div>
        <NamesInput key={synced} />
      </section>
      <section className="flex flex-col gap-3 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium">{t('settings.sites.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.sites.intro')}</p>
        </div>
        <SiteSettings key={`chesscom-${synced}`} site="chesscom" />
        <SiteSettings key={`lichess-${synced}`} site="lichess" />
        <OnlineLimits />
        <ResetOnline />
      </section>
      <section className="flex flex-col gap-3 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium">{t('settings.engine.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.engine.intro')}</p>
        </div>
        <div role="radiogroup" aria-label={t('settings.engine.title')} className="flex flex-col gap-2">
          {CHOICES.map((option) => {
            const reason = blocked(option)
            return (
              <label key={option} className={`flex items-start gap-3 rounded-md border p-3 text-sm ${reason ? 'opacity-60' : 'cursor-pointer'}`} data-testid={`engine-${option}`}>
                <input type="radio" name="engine" className="mt-1" checked={choice === option} disabled={reason !== null} onChange={() => choose(option)} />
                <span>
                  <span className="font-medium">{t(`settings.engine.option.${option}.name`)}</span>
                  <span className="block text-muted-foreground">{t(`settings.engine.option.${option}.about`)}</span>
                  {reason ? <span className="block text-xs">{reason}</span> : null}
                </span>
              </label>
            )
          })}
        </div>
        {choice === 'full' && fullAvailable && isolated ? (
          <div className="flex flex-col gap-1.5 rounded-md border p-3 text-sm" data-testid="engine-download" role="status">
            {full.state === 'loading' ? (
              <>
                <p>{t('settings.engine.download.loading', { done: megabytes(full.received), total: megabytes(FULL_BUILD_BYTES), share })}</p>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} aria-label={t('settings.engine.download.label')}>
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${share}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">{t('settings.engine.download.stay')}</p>
              </>
            ) : null}
            {full.state === 'ready' ? <p>{t('settings.engine.download.ready')}</p> : null}
            {full.state === 'missing' ? (
              <div className="flex flex-wrap items-center gap-2">
                <p>{t('settings.engine.download.missing', { total: megabytes(FULL_BUILD_BYTES) })}</p>
                <Button size="sm" onClick={startDownload}>{t('settings.engine.download.start')}</Button>
              </div>
            ) : null}
            {full.state === 'failed' ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-destructive">{t('settings.engine.download.failed')}</p>
                <Button size="sm" variant="outline" onClick={startDownload}>{t('settings.engine.download.retry')}</Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {saved ? <p className="text-sm text-muted-foreground" role="status" data-testid="engine-saved">{t('settings.engine.saved')}</p> : null}
        <p className="text-sm" data-testid="engine-running">
          {t('settings.engine.running', { build: t(`analysis.build.${running}`) })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('settings.engine.machine', { count: cores })} {isolated ? t('settings.engine.isolated') : t('settings.engine.notIsolated')}
        </p>
      </section>
    </div>
  )
}

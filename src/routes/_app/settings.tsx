import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { checkFullBuild, fullBuildKnownAvailable, readEngineChoice, storeEngineChoice } from '@/features/engine/engine-settings'
import { needsIsolation, resolveBuild, type EngineChoice } from '@/features/engine/uci'
import { Input } from '@/components/ui/input'
import { readPlayerNames, storePlayerNames } from '@/features/games/my-color'

export const Route = createFileRoute('/_app/settings')({ component: Settings })

const CHOICES: readonly EngineChoice[] = ['auto', 'lite-single', 'lite', 'full']

function Settings() {
  const { t } = useTranslation()
  const [choice, setChoice] = useState<EngineChoice>(readEngineChoice)
  const [names, setNames] = useState(readPlayerNames)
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

  function choose(option: EngineChoice) {
    storeEngineChoice(option)
    setChoice(option)
  }

  const running = resolveBuild(choice, { isolated, cores, fullAvailable })

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('settings.title')}</h1>
      <section className="flex flex-col gap-2 rounded-lg border p-4">
        <div>
          <h2 className="text-sm font-medium">{t('settings.names.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('settings.names.intro')}</p>
        </div>
        <Input
          aria-label={t('settings.names.title')}
          placeholder={t('settings.names.placeholder')}
          value={names}
          onChange={(event) => {
            setNames(event.target.value)
            storePlayerNames(event.target.value)
          }}
        />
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

import { useEffect, useRef, useState } from 'react'
import { Engine } from './engine'
import { fullBuildKnownAvailable, readEngineChoice } from './engine-settings'
import { chooseThreads, resolveBuild, type EngineBuild, type EngineInfo } from './uci'

export type AnalysisState = {
  status: 'off' | 'loading' | 'running' | 'error'
  build: EngineBuild
  /** Latest result for `fen`; null until the engine reports its first line. */
  info: EngineInfo | null
}

/** The engine build and thread count to run: the one chosen in the settings where this page can run it, otherwise the one that fits the machine. */
export function detectBuild(): { build: EngineBuild; threads: number } {
  const cores = navigator.hardwareConcurrency || 1
  const build = resolveBuild(readEngineChoice(), { isolated: window.crossOriginIsolated, cores, fullAvailable: fullBuildKnownAvailable() })
  return { build, threads: chooseThreads(build, cores) }
}

/** Runs the engine on `fen` while `enabled`. The engine is downloaded on first use, not with the app. */
export function useAnalysis(fen: string, enabled: boolean): AnalysisState {
  const engineRef = useRef<Engine | null>(null)
  const [{ build, threads }] = useState(detectBuild)
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [result, setResult] = useState<{ fen: string; info: EngineInfo } | null>(null)

  useEffect(() => {
    if (!enabled) {
      engineRef.current?.stop()
      return
    }
    let engine = engineRef.current
    if (!engine) {
      const created = new Engine(build, threads)
      engine = created
      engineRef.current = created
      setLoad('loading')
      created.whenReady().then(
        () => engineRef.current === created && setLoad('ready'),
        () => engineRef.current === created && setLoad('error'),
      )
    }
    engine.analyse(fen, (info) => setResult({ fen, info }))
  }, [fen, enabled, build, threads])

  // Clearing the ref matters: React StrictMode unmounts and remounts once in development,
  // and a terminated worker must not be reused.
  useEffect(
    () => () => {
      engineRef.current?.dispose()
      engineRef.current = null
    },
    [],
  )

  const status = !enabled ? 'off' : load === 'ready' ? 'running' : load
  return { status, build, info: enabled && result && result.fen === fen ? result.info : null }
}

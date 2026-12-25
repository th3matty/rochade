import { useEffect, useRef, useState } from 'react'
import { viewPosition, type PositionView } from '@/features/board/position'
import { Engine } from '@/features/engine/engine'
import { scoreForWhite } from '@/features/engine/uci'
import { detectBuild } from '@/features/engine/use-analysis'
import { useSaveAnalysis, useStoredAnalysis } from '@/features/games/games-api'
import { markMoves, summarize, terminalScore, type PlyEval } from './review'

/** Deep enough to find tactical errors, shallow enough to review a long game in a minute or two. */
export const REVIEW_DEPTH = 16

type Options = {
  /** Positions of the main line, starting position first. */
  fens: string[]
  /** Ply of the first move of the main line. */
  firstPly: number
  /** Changes whenever another game is loaded. */
  version: number
  /** Library game on the board; its review is read from and saved to the database. */
  gameId?: string
  /** A review made elsewhere (the analysis of Lichess); shown until a review is run here. */
  given?: PlyEval[] | null
}

export type Review = {
  status: 'idle' | 'running' | 'done' | 'error'
  /** One evaluation per position; null until a review exists. */
  evals: PlyEval[] | null
  depth: number
  progress: { done: number; total: number } | null
  /** True when the review ran but could not be stored. */
  saveFailed: boolean
  /** The evaluations shown are the ones given, not from a review here. */
  given: boolean
  start: () => void
}

/** Reviews the main line with its own engine instance and keeps the result with the game. */
export function useReview({ fens, firstPly, version, gameId, given }: Options): Review {
  const stored = useStoredAnalysis(gameId)
  const save = useSaveAnalysis()
  const [local, setLocal] = useState<{ version: number; evals: PlyEval[] } | null>(null)
  const [run, setRun] = useState<{ version: number; done: number; total: number; failed: boolean } | null>(null)
  const engineRef = useRef<Engine | null>(null)

  // A running review is abandoned when another game is loaded or the page is left.
  useEffect(
    () => () => {
      engineRef.current?.dispose()
      engineRef.current = null
    },
    [version],
  )

  async function start() {
    if (engineRef.current || fens.length < 2) return
    const { build, threads } = detectBuild()
    const engine = new Engine(build, threads)
    engineRef.current = engine
    const abandoned = () => engineRef.current !== engine
    setRun({ version, done: 0, total: fens.length, failed: false })
    try {
      await engine.whenReady()
      const evals: PlyEval[] = []
      for (const fen of fens) {
        const view = viewPosition(fen) as PositionView
        const over = terminalScore(view)
        if (over) {
          evals.push({ score: over })
        } else {
          const info = await engine.evaluate(fen, REVIEW_DEPTH)
          if (abandoned()) return
          if (!info) throw new Error('The engine returned no evaluation')
          evals.push({ score: scoreForWhite(info.score, view.turn), best: info.pv[0] })
        }
        setRun({ version, done: evals.length, total: fens.length, failed: false })
      }
      setLocal({ version, evals })
      setRun(null)
      if (gameId) {
        const summary = summarize(markMoves(evals, firstPly), firstPly)
        save.mutate({ gameId, engine: `stockfish-19-${build}`, depth: REVIEW_DEPTH, evals, summary })
      }
    } catch {
      if (!abandoned()) setRun({ version, done: 0, total: fens.length, failed: true })
    } finally {
      if (!abandoned()) {
        engine.dispose()
        engineRef.current = null
      }
    }
  }

  const running = run && run.version === version ? run : null
  const fresh = local && local.version === version ? local.evals : null
  // A stored review only fits while the main line still has the positions it was made for.
  const kept = gameId && stored.data && stored.data.evals.length <= fens.length ? stored.data : null
  const outside = !fresh && !kept && given && given.length <= fens.length ? given : null
  const evals = fresh ?? kept?.evals ?? outside

  return {
    status: running ? (running.failed ? 'error' : 'running') : evals ? 'done' : 'idle',
    evals,
    depth: fresh ? REVIEW_DEPTH : (kept?.depth ?? REVIEW_DEPTH),
    progress: running && !running.failed ? { done: running.done, total: running.total } : null,
    saveFailed: save.isError && fresh !== null,
    given: outside !== null,
    start: () => void start(),
  }
}

import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { REVIEW_DEPTH } from '@/features/analysis/use-review'
import { lineToSan, viewPosition } from '@/features/board/position'
import { Engine } from '@/features/engine/engine'
import { detectBuild } from '@/features/engine/use-analysis'
import { reviewRunning } from '@/features/online-games/review-queue'
import { centipawns, MOST_EVAL_BYTES, spotsOf, stepSan, unevaluated, type Evals, type PositionEval, type Spot } from './ground'
import type { Report } from './report'
import { OPENING_REPORT_KEY, saveEvals, type OpeningReport } from './report-api'

/**
 * Evaluates the positions of the opening report with the browser's own engine, most reached
 * first. One run for the whole app: it is started from the "Openings" tab and goes on while the
 * app stays open, whatever page is shown. What is found is stored every minute, so closing the
 * app loses at most a minute; the next visit goes on where the stored evaluations end.
 */

export type EvaluationState = {
  status: 'idle' | 'running' | 'paused' | 'failed' | 'full'
  /** Why the run stopped: the engine, or the database. */
  failure?: 'engine' | 'store'
}

let state: EvaluationState = { status: 'idle' }
const listeners = new Set<() => void>()
/** The engine of the run. Replaced or cleared, the run it belonged to ends. */
let engine: Engine | null = null
/** What the running or last run found and has not stored yet, to store it when the run is paused. */
let unsaved: { owner: string; evals: Evals } | null = null

function set(next: EvaluationState): void {
  state = next
  for (const listener of listeners) listener()
}

export function useReportEvaluation(): EvaluationState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}

class Stopped extends Error {}

/** How often the evaluations are stored while the run goes on, in milliseconds. */
const STORE_EVERY = 60_000
/** How long the run waits before it looks again whether the review of the fetched games is over. */
const REVIEW_WAIT = 3_000

const current = (queryClient: QueryClient) => queryClient.getQueryData<OpeningReport | null | false>(OPENING_REPORT_KEY) || null

const spotsKnown = new WeakMap<Report, Spot[]>()

/** The positions of a report the engine looks at; worked out once for each report. */
export function reportSpots(report: Report): Spot[] {
  let spots = spotsKnown.get(report)
  if (!spots) spotsKnown.set(report, (spots = spotsOf(report)))
  return spots
}

/** The positions the engine still has to look at. */
export function waitingSpots(report: OpeningReport): Spot[] {
  const evals = report.evals
  return evals ? reportSpots(report.report).filter((spot) => unevaluated(spot, evals)) : []
}

/** The engine's move in a position and what every own move played there is worth to the player. */
async function evaluate(running: Engine, spot: Spot): Promise<PositionEval> {
  const search = async (fen: string) => {
    const info = await running.evaluate(fen, REVIEW_DEPTH)
    if (engine !== running) throw new Stopped()
    if (!info) throw new Error('The engine returned no evaluation')
    return info
  }
  const info = await search(spot.fen)
  const best = lineToSan(spot.fen, info.pv.slice(0, 1)).at(0)?.replace(/[+#]$/, '')
  if (!best) throw new Error('The engine named no move')
  const entry: PositionEval = [best, centipawns(info.score)]
  for (const [san] of spot.row[1]) {
    if (san === best) continue
    const after = stepSan(spot.fen, san)?.after
    const view = after ? viewPosition(after) : null
    if (!after || !view) continue
    // The game is over after the move: mate, or a draw by stalemate. Otherwise the opponent's view is turned around.
    const cp = view.dests.size === 0 ? (view.inCheck ? 10_000 : 0) : -centipawns((await search(after)).score)
    entry.push(san, cp)
  }
  return entry
}

async function run(queryClient: QueryClient, running: Engine, owner: string): Promise<void> {
  let step: EvaluationState['failure'] = 'engine'
  let stored = Date.now()
  const store = async (evals: Evals) => {
    await saveEvals(owner, evals)
    if (unsaved?.evals === evals) unsaved = null
    stored = Date.now()
  }
  try {
    await running.whenReady()
    for (;;) {
      // One engine at a time: the review of the fetched games goes first.
      while (reviewRunning() && engine === running) await new Promise((resolve) => setTimeout(resolve, REVIEW_WAIT))
      if (engine !== running) return
      const report = current(queryClient)
      // The report went, or is another account's: nothing to go on with.
      if (!report?.evals || report.owner !== owner) break
      const spot = waitingSpots(report).at(0)
      if (!spot) break
      step = 'engine'
      const entry = await evaluate(running, spot)
      // The report as it stands now: it may have been built again meanwhile.
      const latest = current(queryClient)
      if (!latest?.evals || latest.owner !== owner) break
      // A report read again from the database does not know yet what was found in the last minute.
      const evals = { ...latest.evals, ...(unsaved?.owner === owner ? unsaved.evals : {}), [spot.key]: entry }
      if (JSON.stringify(evals).length > MOST_EVAL_BYTES) {
        step = 'store'
        if (unsaved) await store(unsaved.evals)
        if (engine === running) set({ status: 'full' })
        return
      }
      unsaved = { owner, evals }
      queryClient.setQueryData<OpeningReport | null | false>(OPENING_REPORT_KEY, (held) => (held && held.owner === owner ? { ...held, evals } : held))
      step = 'store'
      if (Date.now() - stored >= STORE_EVERY) await store(evals)
    }
    step = 'store'
    if (unsaved) await store(unsaved.evals)
    if (engine === running) set({ status: 'idle' })
  } catch (error) {
    if (error instanceof Stopped || engine !== running) return
    console.warn(`The evaluation of the opening report stopped (${step}).`, error)
    set({ status: 'failed', failure: step })
  } finally {
    running.dispose()
    if (engine === running) engine = null
  }
}

/** Starts the run unless it runs, was paused or stopped, or has nothing to do. `resume` also starts it after a pause or a failure. */
export function startReportEvaluation(queryClient: QueryClient, resume = false): void {
  if (engine || (!resume && state.status !== 'idle')) return
  const report = current(queryClient)
  if (!report || waitingSpots(report).length === 0) return
  const { build, threads } = detectBuild()
  engine = new Engine(build, threads)
  set({ status: 'running' })
  void run(queryClient, engine, report.owner)
}

/** Stops the run until it is resumed and stores what it found; the position in work is started again then. */
export function pauseReportEvaluation(): void {
  const running = engine
  engine = null
  running?.dispose()
  set({ status: 'paused' })
  const found = unsaved
  if (found) void saveEvals(found.owner, found.evals).then(() => (unsaved === found ? (unsaved = null) : null), (error: unknown) => console.warn('The evaluations of the opening report could not be stored.', error))
}

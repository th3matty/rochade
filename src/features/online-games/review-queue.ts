import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { terminalScore, type PlyEval } from '@/features/analysis/review'
import { REVIEW_DEPTH } from '@/features/analysis/use-review'
import { viewPosition } from '@/features/board/position'
import { Engine } from '@/features/engine/engine'
import { scoreForWhite } from '@/features/engine/uci'
import { detectBuild } from '@/features/engine/use-analysis'
import type { MonthCache } from './chesscom'
import { ALSO_LINES, alsoGood, chooseCards, positionRef, readGameLine, type Found, type GameLine } from './game-cards'
import { readOnlinePgn } from './open-game'
import { addGameCards, ONLINE_GAMES_KEY, saveReview, type OnlineGameLine, type ReviewOutcome } from './online-games-api'

/**
 * Reviews the fetched games that wait for it, newest first, with the browser's own engine, and
 * makes cards from own mistakes. One queue for the whole app: it is started from the "Online
 * games" tab and goes on while the app stays open, whatever page is shown. Each game is
 * recorded when it is done, so closing the app loses at most the game in work. A game that
 * Lichess has analysed never waits here: the fetch records it from that analysis.
 */

export type QueueState = {
  status: 'idle' | 'running' | 'paused' | 'failed'
  /** Why the queue stopped: the site, the engine, or the database. */
  failure?: 'fetch' | 'engine' | 'store'
  /** The game in work. */
  current?: string
  /** Games reviewed since the app was opened and the time they took, for the average. */
  reviewed: number
  seconds: number
}

let state: QueueState = { status: 'idle', reviewed: 0, seconds: 0 }
const listeners = new Set<() => void>()
/** The engine of the running queue. Replaced or cleared, the run it belonged to ends. */
let engine: Engine | null = null
/** Games recorded since the app was opened. A list loaded a moment too early may still show one as waiting. */
const recorded = new Set<string>()

/**
 * Games whose review failed since the app was opened. They wait behind the others, so that one
 * game that cannot be reviewed or recorded does not hold up the rest.
 */
const failed = new Set<string>()

function set(next: Partial<QueueState>): void {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

export function useReviewQueue(): QueueState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}

/** The games still to review, as the list holds them: newest first. */
export function waiting(games: OnlineGameLine[] | undefined): OnlineGameLine[] {
  return (games ?? []).filter((game) => game.reviewedAt === null && !recorded.has(game.id))
}

class Stopped extends Error {}

/** What Postgres answers when a card names a game line that is not there. */
const LINE_GONE = '23503'

async function evaluate(running: Engine, line: GameLine): Promise<PlyEval[]> {
  const evals: PlyEval[] = []
  for (const fen of line.fens) {
    const view = viewPosition(fen)
    if (!view) throw new Error(`Not a position: ${fen}`)
    const over = terminalScore(view)
    if (over) {
      evals.push({ score: over })
      continue
    }
    const info = await running.evaluate(fen, REVIEW_DEPTH)
    if (engine !== running) throw new Stopped()
    if (!info) throw new Error('The engine returned no evaluation')
    evals.push({ score: scoreForWhite(info.score, view.turn), best: info.pv.at(0) })
  }
  return evals
}

/**
 * Stores the cards a review found and records the review on the game's line. `found` is null
 * for a game its site no longer returns.
 */
async function recordReview(queryClient: QueryClient, id: string, found: Found | null): Promise<void> {
  let outcome: ReviewOutcome = null
  /** Other lines whose cards made room for the new ones. */
  let fewer: { id: string; cards: number }[] = []
  if (found) {
    const rows = await Promise.all(found.cards.map(async ({ position, also, ...card }) => ({ ...card, ...(also.length > 0 ? { also } : {}), ref_id: await positionRef(position), online_game_id: id })))
    try {
      const stored = await addGameCards(rows)
      outcome = { ...found.marks, cards: stored.added }
      fewer = stored.lines
    } catch (error) {
      // The line went while its game was in work (the limit on game lines pushed it out): nothing is left to record.
      if ((error as { code?: string }).code !== LINE_GONE) throw error
      recorded.add(id)
      queryClient.setQueryData<OnlineGameLine[]>(ONLINE_GAMES_KEY, (games) => games?.filter((item) => item.id !== id))
      return
    }
  }
  const saved = await saveReview(id, outcome)
  recorded.add(id)
  const counts = new Map(fewer.map((line) => [line.id, line.cards]))
  queryClient.setQueryData<OnlineGameLine[]>(ONLINE_GAMES_KEY, (games) => games?.map((item) => (item.id === id ? { ...item, ...saved } : counts.has(item.id) ? { ...item, cards: counts.get(item.id) } : item)))
  if (outcome && (outcome.cards > 0 || fewer.length > 0)) void queryClient.invalidateQueries({ queryKey: ['cards'] })
}

/** How many games are recorded at a time when a fetch brings their reviews along. */
const TOGETHER = 5

/**
 * Records games whose review was made elsewhere (the analysis of Lichess). The queue leaves
 * them alone from the start; one that could not be recorded waits for the review here.
 */
export async function recordAnalysed(queryClient: QueryClient, games: { id: string; found: Found }[]): Promise<void> {
  const open = new Set(games.map((game) => game.id))
  for (const id of open) recorded.add(id)
  try {
    for (let from = 0; from < games.length; from += TOGETHER) {
      await Promise.all(
        games.slice(from, from + TOGETHER).map(async (game) => {
          await recordReview(queryClient, game.id, game.found)
          open.delete(game.id)
        }),
      )
    }
  } catch (error) {
    for (const id of open) recorded.delete(id)
    throw error
  }
}

async function run(queryClient: QueryClient, running: Engine): Promise<void> {
  const months: MonthCache = new Map()
  let step: QueueState['failure'] = 'engine'
  /** The game in work, to send it to the back when its review fails. */
  let inWork: string | undefined
  try {
    await running.whenReady()
    for (;;) {
      if (engine !== running) return
      const open = waiting(queryClient.getQueryData<OnlineGameLine[]>(ONLINE_GAMES_KEY))
      // Newest first; the games that failed before come after all others, and then get another try.
      const game = open.find((item) => !failed.has(item.id)) ?? [...failed].map((id) => open.find((item) => item.id === id)).find((item) => item !== undefined)
      if (!game) break
      inWork = game.id
      set({ current: game.id })
      const started = performance.now()

      step = 'fetch'
      const pgn = await readOnlinePgn(game, months)
      const line = pgn ? readGameLine(pgn) : null

      let found: Found | null = null
      if (line) {
        step = 'engine'
        found = chooseCards(line, await evaluate(running, line), game.myColor)
        // In a card's position the engine looks at several moves: each about as good as the best is accepted in training.
        for (const card of found.cards) {
          const lines = await running.evaluateLines(card.fen, REVIEW_DEPTH, ALSO_LINES)
          if (engine !== running) throw new Stopped()
          card.also = alsoGood(card.fen, lines, card.answer, card.played)
        }
      }
      step = 'store'
      await recordReview(queryClient, game.id, found)
      failed.delete(game.id)
      inWork = undefined
      if (line) set({ reviewed: state.reviewed + 1, seconds: state.seconds + (performance.now() - started) / 1000 })
    }
    if (engine === running) set({ status: 'idle', current: undefined })
  } catch (error) {
    if (error instanceof Stopped || engine !== running) return
    console.warn(`The review of the fetched games stopped (${step}).`, error)
    // No game is in work when the engine itself did not load. The game goes behind the other failed ones.
    if (inWork) {
      failed.delete(inWork)
      failed.add(inWork)
    }
    set({ status: 'failed', failure: step, current: undefined })
  } finally {
    running.dispose()
    if (engine === running) engine = null
  }
}

/** Starts the queue unless it runs, is paused, or has nothing to do. `resume` also starts it after a pause or a failure. */
export function startReviewQueue(queryClient: QueryClient, resume = false): void {
  if (engine || (!resume && state.status !== 'idle')) return
  if (waiting(queryClient.getQueryData<OnlineGameLine[]>(ONLINE_GAMES_KEY)).length === 0) return
  const { build, threads } = detectBuild()
  engine = new Engine(build, threads)
  set({ status: 'running', failure: undefined })
  void run(queryClient, engine)
}

/** Whether a review is in work right now. */
export function reviewRunning(): boolean {
  return engine !== null
}

/** Stops the queue until it is resumed; the game in work is started again then. */
export function pauseReviewQueue(): void {
  const running = engine
  engine = null
  running?.dispose()
  set({ status: 'paused', current: undefined })
}

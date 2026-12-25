import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { fetchMonthGames, listArchives, TooManyRequests, UnknownPlayer, type Site } from '@/features/online-games/chesscom'
import { readBlitz } from '@/features/online-games/fetch-games'
import { readLichessHistory } from '@/features/online-games/lichess'
import { openingMoves, ReportCounter } from './report'
import { OPENING_REPORT_KEY, saveReport } from './report-api'

/**
 * Builds the opening report: reads the whole history of each site with a name, one request
 * after the other, counts the games as they arrive and stores only the summary. One build for
 * the whole app: it is started from the "Openings" tab and goes on while the app stays open,
 * whatever page is shown. Nothing is stored unless every site was read to the end.
 */

export type BuildSource = { site: Site; username: string }
export type BuildState = {
  status: 'idle' | 'running' | 'saving' | 'failed'
  /** The site in work and, for Chess.com, the month as "YYYY/MM". */
  site?: Site
  month?: string
  /** Games counted so far, over all sites. */
  found: number
  /** `unknown`: the site does not know the name. `busy`: it answered "too many requests". `fetch`: it could not be read. `store`: the report could not be kept. */
  failure?: 'unknown' | 'busy' | 'fetch' | 'store'
}

let state: BuildState = { status: 'idle', found: 0 }
const listeners = new Set<() => void>()
/** Ends the reading of the running build. Replaced or cleared, the build it belonged to is over. */
let stop: AbortController | null = null

function set(next: Partial<BuildState>): void {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

export function useReportBuild(): BuildState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}

/** Both sites ask for a minute's wait after "too many requests". */
const BUSY_WAIT = 60_000
const BUSY_TRIES = 2

const sleep = (time: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, time)
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason as Error)), { once: true })
  })

async function readChesscom(username: string, counter: ReportCounter, signal: AbortSignal, wait: number): Promise<number> {
  const before = counter.games
  const blitz = readBlitz('chesscom')
  for (const month of await listArchives(username, { signal })) {
    set({ month, found: counter.games })
    for (let tries = 0; ; tries += 1) {
      try {
        for (const { game, pgn } of await fetchMonthGames(username, month, blitz, { signal })) {
          const moves = openingMoves(pgn)
          if (moves) counter.add({ moves, myColor: game.myColor, result: game.result })
        }
        break
      } catch (error) {
        // A month of a long history is not worth losing the months before it: wait as the site asks, then go on.
        if (!(error instanceof TooManyRequests) || tries >= BUSY_TRIES) throw error
        await sleep(wait, signal)
      }
    }
  }
  return counter.games - before
}

async function readLichess(username: string, counter: ReportCounter, signal: AbortSignal): Promise<number> {
  const before = counter.games
  await readLichessHistory(
    username,
    readBlitz('lichess'),
    (game, moves) => {
      counter.add({ moves: moves.split(' '), myColor: game.myColor, result: game.result })
      if (counter.games % 25 === 0) set({ found: counter.games })
    },
    { signal },
  )
  return counter.games - before
}

/**
 * Starts a build unless one runs. `onDone` is told how many games were counted once the report
 * is stored. `busyWait` is how long a "too many requests" is waited out, in milliseconds.
 */
export function startReportBuild(queryClient: QueryClient, sources: BuildSource[], onDone: (games: number) => void, busyWait = BUSY_WAIT): void {
  if (stop || sources.length === 0) return
  const mine = new AbortController()
  stop = mine
  set({ status: 'running', site: undefined, month: undefined, found: 0, failure: undefined })
  void (async () => {
    const counter = new ReportCounter()
    const games: Record<Site, number> = { chesscom: 0, lichess: 0 }
    let step: BuildState['failure'] = 'fetch'
    try {
      for (const { site, username } of sources) {
        set({ site, month: undefined, found: counter.games })
        games[site] = site === 'chesscom' ? await readChesscom(username, counter, mine.signal, busyWait) : await readLichess(username, counter, mine.signal)
      }
      mine.signal.throwIfAborted()
      set({ status: 'saving', found: counter.games })
      step = 'store'
      const { stored, least } = counter.fitted()
      await saveReport(stored, least, games)
      await queryClient.invalidateQueries({ queryKey: OPENING_REPORT_KEY })
      if (stop === mine) set({ status: 'idle' })
      onDone(counter.games)
    } catch (error) {
      if (mine.signal.aborted || stop !== mine) return
      if (!(error instanceof UnknownPlayer)) console.warn(`Building the opening report failed (${step}).`, error)
      set({ status: 'failed', failure: step === 'store' ? 'store' : error instanceof UnknownPlayer ? 'unknown' : error instanceof TooManyRequests ? 'busy' : 'fetch' })
    } finally {
      if (stop === mine) stop = null
    }
  })()
}

/** Ends the build in work; nothing of it is kept. */
export function stopReportBuild(): void {
  stop?.abort()
  stop = null
  set({ status: 'idle', site: undefined, month: undefined, found: 0 })
}

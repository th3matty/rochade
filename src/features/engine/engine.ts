import { ENGINE_FILES, parseInfo, type EngineBuild, type EngineInfo } from './uci'

const SEARCH_DEPTH = 24

/**
 * One Stockfish instance in a Web Worker, spoken to over UCI.
 * Only one search runs at a time: a new request stops the current search and starts
 * once the engine has confirmed with "bestmove", so results never mix between positions.
 */
type Request = {
  fen: string
  depth: number
  /** How many lines the engine reports ("MultiPV"); one unless said otherwise. */
  lines?: number
  onInfo: (info: EngineInfo) => void
  /** Called once: true when the search ran to its end, false when it was replaced or stopped. */
  onDone?: (completed: boolean) => void
}

export class Engine {
  private worker: Worker
  private ready: Promise<void>
  private searching = false
  private active: Request | null = null
  private queued: Request | null = null

  constructor(build: EngineBuild, threads: number) {
    this.worker = new Worker(ENGINE_FILES[build])
    this.ready = new Promise((resolve, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message || 'Engine failed to load'))
      this.worker.onmessage = (event: MessageEvent<string>) => {
        if (event.data === 'readyok') {
          this.worker.onmessage = (message: MessageEvent<string>) => this.onLine(message.data)
          resolve()
        }
      }
    })
    this.send('uci')
    this.send(`setoption name Threads value ${threads}`)
    this.send('isready')
  }

  /** Resolves when the engine has loaded; rejects if the worker script or its WASM file fails. */
  whenReady(): Promise<void> {
    return this.ready
  }

  /** Streams results for a position until the search ends or another request replaces it. */
  analyse(fen: string, onInfo: (info: EngineInfo) => void): void {
    this.request({ fen, depth: SEARCH_DEPTH, onInfo })
  }

  /**
   * Searches a position to a fixed depth and resolves with the final result.
   * Resolves with null when the search was replaced or stopped, or when the position has no legal move.
   */
  evaluate(fen: string, depth: number): Promise<EngineInfo | null> {
    return new Promise((resolve) => {
      let last: EngineInfo | null = null
      this.request({ fen, depth, onInfo: (info) => (last = info.line === 1 ? info : last), onDone: (completed) => resolve(completed ? last : null) })
    })
  }

  /**
   * Searches a position to a fixed depth with several lines and resolves with the final result
   * of each, the engine's first choice first. Empty when the search was replaced or stopped.
   */
  evaluateLines(fen: string, depth: number, lines: number): Promise<EngineInfo[]> {
    return new Promise((resolve) => {
      const last = new Map<number, EngineInfo>()
      this.request({ fen, depth, lines, onInfo: (info) => last.set(info.line, info), onDone: (completed) => resolve(completed ? [...last.values()].sort((a, b) => a.line - b.line) : []) })
    })
  }

  stop(): void {
    this.cancel(this.queued)
    this.queued = null
    this.cancel(this.active)
    this.active = null
    if (this.searching) this.send('stop')
  }

  dispose(): void {
    this.stop()
    this.worker.terminate()
  }

  private request(request: Request): void {
    this.cancel(this.queued)
    this.queued = request
    if (this.searching) {
      this.cancel(this.active)
      this.active = null
      this.send('stop')
      return
    }
    void this.ready.then(() => this.startQueued(), () => undefined)
  }

  private cancel(request: Request | null): void {
    request?.onDone?.(false)
  }

  private startQueued(): void {
    if (!this.queued || this.searching) return
    const request = this.queued
    this.queued = null
    this.active = request
    this.searching = true
    this.send(`setoption name MultiPV value ${request.lines ?? 1}`)
    this.send(`position fen ${request.fen}`)
    this.send(`go depth ${request.depth}`)
  }

  private onLine(line: string): void {
    if (line.startsWith('bestmove')) {
      this.searching = false
      const finished = this.active
      this.active = null
      finished?.onDone?.(true)
      this.startQueued()
      return
    }
    const info = parseInfo(line)
    if (info && this.active) this.active.onInfo(info)
  }

  private send(command: string): void {
    this.worker.postMessage(command)
  }
}

import { ENGINE_FILES, parseInfo, type EngineBuild, type EngineInfo } from './uci'

const SEARCH_DEPTH = 24

/**
 * One Stockfish instance in a Web Worker, spoken to over UCI.
 * Only one search runs at a time: a new request stops the current search and starts
 * once the engine has confirmed with "bestmove", so results never mix between positions.
 */
export class Engine {
  private worker: Worker
  private ready: Promise<void>
  private searching = false
  private current: ((info: EngineInfo) => void) | null = null
  private queued: { fen: string; onInfo: (info: EngineInfo) => void } | null = null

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

  analyse(fen: string, onInfo: (info: EngineInfo) => void): void {
    this.queued = { fen, onInfo }
    if (this.searching) {
      this.current = null
      this.send('stop')
      return
    }
    void this.ready.then(() => this.startQueued(), () => undefined)
  }

  stop(): void {
    this.queued = null
    this.current = null
    if (this.searching) this.send('stop')
  }

  dispose(): void {
    this.worker.terminate()
  }

  private startQueued(): void {
    if (!this.queued || this.searching) return
    const { fen, onInfo } = this.queued
    this.queued = null
    this.current = onInfo
    this.searching = true
    this.send(`position fen ${fen}`)
    this.send(`go depth ${SEARCH_DEPTH}`)
  }

  private onLine(line: string): void {
    if (line.startsWith('bestmove')) {
      this.searching = false
      this.startQueued()
      return
    }
    const info = parseInfo(line)
    if (info && this.current) this.current(info)
  }

  private send(command: string): void {
    this.worker.postMessage(command)
  }
}

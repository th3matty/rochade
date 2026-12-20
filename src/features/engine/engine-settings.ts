import { ENGINE_FILES, isEngineChoice, type EngineChoice } from './uci'

/** The engine choice of this browser, and whether the server offers the full build. */

const STORAGE_KEY = 'rochade.engine'
/** Remembers across page loads that the full build is on the server, so a search can start without asking again. */
const FULL_KEY = 'rochade.engine.full'

export function readEngineChoice(): EngineChoice {
  const stored = localStorage.getItem(STORAGE_KEY)
  return isEngineChoice(stored) ? stored : 'auto'
}

export function storeEngineChoice(choice: EngineChoice): void {
  localStorage.setItem(STORAGE_KEY, choice)
}

export function fullBuildKnownAvailable(): boolean {
  return localStorage.getItem(FULL_KEY) === 'yes'
}

/**
 * Asks the server whether it has the full build. A site that leaves it out answers every unknown
 * path with the app's own page, so the kind of content is what tells the two apart.
 */
export async function checkFullBuild(): Promise<boolean> {
  let available = false
  try {
    const response = await fetch(ENGINE_FILES.full, { method: 'HEAD' })
    available = response.ok && (response.headers.get('content-type') ?? '').includes('javascript')
  } catch {
    available = false
  }
  localStorage.setItem(FULL_KEY, available ? 'yes' : 'no')
  return available
}

/** The file that makes the full build large. Its worker script sits beside it. */
const FULL_WASM = ENGINE_FILES.full.replace(/\.js$/, '.wasm')
/** Size of that file as shipped with Stockfish 19, for showing how far a download is. */
export const FULL_BUILD_BYTES = 99_076_105
const DOWNLOADED_KEY = 'rochade.engine.full.downloaded'

/** Whether this browser already holds the full build, so choosing it costs no download. */
export async function fullBuildDownloaded(): Promise<boolean> {
  try {
    // The installed app keeps the file in its cache; that is the reliable answer where it exists.
    if ('caches' in window && (await caches.match(FULL_WASM))) return true
  } catch {
    // No cache storage here: fall through to what was noted after a download.
  }
  return localStorage.getItem(DOWNLOADED_KEY) === 'yes'
}

/**
 * Downloads the full build now, reporting the bytes received so far. Where the app runs with its
 * service worker, the download lands in the app's cache and the engine starts from there.
 */
export async function downloadFullBuild(onProgress: (received: number) => void, signal?: AbortSignal): Promise<void> {
  const script = await fetch(ENGINE_FILES.full, { signal })
  if (!script.ok) throw new Error(`The engine script answered ${script.status}`)
  await script.arrayBuffer()
  const response = await fetch(FULL_WASM, { signal })
  if (!response.ok || !response.body) throw new Error(`The engine file answered ${response.status}`)
  const reader = response.body.getReader()
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    onProgress(received)
  }
  localStorage.setItem(DOWNLOADED_KEY, 'yes')
}

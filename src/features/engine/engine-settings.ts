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

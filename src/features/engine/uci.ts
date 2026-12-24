/** Pure helpers for the UCI protocol and for choosing an engine build. No browser APIs. */

/** `full` is the complete Stockfish network: far stronger evaluation, and about 94 MB to download. */
export type EngineBuild = 'lite-single' | 'lite' | 'full'

export const ENGINE_BUILDS: readonly EngineBuild[] = ['lite-single', 'lite', 'full']

export const ENGINE_FILES: Record<EngineBuild, string> = {
  'lite-single': '/engine/stockfish-19-lite-single.js',
  lite: '/engine/stockfish-19-lite.js',
  full: '/engine/stockfish-19.js',
}

/** Multi-threaded builds need SharedArrayBuffer, which browsers only allow on cross-origin isolated pages. */
export function needsIsolation(build: EngineBuild): boolean {
  return build !== 'lite-single'
}

/** The build that fits the machine when nothing was chosen. The full build is never picked by itself. */
export function chooseBuild(env: { isolated: boolean; cores: number }): EngineBuild {
  return env.isolated && env.cores >= 4 ? 'lite' : 'lite-single'
}

/** What the settings hold: a build, or `auto` to let the app pick. */
export type EngineChoice = 'auto' | EngineBuild

export function isEngineChoice(value: unknown): value is EngineChoice {
  return value === 'auto' || ENGINE_BUILDS.includes(value as EngineBuild)
}

/**
 * The build to run for a choice. A chosen build that this page cannot run (no isolation, or the
 * full build is not on the server) falls back to what `auto` would pick.
 */
export function resolveBuild(choice: EngineChoice, env: { isolated: boolean; cores: number; fullAvailable: boolean }): EngineBuild {
  if (choice === 'auto') return chooseBuild(env)
  if (needsIsolation(choice) && !env.isolated) return 'lite-single'
  if (choice === 'full' && !env.fullAvailable) return chooseBuild(env)
  return choice
}

/** Leaves cores for the browser itself; the single-threaded build always uses one. */
export function chooseThreads(build: EngineBuild, cores: number): number {
  if (build === 'lite-single') return 1
  return Math.max(1, Math.min(8, cores - 2))
}

export type Score = { type: 'cp'; value: number } | { type: 'mate'; value: number }

export type EngineInfo = {
  depth: number
  /** From the point of view of the side to move, as the engine reports it. */
  score: Score
  /** Principal variation in UCI notation, e.g. ["e2e4", "e7e5"]. */
  pv: string[]
  /** Which of the engine's lines this is when it searches several: 1 is its first choice. */
  line: number
}

/** Parses a UCI "info" line that carries a score and a line of play; returns null for all others. */
export function parseInfo(line: string): EngineInfo | null {
  if (!line.startsWith('info ')) return null
  const tokens = line.split(/\s+/)
  const depthAt = tokens.indexOf('depth')
  const scoreAt = tokens.indexOf('score')
  const pvAt = tokens.indexOf('pv')
  if (depthAt < 0 || scoreAt < 0 || pvAt < 0) return null
  // Bounds are provisional values from an unfinished search window.
  if (tokens.includes('lowerbound') || tokens.includes('upperbound')) return null
  const depth = Number(tokens[depthAt + 1])
  const type = tokens[scoreAt + 1]
  const value = Number(tokens[scoreAt + 2])
  if (!Number.isFinite(depth) || !Number.isFinite(value)) return null
  if (type !== 'cp' && type !== 'mate') return null
  const lineAt = tokens.indexOf('multipv')
  const which = lineAt >= 0 && lineAt < scoreAt ? Number(tokens[lineAt + 1]) || 1 : 1
  return { depth, score: { type, value }, pv: tokens.slice(pvAt + 1), line: which }
}

/** Converts a score to White's point of view. */
export function scoreForWhite(score: Score, turn: 'white' | 'black'): Score {
  return turn === 'white' ? score : { type: score.type, value: -score.value }
}

/** "+0.35", "-1.20", "#3", "#-2" */
export function formatScore(score: Score): string {
  if (score.type === 'mate') return `#${score.value}`
  const pawns = score.value / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

/** Share of the evaluation bar that belongs to White, between 0 and 1. */
export function whiteShare(score: Score): number {
  if (score.type === 'mate') return score.value > 0 ? 1 : 0
  // Logistic curve: about 0.73 at +1 pawn, flattening toward the ends.
  return 1 / (1 + Math.exp(-score.value / 250))
}

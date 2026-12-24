import { Engine } from '@/features/engine/engine'
import { detectBuild } from '@/features/engine/use-analysis'
import { ALSO_LINES, alsoGood } from '@/features/online-games/game-cards'
import { REVIEW_DEPTH } from './use-review'

/**
 * The moves about as good as `answer` in a position, found with an engine of its own that looks
 * at several moves there. Takes a few seconds. Rejects when the engine cannot run.
 */
export async function findAlsoGood(fen: string, answer: string, played: string | null): Promise<string[]> {
  const { build, threads } = detectBuild()
  const engine = new Engine(build, threads)
  try {
    await engine.whenReady()
    return alsoGood(fen, await engine.evaluateLines(fen, REVIEW_DEPTH, ALSO_LINES), answer, played)
  } finally {
    engine.dispose()
  }
}

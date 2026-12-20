import { ROOT, type GameTree } from '@/features/analysis/game-tree'
import { writePgn, type ExportMove, type ParsedGame, type ParsedMove } from '@/features/board/position'
import { solutionGame } from './chapter-file'

/** Pure logic of test mode: sittings, the points an answer earns by itself, and the answer as PGN. */

export type TestExercise = {
  id: string
  label: string
  sort: number
  fen: string
  stars: number | null
  solution_pgn: string
  page: number | null
  verified: boolean
}

export type Attempt = { id: string; exercise_id: string; moves: string; points: number; seconds: number; created_at: string }

/**
 * Attempts grouped into sittings of the test. Within one sitting every exercise is answered at
 * most once, so the first exercise that comes up again starts the next sitting.
 */
export function splitSittings(attempts: Attempt[]): Attempt[][] {
  const ordered = [...attempts].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const sittings: Attempt[][] = []
  let seen = new Set<string>()
  for (const attempt of ordered) {
    if (sittings.length === 0 || seen.has(attempt.exercise_id)) {
      sittings.push([])
      seen = new Set()
    }
    seen.add(attempt.exercise_id)
    sittings.at(-1)!.push(attempt)
  }
  return sittings
}

export type Sitting = {
  /** The attempt of each answered exercise, by exercise id. */
  answered: Map<string, Attempt>
  /** Every exercise of the test has been answered. */
  complete: boolean
  points: number
}

function sitting(exercises: TestExercise[], attempts: Attempt[]): Sitting {
  const ids = new Set(exercises.map((exercise) => exercise.id))
  // Attempts on exercises a later import removed are gone with them; this guards the time in between.
  const answered = new Map(attempts.filter((attempt) => ids.has(attempt.exercise_id)).map((attempt) => [attempt.exercise_id, attempt]))
  let points = 0
  for (const attempt of answered.values()) points += attempt.points
  return { answered, complete: exercises.length > 0 && answered.size === exercises.length, points }
}

/** The sitting the latest attempts belong to; an empty one before the first attempt. */
export function latestSitting(exercises: TestExercise[], attempts: Attempt[]): Sitting {
  return sitting(exercises, splitSittings(attempts).at(-1) ?? [])
}

const POINTS = /\[%pts (\d+)\]/g

function pointsOf(move: ParsedMove): number {
  let points = 0
  for (const comment of move.comments) for (const match of comment.matchAll(POINTS)) points += Number(match[1])
  return points
}

/** The moves of a tree's main line, from the first move on. */
export function mainLine(tree: GameTree): string[] {
  const sans: string[] = []
  for (let id = tree.nodes[ROOT].children.at(0); id !== undefined; id = tree.nodes[id].children.at(0)) sans.push(tree.nodes[id].san!)
  return sans
}

/**
 * The points an answer earns by comparison alone: its main line is followed through the solution,
 * main line or variation, for as long as the moves are the same, and the points marked on those
 * moves are added up. Never more than the exercise is worth. What the comparison cannot see,
 * such as an equally good move order, is left to the solver's own judgement.
 */
export function proposePoints(solution: ParsedGame, answer: string[], stars: number): number {
  let points = 0
  let options = solution.moves
  for (const san of answer) {
    const move = options.find((option) => option.san === san)
    if (!move) break
    points += pointsOf(move)
    options = move.children
  }
  return Math.min(points, stars)
}

/** An answer as PGN from the exercise's position, with the variations that were entered. */
export function answerPgn(tree: GameTree): string {
  const moves = (ids: number[]): ExportMove[] =>
    ids.map((id) => {
      const node = tree.nodes[id]
      return { san: node.san!, comments: [], nags: [], shapes: [], children: moves(node.children) }
    })
  const root = tree.nodes[ROOT]
  if (root.children.length === 0) return ''
  return writePgn({ SetUp: '1', FEN: root.fen }, moves(root.children))
}

/** What a review card for an exercise holds: the position, and the first move of the solution as the answer. */
export type ExerciseCard = { ref_id: string; fen: string; answer: string; lead_fen: null; lead_uci: null }

/**
 * Cards for the exercises that were missed: those whose latest attempt earned fewer points than
 * the exercise is worth. Only positions that were compared with the book get a card, so a
 * misread diagram never reaches the review queue.
 */
export function missedCards(exercises: TestExercise[], attempts: Attempt[]): ExerciseCard[] {
  const latest = new Map<string, Attempt>()
  for (const attempt of [...attempts].sort((a, b) => a.created_at.localeCompare(b.created_at))) latest.set(attempt.exercise_id, attempt)
  const cards: ExerciseCard[] = []
  for (const exercise of exercises) {
    const attempt = latest.get(exercise.id)
    if (!attempt || !exercise.verified || attempt.points >= (exercise.stars ?? 0)) continue
    const solution = solutionGame(exercise.fen, exercise.solution_pgn)
    if ('error' in solution) continue
    cards.push({ ref_id: exercise.id, fen: exercise.fen, answer: solution.moves[0].san, lead_fen: null, lead_uci: null })
  }
  return cards
}

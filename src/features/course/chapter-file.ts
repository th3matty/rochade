// A relative path with its extension, so that scripts/check-chapter.ts can load this module with plain Node.
import { checkMarks, parsePgnTree, viewPosition, type ParsedGame, type ParsedMove, type PgnFailure } from '../board/position.ts'
import type { Area, ExerciseKind } from './course-map'

/**
 * The chapter file: one chapter of a book, digitised on the owner's machine and imported in the app.
 * docs/chapter-file.md describes the format. Reading a file checks every position and every solution.
 */

export const CHAPTER_FILE_FORMAT = 1

const AREA_NAMES: readonly string[] = ['tactics', 'positional', 'strategy', 'calculation', 'opening', 'endgame']

/** One part of the lesson: notes, and the labels of the diagrams that belong to it. */
export type LessonSection = { heading: string; notes: string; diagrams: string[] }

export type ChapterPosition = {
  kind: ExerciseKind
  label: string
  sort: number
  fen: string
  stars: number | null
  solution_pgn: string
  page: number | null
  /** Null when the file does not say: an import then keeps what the app has stored. */
  verified: boolean | null
}

export type ChapterImport = {
  course: { key: string; title: string }
  chapter: {
    number: number
    title: string
    area: Area | null
    page_from: number | null
    page_to: number | null
    max_points: number | null
    excellent: number | null
    good: number | null
    pass_mark: number | null
    lesson: LessonSection[]
  }
  positions: ChapterPosition[]
}

/** Something that keeps a file from being imported. */
export type ChapterProblem =
  | { code: 'json' }
  | { code: 'format' }
  | { code: 'field'; path: string }
  | { code: 'fen'; kind: ExerciseKind; label: string }
  | { code: 'illegal'; kind: ExerciseKind; label: string; san: string }
  | { code: 'noSolution'; kind: ExerciseKind; label: string }
  | { code: 'duplicate'; kind: ExerciseKind; label: string }
  | { code: 'unknownDiagram'; heading: string; label: string }

/** Something worth a second look that does not stop the import. */
export type ChapterWarning =
  | { code: 'points'; label: string; stars: number; points: number }
  | { code: 'maxPoints'; max: number; stars: number }
  | { code: 'mark'; kind: ExerciseKind; label: string; written: string; actual: string }

export type ChapterFileRead =
  | { ok: true; chapter: ChapterImport; warnings: ChapterWarning[] }
  | { ok: false; problems: ChapterProblem[] }

/** Reads a solution as a move tree from its position; the movetext alone carries no position. */
export function solutionGame(fen: string, solution: string): ParsedGame | PgnFailure {
  return parsePgnTree(solutionPgn(fen, solution))
}

function solutionPgn(fen: string, solution: string): string {
  return `[SetUp "1"]\n[FEN "${fen}"]\n\n${solution}\n`
}

const SAN = /^(?:[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=[NBRQ])?|O-O(?:-O)?)[+#]?[!?]{0,2}$/

/**
 * The first word of a solution that is neither a move nor a move number, glyph or result.
 * The PGN reader skips such words without a sound, so a mistyped move would simply go missing.
 */
export function strayWord(solution: string): string | null {
  const words = solution.replace(/\{[^}]*\}/g, ' ').split(/[\s()]+/)
  for (const word of words) {
    const move = word.replace(/^\d+\.+/, '')
    if (!move || /^\$\d+$/.test(move) || /^(?:\*|1-0|0-1|1\/2-1\/2)$/.test(move) || /^[!?]{1,2}$/.test(move)) continue
    if (!SAN.test(move)) return word
  }
  return null
}

const POINTS = /\[%pts (\d+)\]/g

function pointsIn(comments: string[]): number {
  let points = 0
  for (const comment of comments) for (const match of comment.matchAll(POINTS)) points += Number(match[1])
  return points
}

/** A comment without its points tag, for showing it. */
export function withoutPoints(comment: string): string {
  return comment.replace(POINTS, '').replace(/\s+/g, ' ').trim()
}

/** The points a solution awards along its main line, written as {[%pts 1]} after the move that earns them. */
export function mainLinePoints(game: ParsedGame): number {
  let points = 0
  for (let move: ParsedMove | undefined = game.moves[0]; move; move = move.children[0]) points += pointsIn(move.comments)
  return points
}

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readChapterFile(text: string): ChapterFileRead {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return { ok: false, problems: [{ code: 'json' }] }
  }
  if (!isObject(file) || file.format !== CHAPTER_FILE_FORMAT) return { ok: false, problems: [{ code: 'format' }] }

  const problems: ChapterProblem[] = []
  const warnings: ChapterWarning[] = []
  const missing = (path: string) => void problems.push({ code: 'field', path })

  const text_ = (from: Json, key: string, path: string): string => {
    const value = from[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    missing(`${path}.${key}`)
    return ''
  }
  /** A whole number of at least `min`, or null when the field is absent and may be. */
  const whole = (from: Json, key: string, path: string, required: boolean, min = 0): number | null => {
    const value = from[key]
    if (value === undefined || value === null) {
      if (required) missing(`${path}.${key}`)
      return null
    }
    if (typeof value === 'number' && Number.isInteger(value) && value >= min) return value
    missing(`${path}.${key}`)
    return null
  }
  const object = (from: Json, key: string, path: string): Json => {
    const value = from[key]
    if (isObject(value)) return value
    missing(`${path ? `${path}.` : ''}${key}`)
    return {}
  }
  const list = (from: Json, key: string, path: string): unknown[] => {
    const value = from[key]
    if (value === undefined) return []
    if (Array.isArray(value)) return value
    missing(`${path}.${key}`)
    return []
  }

  const courseIn = object(file, 'course', '')
  const chapterIn = object(file, 'chapter', '')
  const course = { key: text_(courseIn, 'key', 'course'), title: text_(courseIn, 'title', 'course') }

  let area: Area | null = null
  if (chapterIn.area !== undefined && chapterIn.area !== null) {
    if (typeof chapterIn.area === 'string' && AREA_NAMES.includes(chapterIn.area)) area = chapterIn.area as Area
    else missing('chapter.area')
  }
  let pages: [number | null, number | null] = [null, null]
  if (chapterIn.pages !== undefined) {
    const value = chapterIn.pages
    if (Array.isArray(value) && value.length === 2 && value.every((page) => Number.isInteger(page) && page > 0) && value[0] <= value[1]) {
      pages = [value[0], value[1]]
    } else missing('chapter.pages')
  }
  const scoringIn = chapterIn.scoring === undefined ? null : object(chapterIn, 'scoring', 'chapter')
  const scoring = scoringIn && {
    max: whole(scoringIn, 'max', 'chapter.scoring', true, 1),
    excellent: whole(scoringIn, 'excellent', 'chapter.scoring', true),
    good: whole(scoringIn, 'good', 'chapter.scoring', true),
    pass: whole(scoringIn, 'pass', 'chapter.scoring', true),
  }

  const positions: ChapterPosition[] = []
  const readPositions = (kind: ExerciseKind, key: 'diagrams' | 'exercises') => {
    const seen = new Set<string>()
    list(chapterIn, key, 'chapter').forEach((entry, index) => {
      const path = `chapter.${key}[${index}]`
      if (!isObject(entry)) return missing(path)
      const label = text_(entry, 'label', path)
      const fenIn = text_(entry, 'fen', path)
      const stars = kind === 'test' ? whole(entry, 'stars', path, true, 1) : null
      const page = whole(entry, 'page', path, false, 1)
      const solution = typeof entry.solution === 'string' ? entry.solution.trim() : ''
      if (entry.solution !== undefined && typeof entry.solution !== 'string') missing(`${path}.solution`)
      let verified: boolean | null = null
      if (typeof entry.verified === 'boolean') verified = entry.verified
      else if (entry.verified !== undefined) missing(`${path}.verified`)
      if (!label || !fenIn) return
      if (seen.has(label)) return void problems.push({ code: 'duplicate', kind, label })
      seen.add(label)

      const view = viewPosition(fenIn)
      if (!view) return void problems.push({ code: 'fen', kind, label })
      const stray = solution ? strayWord(solution) : null
      if (stray) {
        problems.push({ code: 'illegal', kind, label, san: stray })
      } else if (solution) {
        const game = solutionGame(view.fen, solution)
        if ('error' in game) {
          problems.push(game.error === 'illegal' ? { code: 'illegal', kind, label, san: game.san } : { code: 'noSolution', kind, label })
        } else {
          for (const mark of checkMarks(solutionPgn(view.fen, solution))) warnings.push({ code: 'mark', kind, label, ...mark })
          if (stars !== null) {
            const points = mainLinePoints(game)
            if (points !== stars) warnings.push({ code: 'points', label, stars, points })
          }
        }
      } else if (kind === 'test') {
        // A lesson diagram may only illustrate the notes; a test position needs its answer.
        problems.push({ code: 'noSolution', kind, label })
      }
      positions.push({ kind, label, sort: index, fen: view.fen, stars, solution_pgn: solution, page, verified })
    })
    return seen
  }
  const diagramLabels = readPositions('lesson', 'diagrams')
  readPositions('test', 'exercises')

  const lesson: LessonSection[] = []
  list(chapterIn, 'lesson', 'chapter').forEach((entry, index) => {
    const path = `chapter.lesson[${index}]`
    if (!isObject(entry)) return missing(path)
    const heading = text_(entry, 'heading', path)
    const notes = typeof entry.notes === 'string' ? entry.notes.trim() : ''
    if (entry.notes !== undefined && typeof entry.notes !== 'string') missing(`${path}.notes`)
    const diagrams: string[] = []
    for (const label of list(entry, 'diagrams', path)) {
      if (typeof label !== 'string') missing(`${path}.diagrams`)
      else if (!diagramLabels.has(label)) problems.push({ code: 'unknownDiagram', heading, label })
      else diagrams.push(label)
    }
    lesson.push({ heading, notes, diagrams })
  })

  const number = whole(chapterIn, 'number', 'chapter', true, 1)
  const title = text_(chapterIn, 'title', 'chapter')

  if (scoring?.max != null) {
    const stars = positions.reduce((sum, position) => sum + (position.stars ?? 0), 0)
    if (stars !== scoring.max) warnings.push({ code: 'maxPoints', max: scoring.max, stars })
  }

  if (problems.length > 0 || number === null) return { ok: false, problems }
  return {
    ok: true,
    warnings,
    chapter: {
      course,
      chapter: {
        number,
        title,
        area,
        page_from: pages[0],
        page_to: pages[1],
        max_points: scoring?.max ?? null,
        excellent: scoring?.excellent ?? null,
        good: scoring?.good ?? null,
        pass_mark: scoring?.pass ?? null,
        lesson,
      },
      positions,
    },
  }
}

/** A problem or warning as one line of English, for the command line. The app translates them itself. */
export function describeIssue(issue: ChapterProblem | ChapterWarning): string {
  const name = (kind: ExerciseKind, label: string) => `${kind === 'lesson' ? 'Diagram' : 'Exercise'} ${label}`
  switch (issue.code) {
    case 'json':
      return 'The file is not valid JSON.'
    case 'format':
      return `The file is not a chapter file of format ${CHAPTER_FILE_FORMAT}.`
    case 'field':
      return `${issue.path} is missing or has the wrong kind of value.`
    case 'fen':
      return `${name(issue.kind, issue.label)}: the position is not legal.`
    case 'illegal':
      return `${name(issue.kind, issue.label)}: ${issue.san} cannot be played in the solution.`
    case 'noSolution':
      return `${name(issue.kind, issue.label)}: the solution has no moves.`
    case 'duplicate':
      return `${name(issue.kind, issue.label)} appears twice.`
    case 'unknownDiagram':
      return `Lesson section "${issue.heading}" names diagram ${issue.label}, which the file does not have.`
    case 'points':
      return `Exercise ${issue.label}: ${issue.stars} stars, but the points on the main line add up to ${issue.points}.`
    case 'mark':
      return `${name(issue.kind, issue.label)}: ${issue.written} is written, but in this position the move is ${issue.actual}.`
    case 'maxPoints':
      return `The scoring table says ${issue.max} points, but the stars add up to ${issue.stars}.`
  }
}

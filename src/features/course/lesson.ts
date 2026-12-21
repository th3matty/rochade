import type { LessonSection } from './chapter-file'

/** Pure logic of lesson mode: the order in which a lesson is worked through, and where one stopped. */

export type LessonDiagram = {
  id: string
  label: string
  sort: number
  fen: string
  solution_pgn: string
  page: number | null
  verified: boolean
}

/** One screen of the lesson: a section's notes, or one diagram. `section` is null for a diagram no section names. */
export type LessonStep =
  | { kind: 'notes'; section: number }
  | { kind: 'diagram'; section: number | null; diagram: LessonDiagram }

/**
 * Sections in order: first the notes, then the section's diagrams one by one. Diagrams that no
 * section names come last, so nothing that was imported stays out of reach.
 */
export function lessonSteps(sections: LessonSection[], diagrams: LessonDiagram[]): LessonStep[] {
  const byLabel = new Map(diagrams.map((diagram) => [diagram.label, diagram]))
  const used = new Set<string>()
  const steps: LessonStep[] = []
  sections.forEach((section, index) => {
    const own = section.diagrams.flatMap((label) => {
      const diagram = byLabel.get(label)
      if (!diagram || used.has(label)) return []
      used.add(label)
      return [diagram]
    })
    // A section with neither notes nor diagrams still shows its heading.
    if (section.notes || own.length === 0) steps.push({ kind: 'notes', section: index })
    for (const diagram of own) steps.push({ kind: 'diagram', section: index, diagram })
  })
  const rest = diagrams.filter((diagram) => !used.has(diagram.label)).sort((a, b) => a.sort - b.sort)
  for (const diagram of rest) steps.push({ kind: 'diagram', section: null, diagram })
  return steps
}

/** Where a lesson was left: the step, and the diagrams whose line has been shown. */
export type LessonProgress = {
  step: number
  shown: string[]
  /** The last step has been reached at least once. */
  done?: boolean
  /** When this was last changed, as an ISO time. Decides between the copies of two devices. */
  at?: string
}

const NO_PROGRESS: LessonProgress = { step: 0, shown: [] }

/** Reads stored progress; anything unreadable or out of range counts as a fresh start at that point. */
export function readProgress(stored: string | null, steps: number): LessonProgress {
  if (!stored) return NO_PROGRESS
  try {
    const value = JSON.parse(stored) as Partial<LessonProgress> | null
    const step = typeof value?.step === 'number' && Number.isInteger(value.step) ? value.step : 0
    const shown = Array.isArray(value?.shown) ? value.shown.filter((id) => typeof id === 'string') : []
    return {
      step: Math.min(Math.max(step, 0), Math.max(steps - 1, 0)),
      shown,
      ...(value?.done === true ? { done: true } : {}),
      ...(typeof value?.at === 'string' ? { at: value.at } : {}),
    }
  } catch {
    return NO_PROGRESS
  }
}

const time = (progress: LessonProgress) => (progress.at ? Date.parse(progress.at) || 0 : 0)

/**
 * One progress out of the copies of two devices. The step is where the lesson was left, so the
 * copy changed last decides it. What has been shown or read to the end stays so on both.
 */
export function mergeProgress(a: LessonProgress, b: LessonProgress): LessonProgress {
  const later = time(b) > time(a) ? b : a
  return {
    step: later.step,
    shown: [...new Set([...a.shown, ...b.shown])],
    ...(a.done || b.done ? { done: true } : {}),
    ...(later.at ? { at: later.at } : {}),
  }
}

/** Whether two copies say the same, whenever they were written. */
export function sameProgress(a: LessonProgress, b: LessonProgress): boolean {
  const shown = new Set(a.shown)
  return a.step === b.step && (a.done === true) === (b.done === true) && shown.size === new Set(b.shown).size && b.shown.every((id) => shown.has(id))
}

/** Seconds as "4:07". */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Paragraphs of a note: an empty line separates them. */
export function paragraphs(notes: string): string[] {
  return notes.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
}

/** Where a lesson's progress is kept in the browser. */
export function lessonStorageKey(chapterId: string): string {
  return `rochade.lesson.${chapterId}`
}

/** Whether stored progress says the lesson was read to its end. */
export function lessonRead(stored: string | null): boolean {
  if (!stored) return false
  try {
    return (JSON.parse(stored) as Partial<LessonProgress> | null)?.done === true
  } catch {
    return false
  }
}

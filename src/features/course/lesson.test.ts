import { describe, expect, it } from 'vitest'
import { clock, lessonRead, lessonSteps, mergeProgress, paragraphs, readProgress, sameProgress, type LessonDiagram } from './lesson'

function diagram(label: string, sort: number): LessonDiagram {
  return { id: `id-${label}`, label, sort, fen: '', solution_pgn: '', page: null, verified: false }
}

const show = (steps: ReturnType<typeof lessonSteps>) => steps.map((step) => (step.kind === 'notes' ? `notes ${step.section}` : `diagram ${step.diagram.label} in ${step.section}`))

describe('lessonSteps', () => {
  const diagrams = [diagram('1-1', 0), diagram('1-2', 1), diagram('1-3', 2)]

  it('shows the notes of a section, then its diagrams in the order the section names them', () => {
    const sections = [
      { heading: 'A', notes: 'text', diagrams: ['1-2', '1-1'] },
      { heading: 'B', notes: 'text', diagrams: ['1-3'] },
    ]
    expect(show(lessonSteps(sections, diagrams))).toEqual(['notes 0', 'diagram 1-2 in 0', 'diagram 1-1 in 0', 'notes 1', 'diagram 1-3 in 1'])
  })

  it('skips the notes step of a section that has diagrams but no notes, and keeps a section that has neither', () => {
    const sections = [
      { heading: 'A', notes: '', diagrams: ['1-1'] },
      { heading: 'B', notes: '', diagrams: [] },
    ]
    expect(show(lessonSteps(sections, diagrams.slice(0, 1)))).toEqual(['diagram 1-1 in 0', 'notes 1'])
  })

  it('puts diagrams that no section names at the end, in file order', () => {
    const sections = [{ heading: 'A', notes: 'text', diagrams: ['1-2'] }]
    expect(show(lessonSteps(sections, [diagrams[2], diagrams[0], diagrams[1]]))).toEqual(['notes 0', 'diagram 1-2 in 0', 'diagram 1-1 in null', 'diagram 1-3 in null'])
  })

  it('shows a diagram once even when two sections name it, and ignores a label without a diagram', () => {
    const sections = [
      { heading: 'A', notes: '', diagrams: ['1-1', '9-9'] },
      { heading: 'B', notes: 'text', diagrams: ['1-1'] },
    ]
    expect(show(lessonSteps(sections, diagrams.slice(0, 1)))).toEqual(['diagram 1-1 in 0', 'notes 1'])
  })
})

describe('readProgress', () => {
  it('starts at the beginning when nothing or nonsense is stored', () => {
    expect(readProgress(null, 5)).toEqual({ step: 0, shown: [] })
    expect(readProgress('{{', 5)).toEqual({ step: 0, shown: [] })
    expect(readProgress('null', 5)).toEqual({ step: 0, shown: [] })
    expect(readProgress('{"step":"2","shown":"x"}', 5)).toEqual({ step: 0, shown: [] })
  })

  it('returns the stored step and shown diagrams', () => {
    expect(readProgress('{"step":3,"shown":["a",7,"b"]}', 5)).toEqual({ step: 3, shown: ['a', 'b'] })
  })

  it('keeps the step inside a lesson that has become shorter', () => {
    expect(readProgress('{"step":9,"shown":[]}', 5).step).toBe(4)
    expect(readProgress('{"step":9,"shown":[]}', 0).step).toBe(0)
    expect(readProgress('{"step":-2,"shown":[]}', 5).step).toBe(0)
  })
})

describe('lessonRead', () => {
  it('is true only when the stored progress says the end was reached', () => {
    expect(lessonRead('{"step":3,"shown":[],"done":true}')).toBe(true)
    expect(lessonRead('{"step":3,"shown":[]}')).toBe(false)
    expect(lessonRead(null)).toBe(false)
    expect(lessonRead('{{')).toBe(false)
  })

  it('survives a round trip through readProgress', () => {
    expect(readProgress('{"step":1,"shown":[],"done":true}', 5).done).toBe(true)
    expect(readProgress('{"step":1,"shown":[]}', 5).done).toBeUndefined()
  })
})

describe('clock and paragraphs', () => {
  it('writes seconds as minutes and seconds', () => {
    expect(clock(300)).toBe('5:00')
    expect(clock(67)).toBe('1:07')
    expect(clock(0)).toBe('0:00')
  })

  it('splits notes at empty lines', () => {
    expect(paragraphs('What: a.\n\nWhy: b\nstill b.\n \n\nHow: c.')).toEqual(['What: a.', 'Why: b\nstill b.', 'How: c.'])
    expect(paragraphs('')).toEqual([])
  })
})

describe('mergeProgress', () => {
  const monday = '2026-12-14T10:00:00.000Z'
  // The same moment later, written the way the database returns a time.
  const tuesday = '2026-12-15T10:00:00+00:00'

  it('takes the step of the copy that was changed last, whichever side it is on', () => {
    expect(mergeProgress({ step: 5, shown: [], at: monday }, { step: 2, shown: [], at: tuesday }).step).toBe(2)
    expect(mergeProgress({ step: 2, shown: [], at: tuesday }, { step: 5, shown: [], at: monday }).step).toBe(2)
  })

  it('keeps what either copy has shown or read to the end', () => {
    const merged = mergeProgress({ step: 1, shown: ['a', 'b'], done: true, at: monday }, { step: 0, shown: ['b', 'c'], at: tuesday })
    expect(merged).toEqual({ step: 0, shown: ['a', 'b', 'c'], done: true, at: tuesday })
  })

  it('lets a copy with a time decide over one from before times were kept', () => {
    expect(mergeProgress({ step: 4, shown: [] }, { step: 1, shown: [], at: monday })).toEqual({ step: 1, shown: [], at: monday })
    expect(mergeProgress({ step: 4, shown: [] }, { step: 1, shown: [] })).toEqual({ step: 4, shown: [] })
  })
})

describe('sameProgress', () => {
  it('compares step, end and shown diagrams, not their order or the time', () => {
    expect(sameProgress({ step: 1, shown: ['a', 'b'], at: 'x' }, { step: 1, shown: ['b', 'a'], done: false })).toBe(true)
    expect(sameProgress({ step: 1, shown: ['a'] }, { step: 2, shown: ['a'] })).toBe(false)
    expect(sameProgress({ step: 1, shown: ['a'] }, { step: 1, shown: ['a'], done: true })).toBe(false)
    expect(sameProgress({ step: 1, shown: ['a'] }, { step: 1, shown: ['a', 'b'] })).toBe(false)
  })
})

describe('readProgress and the time of the last change', () => {
  it('keeps the time', () => {
    expect(readProgress('{"step":1,"shown":[],"at":"2026-12-14T10:00:00.000Z"}', 5).at).toBe('2026-12-14T10:00:00.000Z')
    expect(readProgress('{"step":1,"shown":[],"at":7}', 5).at).toBeUndefined()
  })
})

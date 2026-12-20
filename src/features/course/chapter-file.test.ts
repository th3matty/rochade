import { describe, expect, it } from 'vitest'
// The documented example, with made-up positions. Book content never enters this repository.
import example from '../../../docs/chapter-file.example.json?raw'
import { mainLinePoints, readChapterFile, solutionGame, strayWord, type ChapterFileRead } from './chapter-file'


type Edit = (file: { chapter: Record<string, any>; [key: string]: any }) => void

function read(edit: Edit): ChapterFileRead {
  const file = JSON.parse(example)
  edit(file)
  return readChapterFile(JSON.stringify(file))
}

function problems(edit: Edit) {
  const result = read(edit)
  return result.ok ? [] : result.problems
}

describe('readChapterFile', () => {
  it('reads the documented example without problems or warnings', () => {
    const result = readChapterFile(example)
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    expect(result.warnings).toEqual([])
    expect(result.chapter.course).toEqual({ key: 'demo-book', title: 'Demo book' })
    expect(result.chapter.chapter).toMatchObject({ number: 1, area: 'tactics', page_from: 7, page_to: 14, max_points: 4, excellent: 4, good: 3, pass_mark: 2 })
    expect(result.chapter.chapter.lesson[0].diagrams).toEqual(['1-1'])
    expect(result.chapter.positions.map((position) => `${position.kind} ${position.label} ${position.sort} ${position.stars}`)).toEqual([
      'lesson 1-1 0 null',
      'test 1-1 0 1',
      'test 1-2 1 1',
      'test 1-3 2 2',
    ])
    expect(result.chapter.positions.every((position) => position.verified === null)).toBe(true)
  })

  it('rejects text that is not JSON and JSON that is not a chapter file', () => {
    expect(readChapterFile('1.e4 e5')).toEqual({ ok: false, problems: [{ code: 'json' }] })
    expect(readChapterFile('{"format": 2}')).toEqual({ ok: false, problems: [{ code: 'format' }] })
    expect(readChapterFile('[]')).toEqual({ ok: false, problems: [{ code: 'format' }] })
  })

  it('names the fields that are missing or of the wrong kind', () => {
    expect(problems((file) => { delete file.course.key; file.chapter.number = 0; file.chapter.area = 'luck'; file.chapter.exercises[0].stars = 'one' })).toEqual([
      { code: 'field', path: 'course.key' },
      { code: 'field', path: 'chapter.area' },
      { code: 'field', path: 'chapter.exercises[0].stars' },
      { code: 'field', path: 'chapter.number' },
    ])
  })

  it('rejects a position that is not legal', () => {
    // No black king.
    expect(problems((file) => { file.chapter.exercises[1].fen = '3r4/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1' })).toEqual([{ code: 'fen', kind: 'test', label: '1-2' }])
  })

  it('rejects a solution with a move that cannot be played, also inside a variation', () => {
    expect(problems((file) => { file.chapter.exercises[0].solution = '1.Rd7 Kf8 2.Rd9' })).toEqual([{ code: 'illegal', kind: 'test', label: '1-1', san: '2.Rd9' }])
    expect(problems((file) => { file.chapter.exercises[2].solution = '4.Qxf7# (4.Bxf7+ Kd7)' })).toEqual([{ code: 'illegal', kind: 'test', label: '1-3', san: 'Kd7' }])
  })

  it('catches a diagram read with the wrong side to move', () => {
    expect(problems((file) => { file.chapter.exercises[1].fen = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1' })).toEqual([{ code: 'illegal', kind: 'test', label: '1-2', san: 'Rd1#' }])
  })

  it('requires a solution for a test position but not for a lesson diagram', () => {
    expect(problems((file) => { delete file.chapter.exercises[0].solution })).toEqual([{ code: 'noSolution', kind: 'test', label: '1-1' }])
    expect(read((file) => { delete file.chapter.diagrams[0].solution }).ok).toBe(true)
  })

  it('rejects a label used twice within diagrams or within exercises, but not across them', () => {
    expect(problems((file) => { file.chapter.exercises[1].label = '1-1' })).toEqual([{ code: 'duplicate', kind: 'test', label: '1-1' }])
  })

  it('rejects a lesson section that names a diagram the file does not have', () => {
    expect(problems((file) => { file.chapter.lesson[0].diagrams = ['1-9'] })).toEqual([{ code: 'unknownDiagram', heading: 'The pattern', label: '1-9' }])
  })

  it('warns when the points of a main line differ from the stars, and when the stars differ from the scoring table', () => {
    const result = read((file) => { file.chapter.exercises[2].stars = 3 })
    expect(result).toMatchObject({ ok: true, warnings: [{ code: 'points', label: '1-3', stars: 3, points: 2 }, { code: 'maxPoints', max: 4, stars: 5 }] })
  })

  it('warns when a written check or mate mark does not fit the position', () => {
    // The king gets a flight square on h7, so the written mate is only a check.
    const result = read((file) => { file.chapter.exercises[0].fen = '6k1/5pp1/7p/8/8/8/5PPP/3R2K1 w - - 0 1' })
    expect(result).toMatchObject({ ok: true, warnings: [{ code: 'mark', kind: 'test', label: '1-1', written: 'Rd8#', actual: 'Rd8+' }] })
  })

  it('does not mind a move written with more of its origin than needed, but does mind a capture of nothing', () => {
    expect(read((file) => { file.chapter.exercises[0].solution = '1.Rdd8# {[%pts 1]}' })).toMatchObject({ ok: true, warnings: [] })
    expect(read((file) => { file.chapter.exercises[0].solution = '1.Rxd8# {[%pts 1]}' })).toMatchObject({ ok: true, warnings: [{ code: 'mark', written: 'Rxd8#', actual: 'Rd8#' }] })
  })

  it('reads a chapter without area, pages, scoring or lesson, such as a final test', () => {
    const result = read((file) => { for (const key of ['area', 'pages', 'scoring', 'lesson', 'diagrams']) delete file.chapter[key] })
    expect(result).toMatchObject({ ok: true, warnings: [], chapter: { chapter: { area: null, page_from: null, max_points: null, lesson: [] } } })
  })

  it('keeps what the file says about a checked position', () => {
    const result = read((file) => { file.chapter.exercises[0].verified = true })
    expect(result.ok && result.chapter.positions[1].verified).toBe(true)
  })
})

describe('strayWord', () => {
  it('accepts moves with numbers, glyphs, comments, variations and a result', () => {
    expect(strayWord('{Why? Because Rd9 is no move.} 1.e4 e5 2.Nf3! $1 (2.f4 exf4 3.Nf3 g5) 2...Nc6 3.O-O-O+ exd8=Q# 12...Nbd7?? *')).toBeNull()
  })

  it('finds a word that is not a move', () => {
    expect(strayWord('1.Rd7 Kf8 2.Rd9')).toBe('2.Rd9')
    expect(strayWord('1.Rd8 mate')).toBe('mate')
    expect(strayWord('1.0-0')).toBe('1.0-0')
  })
})

describe('mainLinePoints', () => {
  it('adds up the points along the main line and leaves variations out', () => {
    const game = solutionGame('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', '1.Rd7 {[%pts 1]} (1.Rd8# {[%pts 2]}) 1...Kf8 2.Rd8# {Mate. [%pts 1]}')
    if ('error' in game) throw new Error(game.error)
    expect(mainLinePoints(game)).toBe(2)
  })
})

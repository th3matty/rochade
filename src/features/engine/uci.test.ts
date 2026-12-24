import { describe, expect, it } from 'vitest'
import { chooseBuild, chooseThreads, isEngineChoice, resolveBuild, formatScore, parseInfo, scoreForWhite, whiteShare } from './uci'

describe('chooseBuild', () => {
  it('uses the multi-threaded build only on isolated pages with enough cores', () => {
    expect(chooseBuild({ isolated: true, cores: 8 })).toBe('lite')
    expect(chooseBuild({ isolated: false, cores: 8 })).toBe('lite-single')
    expect(chooseBuild({ isolated: true, cores: 2 })).toBe('lite-single')
  })

  it('keeps threads within bounds', () => {
    expect(chooseThreads('lite-single', 16)).toBe(1)
    expect(chooseThreads('lite', 4)).toBe(2)
    expect(chooseThreads('lite', 32)).toBe(8)
  })
})

describe('resolveBuild', () => {
  const strong = { isolated: true, cores: 8, fullAvailable: true }

  it('lets the app pick when nothing was chosen, and never picks the full build by itself', () => {
    expect(resolveBuild('auto', strong)).toBe('lite')
    expect(resolveBuild('auto', { ...strong, cores: 2 })).toBe('lite-single')
  })

  it('runs the chosen build where the page can', () => {
    expect(resolveBuild('lite-single', strong)).toBe('lite-single')
    expect(resolveBuild('lite', { ...strong, cores: 2 })).toBe('lite')
    expect(resolveBuild('full', strong)).toBe('full')
  })

  it('falls back to one thread when the page is not isolated', () => {
    expect(resolveBuild('lite', { ...strong, isolated: false })).toBe('lite-single')
    expect(resolveBuild('full', { ...strong, isolated: false })).toBe('lite-single')
  })

  it('falls back to the automatic pick when the full build is not on the server', () => {
    expect(resolveBuild('full', { ...strong, fullAvailable: false })).toBe('lite')
  })

  it('tells a stored choice from anything else', () => {
    expect(['auto', 'lite-single', 'lite', 'full'].every(isEngineChoice)).toBe(true)
    expect([null, '', 'turbo', 3].some(isEngineChoice)).toBe(false)
  })

  it('gives the full build several threads like the lite one', () => {
    expect(chooseThreads('full', 8)).toBe(6)
  })
})

describe('parseInfo', () => {
  it('reads depth, score and line', () => {
    const line = 'info depth 18 seldepth 24 multipv 1 score cp 31 nodes 9 nps 9 time 9 pv e2e4 e7e5 g1f3'
    expect(parseInfo(line)).toEqual({ depth: 18, score: { type: 'cp', value: 31 }, pv: ['e2e4', 'e7e5', 'g1f3'], line: 1 })
    // With several lines asked for, each says which one it is.
    expect(parseInfo('info depth 16 multipv 3 score cp -12 pv d2d4')?.line).toBe(3)
    expect(parseInfo('info depth 16 score cp 0 pv d2d4')?.line).toBe(1)
  })

  it('reads mate scores', () => {
    expect(parseInfo('info depth 5 score mate -2 pv h7h8 g2g1')?.score).toEqual({ type: 'mate', value: -2 })
  })

  it('ignores lines without a result and provisional bounds', () => {
    expect(parseInfo('info depth 20 currmove e2e4 currmovenumber 1')).toBeNull()
    expect(parseInfo('info depth 9 score cp 40 lowerbound pv e2e4')).toBeNull()
    expect(parseInfo('bestmove e2e4 ponder e7e5')).toBeNull()
  })
})

describe('score helpers', () => {
  it('flips the score for Black to move', () => {
    expect(scoreForWhite({ type: 'cp', value: 50 }, 'black')).toEqual({ type: 'cp', value: -50 })
    expect(scoreForWhite({ type: 'mate', value: 3 }, 'white')).toEqual({ type: 'mate', value: 3 })
  })

  it('formats scores', () => {
    expect(formatScore({ type: 'cp', value: 35 })).toBe('+0.35')
    expect(formatScore({ type: 'cp', value: -120 })).toBe('-1.20')
    expect(formatScore({ type: 'cp', value: 0 })).toBe('0.00')
    expect(formatScore({ type: 'mate', value: 3 })).toBe('#3')
  })

  it('maps scores onto the evaluation bar', () => {
    expect(whiteShare({ type: 'cp', value: 0 })).toBe(0.5)
    expect(whiteShare({ type: 'cp', value: 300 })).toBeGreaterThan(0.7)
    expect(whiteShare({ type: 'mate', value: -1 })).toBe(0)
  })
})

import { describe, expect, it } from 'vitest'
import { chooseBuild, chooseThreads, formatScore, parseInfo, scoreForWhite, whiteShare } from './uci'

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

describe('parseInfo', () => {
  it('reads depth, score and line', () => {
    const line = 'info depth 18 seldepth 24 multipv 1 score cp 31 nodes 9 nps 9 time 9 pv e2e4 e7e5 g1f3'
    expect(parseInfo(line)).toEqual({ depth: 18, score: { type: 'cp', value: 31 }, pv: ['e2e4', 'e7e5', 'g1f3'] })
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

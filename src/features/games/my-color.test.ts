import { describe, expect, it } from 'vitest'
import { colorByName, parseNames } from './my-color'

describe('parseNames', () => {
  it('splits at commas, semicolons and line breaks and ignores case and blanks', () => {
    expect(parseNames(' Anna Schmidt, anna_chess;\nANNA1800 ,, ')).toEqual(['anna schmidt', 'anna_chess', 'anna1800'])
    expect(parseNames('')).toEqual([])
  })
})

describe('colorByName', () => {
  const names = parseNames('Anna, anna_chess')

  it('finds your side by any of your names, whatever the case', () => {
    expect(colorByName(names, 'ANNA', 'Bob')).toBe('white')
    expect(colorByName(names, 'Bob', ' anna_chess ')).toBe('black')
  })

  it('does not guess when neither or both players are you, or a name is missing', () => {
    expect(colorByName(names, 'Bob', 'Carl')).toBeNull()
    expect(colorByName(names, 'Anna', 'anna_chess')).toBeNull()
    expect(colorByName(names, null, null)).toBeNull()
    expect(colorByName([], 'Anna', 'Bob')).toBeNull()
  })
})

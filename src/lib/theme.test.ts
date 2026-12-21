import { describe, expect, it } from 'vitest'
import { isDark, parseTheme } from './theme'

describe('parseTheme', () => {
  it('reads a stored choice and takes anything else as "system"', () => {
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('system')).toBe('system')
    expect(parseTheme(null)).toBe('system')
    expect(parseTheme('purple')).toBe('system')
  })
})

describe('isDark', () => {
  it('follows the device only while the choice is "system"', () => {
    expect(isDark('system', true)).toBe(true)
    expect(isDark('system', false)).toBe(false)
    expect(isDark('dark', false)).toBe(true)
    expect(isDark('light', true)).toBe(false)
  })
})

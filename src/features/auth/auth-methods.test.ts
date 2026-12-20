import { describe, expect, it } from 'vitest'
import { parseOAuthProviders } from './auth-methods'

describe('parseOAuthProviders', () => {
  it('returns no providers when the variable is unset or empty', () => {
    expect(parseOAuthProviders(undefined)).toEqual([])
    expect(parseOAuthProviders('')).toEqual([])
  })

  it('accepts a comma-separated list, ignoring case and spaces', () => {
    expect(parseOAuthProviders(' GitHub , google ')).toEqual(['github', 'google'])
  })

  it('drops providers the app does not support', () => {
    expect(parseOAuthProviders('github,myspace')).toEqual(['github'])
  })
})

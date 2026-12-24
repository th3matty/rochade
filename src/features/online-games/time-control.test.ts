import { describe, expect, it } from 'vitest'
import { readTimeControl } from './time-control'

describe('readTimeControl', () => {
  it('reads minutes and increment', () => {
    expect(readTimeControl('600')).toEqual({ clock: '10+0' })
    expect(readTimeControl('900+10')).toEqual({ clock: '15+10' })
    expect(readTimeControl('90+1')).toEqual({ clock: '1.5+1' })
  })

  it('reads the days per move of a daily game', () => {
    expect(readTimeControl('1/86400')).toEqual({ days: 1 })
    expect(readTimeControl('1/259200')).toEqual({ days: 3 })
  })

  it('gives nothing for a text it does not know', () => {
    expect(readTimeControl(null)).toBeNull()
    expect(readTimeControl('-')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { THEME_ICONS, THEME_MENU_OPTIONS } from './theme'

describe('theme sync points', () => {
  it('lists every theme exactly once in the menu', () => {
    const values = THEME_MENU_OPTIONS.map(option => option.value)
    expect(new Set(values).size).toBe(values.length)
    expect([...values].sort()).toEqual(Object.keys(THEME_ICONS).sort())
  })

  it('provides an icon for every theme', () => {
    for (const icon of Object.values(THEME_ICONS)) {
      expect(icon).toBeTruthy()
    }
  })
})

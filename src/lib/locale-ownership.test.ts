import { describe, expect, it } from 'vitest'
import { en } from './locales/en'
import { zhCN } from './locales/zh-CN'
import { zhTW } from './locales/zh-TW'
import { en as sharedEn } from '@codepg/ui-lib/i18n/locales/en'
import { zhCN as sharedZhCN } from '@codepg/ui-lib/i18n/locales/zh-CN'
import { zhTW as sharedZhTW } from '@codepg/ui-lib/i18n/locales/zh-TW'

// The app's dictionary merges over the shared one (app wins), so a duplicate
// re-declaration silently freezes the package's text out of this app — and a
// duplicate with a wrong placeholder never surfaces. The app's locales may only
// carry keys the package does not define. A deliberate product label is the one
// exception: add its dotted path to the allowlist below with a one-line reason.
const DELIBERATE_OVERRIDES: string[] = []

function flatKeys(value: unknown, prefix = '', keys: string[] = []): string[] {
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (child && typeof child === 'object') flatKeys(child, path, keys)
    else keys.push(path)
  }
  return keys
}

describe('app locale ownership', () => {
  const pairs = [
    ['en', en, sharedEn],
    ['zh-TW', zhTW, sharedZhTW],
    ['zh-CN', zhCN, sharedZhCN],
  ] as const

  for (const [name, own, shared] of pairs) {
    it(`declares no key the package already defines (${name})`, () => {
      const sharedKeys = new Set(flatKeys(shared))
      const duplicates = flatKeys(own).filter(key => sharedKeys.has(key) && !DELIBERATE_OVERRIDES.includes(key))
      expect(duplicates).toEqual([])
    })
  }
})

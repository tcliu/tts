import { describe, expect, it } from 'vitest'
import { createAppI18n } from './i18n.svelte'

// The app resolves every label through the package's store over a deep merge of
// the shared dictionary and the app's own. These cases guard the wiring the
// merge test cannot see: either dictionary's keys must resolve through the one
// store the app creates, in every locale, and a provider-less render must still
// get the app's dictionary rather than the package's English-only fallback.
describe('createAppI18n', () => {
  it('resolves the app dictionary and the shared dictionary through one store', () => {
    const i18n = createAppI18n()

    expect(i18n.t('metadata.stale')).toBe('Sentence info cleared after edit.')
    expect(i18n.t('common.close')).toBe('Close')
  })

  it('switches both dictionaries to the selected locale', () => {
    const i18n = createAppI18n()

    i18n.setLocale('zh-TW')
    expect(i18n.locale).toBe('zh-TW')
    expect(i18n.t('metadata.stale')).toBe('編輯後已清除句子資訊。')
    expect(i18n.t('common.close')).toBe('關閉')

    i18n.setLocale('zh-CN')
    expect(i18n.t('metadata.stale')).toBe('编辑后已清除句子信息。')
    // The app defines no `common` group, so this is the shared dictionary's
    // zh-CN asset — a mis-wired merge would leave shared labels in English.
    expect(i18n.t('common.close')).toBe('关闭')
  })
})

describe('getI18nContext fallback registration', () => {
  it('registers the app store where a provider-less render looks for it', () => {
    // `getI18nContext()` itself only runs during component initialisation, so a
    // test cannot call it directly. What the app owns here is the registration:
    // the package reads the factory from this global symbol so that the app's
    // copy and the package's copy of the store module share one fallback.
    const factory = (globalThis as Record<symbol, unknown>)[Symbol.for('ui-lib:i18n-fallback')]

    expect(typeof factory).toBe('function')
    expect((factory as () => ReturnType<typeof createAppI18n>)().t('metadata.stale')).toBe(
      'Sentence info cleared after edit.',
    )
  })
})

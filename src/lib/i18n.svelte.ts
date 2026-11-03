// i18n.svelte.ts — the app's translations, over the package's store.
//
// The shared components read their labels through the package's store, so the
// app sets that store: its own dictionary carries the app's keys, the
// package's dictionary carries the shared ones, and the app's key wins where
// both define a name. The store itself, the context and the lookup come from
// the package, so there is exactly one store in the app.

import {
  createI18nStore,
  getI18nContext as getPackageI18nContext,
  setDefaultI18nStore,
  setI18nContext as setPackageI18nContext,
} from '@codepg/ui-lib/i18n/store.svelte'
import type { I18nStore as PackageI18nStore, Locale } from '@codepg/ui-lib/i18n/store.svelte'
import { en as sharedEn } from '@codepg/ui-lib/i18n/locales/en'
import { zhCN as sharedZhCN } from '@codepg/ui-lib/i18n/locales/zh-CN'
import { zhTW as sharedZhTW } from '@codepg/ui-lib/i18n/locales/zh-TW'
import { mergeDictionary } from './i18n-merge'
import { en } from './locales/en'
import { zhCN } from './locales/zh-CN'
import { zhTW } from './locales/zh-TW'

// The locale union is the package's: one list of supported locales keeps the
// app's call sites and the shared store's in step. Re-exported under the name
// the app's modules already import.
export type { Locale } from '@codepg/ui-lib/i18n/store.svelte'

// Switcher entries; every locale is labelled in its own language. The order is
// the app's own (traditional before simplified), which is why this array is
// kept here instead of importing the package's differently-ordered list.
export const LOCALES: { code: Locale; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'zh-CN', label: '简体中文' },
]

// The app keeps its locale nowhere in the shared store: it passes no storage
// key, so the package's store never persists. Locale persistence belongs to
// `use-settings.svelte.ts`, which owns the `tts:web-settings` blob and calls
// the store's setLocale on hydrate.
const STORAGE_KEY: string | null = null

// Dotted-path key union over the merged dictionary
// ('editor.toast.copied', 'common.close', ...). Call sites keep using the same
// strings; only the dictionary shape changed.
type DottedKey<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${DottedKey<T[K]>}`
}[keyof T & string]

// Nested message tree matching the source shape, with plain strings at the
// leaves. Typing each app locale against `en` keeps a missing translation a
// build error even though the store is the package's.
export type LocaleMessages<T> = {
  [K in keyof T]: T[K] extends string ? string : LocaleMessages<T[K]>
}

// The app's store: the shared dictionary under the app's own, so a shared
// label the app does not define still resolves. The merge is deep (see
// `i18n-merge.ts`).
const dictionaries = {
  en: mergeDictionary(sharedEn, en),
  'zh-TW': mergeDictionary(sharedZhTW, zhTW),
  'zh-CN': mergeDictionary(sharedZhCN, zhCN),
}

export type MessageKey = DottedKey<typeof dictionaries.en>

// The store type is the package's, keyed by the app's dictionary: a shared
// component reads the store it is handed, and the app's own keys have to be
// part of it.
export type I18nStore<TKey extends string = MessageKey, TLocale extends string = Locale> = PackageI18nStore<
  TKey,
  TLocale
>

export function createAppI18n() {
  return createI18nStore<MessageKey, Locale>(dictionaries, 'en', STORAGE_KEY)
}

// The app's store is the fallback for a component rendered without a provider
// (a test, an island), so the app's own labels resolve there too.
setDefaultI18nStore(() => createAppI18n())

export function setI18nContext(store: ReturnType<typeof createAppI18n>) {
  return setPackageI18nContext(store)
}

export function getI18nContext() {
  return getPackageI18nContext<MessageKey>()
}

import {
  REFERENCE_LANGUAGES,
  SPEEDS,
  defaultGroupByLanguage,
  defaultVoiceByLanguage,
  SPOKEN_GROUP,
  toWrittenLang,
  voiceForSelection,
} from './tts-reference'
import { getI18nContext, type Locale, type I18nStore } from '#lib/i18n.svelte.js'

const STORAGE_KEY = 'tts:web-settings'
const SAVE_DEBOUNCE_MS = 300
const MIN_CONCURRENCY = 1
const MAX_CONCURRENCY = 8
export const DEFAULT_SPEED = 1
export const DEFAULT_CONCURRENCY = 4

export type UiTheme =
  'dark' | 'light' | 'ember' | 'sepia' | 'nebula' | 'olive' | 'forest' | 'graphite' | 'plum' | 'mint' | 'lavender'

export interface SettingsHandle {
  readonly locale: Locale
  setLocale: (locale: Locale) => void
  content: string
  readonly speed: number
  setSpeed: (speed: number) => void
  readonly synthesisConcurrency: number
  setSynthesisConcurrency: (value: number) => void
  resetSpeed: () => void
  resetSynthesisConcurrency: () => void
  readonly theme: UiTheme
  setTheme: (theme: UiTheme) => void
  readonly voiceSelections: Record<string, string>
  readonly groupSelections: Record<string, string>
  readonly canPlay: boolean
  resolveVoiceForSegment: (segmentLang: string) => ReturnType<typeof voiceForSelection>
  selectGroup: (languageCode: string, group: string) => void
  selectVoice: (languageCode: string, voiceId: string) => void
  resetVoices: () => void
  hydrate: () => () => void
}

export function useSettings(provided?: I18nStore): SettingsHandle {
  const i18n = provided ?? getI18nContext()
  let storageReady = $state(false)
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let pendingSave: Record<string, unknown> | null = null
  let content = $state('')
  let speed = $state<number>(DEFAULT_SPEED)
  let synthesisConcurrency = $state<number>(DEFAULT_CONCURRENCY)
  let voiceSelections = $state<Record<string, string>>(defaultVoiceByLanguage())
  let groupSelections = $state<Record<string, string>>(defaultGroupByLanguage())
  let theme = $state<UiTheme>('dark')

  const canPlay = $derived(content.trim().length > 0)

  function flushSettingsSave() {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (!storageReady || typeof localStorage === 'undefined' || !pendingSave) {
      return
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pendingSave))
    } catch (error) {
      // Quota/private-mode failures keep the in-memory settings authoritative.
      console.error('Failed to persist settings to localStorage', { error })
    }
    pendingSave = null
  }

  $effect(() => {
    if (!storageReady || typeof localStorage === 'undefined') {
      return
    }
    pendingSave = {
      locale: i18n.locale,
      content,
      speed,
      synthesisConcurrency,
      voiceSelections,
      groupSelections,
      theme,
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
    }
    saveTimer = setTimeout(flushSettingsSave, SAVE_DEBOUNCE_MS)
  })

  $effect(() => {
    if (typeof document === 'undefined') {
      return
    }
    // Dark is the default palette and needs no attribute; every other theme
    // opts in via data-theme, matching the pre-paint script in app.html.
    if (theme === 'dark') {
      delete document.documentElement.dataset.theme
    } else {
      document.documentElement.dataset.theme = theme
    }
  })

  let hydrateRan = false

  function hydrate(): () => void {
    if (hydrateRan) return () => {}
    hydrateRan = true
    if (typeof localStorage !== 'undefined') {
      let saved: string | null = null
      try {
        saved = localStorage.getItem(STORAGE_KEY)
      } catch {
        // Storage unavailable (private mode): keep the defaults.
      }
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as {
            locale?: Locale
            content?: string
            speed?: number
            voiceSelections?: Record<string, string>
            groupSelections?: Record<string, string>
            synthesisConcurrency?: number
            theme?: UiTheme
          }
          if (parsed.locale === 'en' || parsed.locale === 'zh-TW' || parsed.locale === 'zh-CN') {
            i18n.setLocale(parsed.locale)
          }
          content = parsed.content ?? content
          speed = SPEEDS.includes((parsed.speed ?? 1) as (typeof SPEEDS)[number]) ? (parsed.speed ?? 1) : 1
          voiceSelections = { ...voiceSelections, ...(parsed.voiceSelections ?? {}) }
          groupSelections = { ...groupSelections, ...(parsed.groupSelections ?? {}) }
          if (
            parsed.theme === 'dark' ||
            parsed.theme === 'light' ||
            parsed.theme === 'ember' ||
            parsed.theme === 'sepia' ||
            parsed.theme === 'nebula' ||
            parsed.theme === 'olive' ||
            parsed.theme === 'forest' ||
            parsed.theme === 'graphite' ||
            parsed.theme === 'plum' ||
            parsed.theme === 'mint' ||
            parsed.theme === 'lavender'
          ) {
            theme = parsed.theme
          }
          synthesisConcurrency =
            typeof parsed.synthesisConcurrency === 'number' &&
            parsed.synthesisConcurrency >= MIN_CONCURRENCY &&
            parsed.synthesisConcurrency <= MAX_CONCURRENCY
              ? parsed.synthesisConcurrency
              : 4
        } catch {
          // Ignore invalid local storage data.
        }
      }
    }
    storageReady = true
    window.addEventListener('pagehide', flushSettingsSave)
    return () => window.removeEventListener('pagehide', flushSettingsSave)
  }

  function resolveVoiceForSegment(segmentLang: string) {
    const languageCode = toWrittenLang(segmentLang)
    const group = SPOKEN_GROUP[segmentLang] ?? groupSelections[languageCode] ?? ''
    return voiceForSelection(languageCode, voiceSelections[languageCode], group)
  }

  function selectGroup(languageCode: string, group: string) {
    groupSelections = { ...groupSelections, [languageCode]: group }
    const nextVoice = voiceForSelection(languageCode, voiceSelections[languageCode], group)
    if (nextVoice) {
      voiceSelections = { ...voiceSelections, [languageCode]: nextVoice.edge }
    }
  }

  function selectVoice(languageCode: string, voiceId: string) {
    const language = REFERENCE_LANGUAGES.find(item => item.code === languageCode)
    const voice = language?.voices.find(item => item.edge === voiceId)
    if (voice?.group) {
      groupSelections = { ...groupSelections, [languageCode]: voice.group }
    }
    voiceSelections = { ...voiceSelections, [languageCode]: voiceId }
  }

  function resetVoices() {
    voiceSelections = defaultVoiceByLanguage()
    groupSelections = defaultGroupByLanguage()
  }

  return {
    get locale() {
      return i18n.locale
    },
    setLocale(next: Locale) {
      i18n.setLocale(next)
    },
    get content() {
      return content
    },
    set content(value) {
      content = value
    },
    get speed() {
      return speed
    },
    setSpeed(next) {
      speed = next
    },
    get synthesisConcurrency() {
      return synthesisConcurrency
    },
    setSynthesisConcurrency(next) {
      synthesisConcurrency = next
    },
    resetSpeed() {
      speed = DEFAULT_SPEED
    },
    resetSynthesisConcurrency() {
      synthesisConcurrency = DEFAULT_CONCURRENCY
    },
    get theme() {
      return theme
    },
    setTheme(next) {
      theme = next
    },
    get voiceSelections() {
      return voiceSelections
    },
    get groupSelections() {
      return groupSelections
    },
    get canPlay() {
      return canPlay
    },
    resolveVoiceForSegment,
    selectGroup,
    selectVoice,
    resetVoices,
    hydrate,
  }
}

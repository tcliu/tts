import { afterEach, describe, expect, it, vi } from 'vitest'
import { REFERENCE_LANGUAGES, SPEED_OPTIONS } from '../tts-reference'
import { segmentLanguageName } from '../ui-text'
import {
  buildChipGenderOptions,
  buildChipLangOptions,
  buildChipLocaleOptions,
  buildChipVoiceOptions,
  buildVoiceChipOptions,
  buildWrittenLabel,
  chipVoiceLabel,
  handleGenderChipSelect,
  handleLangChipSelect,
  handleLocaleChipSelect,
  handleSpeedChipSelect,
  handleVoiceChipSelect,
  handleVoiceResetSelect,
  speedChipOptions,
} from './chips'

function lang(code: string) {
  const found = REFERENCE_LANGUAGES.find(item => item.code === code)
  if (!found) throw new Error(`missing language ${code}`)
  return found
}

function voiceLocale(edge: string): string {
  return edge.split('-').slice(0, 2).join('-')
}

afterEach(() => vi.restoreAllMocks())

describe('chip labels', () => {
  it('builds a voice label with locale and optional group', () => {
    expect(chipVoiceLabel({ name: 'Aria', gender: 'Female', edge: 'en-US-AriaNeural' })).toBe('Aria · Female · en-US')
    expect(chipVoiceLabel({ name: 'Xiaoxiao', gender: 'Female', edge: 'zh-CN-XiaoxiaoNeural', group: 'Mandarin' })).toBe(
      'Xiaoxiao · Female · zh-CN · Mandarin',
    )
  })

  it('maps every reference language to a labelled option', () => {
    const options = buildChipLangOptions('en')
    expect(options).toHaveLength(REFERENCE_LANGUAGES.length)
    expect(options[0]).toEqual({
      value: REFERENCE_LANGUAGES[0].code,
      label: `${segmentLanguageName('en', REFERENCE_LANGUAGES[0].code)} · ${REFERENCE_LANGUAGES[0].code}`,
    })
  })

  it('labels the written language and falls back to empty', () => {
    expect(buildWrittenLabel('en', 'en')).toBe(segmentLanguageName('en', 'en'))
    expect(buildWrittenLabel('en', '')).toBe('')
  })
})

describe('voice/locale/gender option builders', () => {
  it('returns no options without a language, and the full list with one', () => {
    expect(buildVoiceChipOptions('')).toEqual([])
    expect(buildVoiceChipOptions('en')).toEqual(lang('en').voices)
  })

  it('filters voices by locale', () => {
    const locale = voiceLocale(lang('en').voices[0].edge)
    const filtered = buildVoiceChipOptions('en', locale)
    expect(filtered.length).toBeGreaterThan(0)
    expect(filtered.every(voice => voiceLocale(voice.edge) === locale)).toBe(true)
  })

  it('maps voices to value/label options', () => {
    const voices = buildChipVoiceOptions(lang('en').voices)
    expect(voices[0]).toEqual({ value: lang('en').voices[0].edge, label: chipVoiceLabel(lang('en').voices[0]) })
  })

  it('lists the distinct locales and genders the language exposes', () => {
    const locales = buildChipLocaleOptions('en')
    expect(locales.length).toBeGreaterThan(0)
    expect(new Set(locales.map(option => option.value)).size).toBe(locales.length)
    expect(buildChipLocaleOptions('')).toEqual([])

    const locale = locales[0].value
    const genders = buildChipGenderOptions('en', locale)
    expect(genders.length).toBeGreaterThan(0)
    expect(genders.every(option => option.value === option.label)).toBe(true)
  })
})

describe('chip selection handlers', () => {
  it('exposes the shared speed options', () => {
    expect(speedChipOptions).toBe(SPEED_OPTIONS)
  })

  it('forwards a finite speed and ignores a non-numeric one', () => {
    const setPlaybackSpeed = vi.fn()
    handleSpeedChipSelect({ setPlaybackSpeed }, '1.5')
    expect(setPlaybackSpeed).toHaveBeenCalledWith(1.5)
    handleSpeedChipSelect({ setPlaybackSpeed }, 'abc')
    expect(setPlaybackSpeed).toHaveBeenCalledTimes(1)
  })

  it('overrides the position segment language, guarding no-position and errors', async () => {
    const overrideSegmentLanguage = vi.fn(async () => {})
    await handleLangChipSelect({ positionSegmentIndex: -1, overrideSegmentLanguage }, 'en')
    expect(overrideSegmentLanguage).not.toHaveBeenCalled()

    await handleLangChipSelect({ positionSegmentIndex: 2, overrideSegmentLanguage }, 'en')
    expect(overrideSegmentLanguage).toHaveBeenCalledWith(2, 'en')

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const failing = vi.fn(async () => {
      throw new Error('nope')
    })
    await expect(handleLangChipSelect({ positionSegmentIndex: 0, overrideSegmentLanguage: failing }, 'en')).resolves.toBeUndefined()
  })

  it('overrides the voice, guarding no-position and empty edge', async () => {
    const overrideSegmentVoice = vi.fn(async () => {})
    await handleVoiceChipSelect({ positionSegmentIndex: -1, overrideSegmentVoice }, 'edge')
    await handleVoiceChipSelect({ positionSegmentIndex: 0, overrideSegmentVoice }, '')
    expect(overrideSegmentVoice).not.toHaveBeenCalled()
    await handleVoiceChipSelect({ positionSegmentIndex: 0, overrideSegmentVoice }, 'edge')
    expect(overrideSegmentVoice).toHaveBeenCalledWith(0, 'edge')
  })

  it('resets the position segment voice, guarding no-position and errors', async () => {
    const resetSegmentVoice = vi.fn(async () => {})
    await handleVoiceResetSelect({ positionSegmentIndex: -1, resetSegmentVoice })
    expect(resetSegmentVoice).not.toHaveBeenCalled()

    await handleVoiceResetSelect({ positionSegmentIndex: 2, resetSegmentVoice })
    expect(resetSegmentVoice).toHaveBeenCalledWith(2)

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const failing = vi.fn(async () => {
      throw new Error('nope')
    })
    await expect(
      handleVoiceResetSelect({ positionSegmentIndex: 0, resetSegmentVoice: failing }),
    ).resolves.toBeUndefined()
  })

  it('resolves a locale pick to the language first matching voice', async () => {
    const first = lang('en').voices[0]
    const overrideSegmentVoice = vi.fn(async () => {})
    await handleLocaleChipSelect(
      { positionSegmentIndex: 0, positionLanguageCode: 'en', overrideSegmentVoice },
      voiceLocale(first.edge),
    )
    expect(overrideSegmentVoice).toHaveBeenCalledWith(0, first.edge)
  })

  it('resolves a gender pick within the current locale', async () => {
    const first = lang('en').voices[0]
    const overrideSegmentVoice = vi.fn(async () => {})
    await handleGenderChipSelect(
      { positionSegmentIndex: 0, positionLanguageCode: 'en', positionVoiceEdge: first.edge, overrideSegmentVoice },
      first.gender,
    )
    expect(overrideSegmentVoice).toHaveBeenCalledWith(0, first.edge)
  })
})

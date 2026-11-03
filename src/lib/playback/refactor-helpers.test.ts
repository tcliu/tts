import { describe, expect, it } from 'vitest'
import {
  emptyPositionVoiceFacts,
  positionLanguageCodeAt,
  positionSegmentLangAt,
  positionSegmentTextAt,
  positionVoiceFacts,
} from './position-facts'
import { startAtForCharOffset } from './info-panel'
import { getHighlightRangeForPosition } from './highlight'
import { locateBoundaryStartWithinOrBefore } from './boundaries'
import { charOffsetAtPosition, locateCaretBoundaryAtOrBefore } from './voice-remap'
import { statusForReason } from './position-info'
import { ensureSegments, sessionMatchesEditor } from './session-access'
import { createEmptySession } from './session'
import type { SegmentMeta } from './types'
import type { TtsSegment, TtsVoice } from '../tts-reference'
import type { I18nStore } from '#lib/i18n.svelte.js'

const voice: TtsVoice = {
  name: 'Aria',
  gender: 'Female',
  edge: 'en-US-AriaNeural',
  source: 'edge',
}

describe('position-facts', () => {
  it('derives voice name, gender, locale, and edge', () => {
    expect(positionVoiceFacts(voice)).toEqual({
      name: 'Aria',
      gender: 'Female',
      locale: 'en-US',
      edge: 'en-US-AriaNeural',
    })
  })

  it('returns empty facts without a voice', () => {
    expect(positionVoiceFacts(undefined)).toEqual(emptyPositionVoiceFacts())
  })

  it('reads the segment text, lang, and written language at an index', () => {
    const session = { ...createEmptySession(), segments: [{ text: '你好', lang: 'yue', indexStart: 0, indexEnd: 1 }] }
    expect(positionSegmentTextAt(session, 0)).toBe('你好')
    expect(positionSegmentLangAt(session, 0)).toBe('yue')
    expect(positionLanguageCodeAt(session, 0)).toBe('zh')
  })

  it('returns empty strings out of range', () => {
    const session = createEmptySession()
    expect(positionSegmentTextAt(session, 0)).toBe('')
    expect(positionSegmentLangAt(session, 0)).toBe('')
  })
})

describe('statusForReason', () => {
  const i18n: Pick<I18nStore, 't'> = { t: (key: string) => `t:${key}` }
  it('maps every reason to its message key', () => {
    expect(statusForReason(i18n, 'stopped')).toBe('t:playback.stopped')
    expect(statusForReason(i18n, 'switching')).toBe('t:playback.switching')
    expect(statusForReason(i18n, 'finished')).toBe('t:playback.finished')
    expect(statusForReason(i18n, 'error')).toBe('t:playback.failed')
    expect(statusForReason(i18n, 'ready')).toBe('t:playback.ready')
  })
})

describe('info-panel startAtForCharOffset', () => {
  function meta(overrides: Partial<SegmentMeta>): SegmentMeta {
    return {
      index: 0,
      lang: 'en',
      text: 'hello world',
      ranges: [],
      boundaries: [],
      baseOffset: 0,
      ...overrides,
    }
  }

  const deps = (m: SegmentMeta | undefined, duration = 0) => ({
    getMeta: () => m,
    getSegmentDuration: () => duration,
  })

  it('prefers a matching word boundary', () => {
    expect(startAtForCharOffset(deps(meta({ wordBoundaries: [{ offset: 6, at: 1.5 }] })), 0, 6)).toBe(1.5)
  })

  it('falls back to a sentence boundary when no word matches', () => {
    expect(startAtForCharOffset(deps(meta({ boundaries: [{ offset: 6, at: 1.2 }] })), 0, 6)).toBe(1.2)
  })

  it('interpolates a highlight range when no boundary matches', () => {
    const m = meta({ ranges: [{ start: 6, end: 11, lang: 'en' }] })
    expect(startAtForCharOffset(deps(m, 2), 0, 6)).toBeCloseTo((6 / 11) * 2)
  })

  it('returns 0 for a missing meta or an unmatched offset', () => {
    expect(startAtForCharOffset(deps(undefined), 0, 6)).toBe(0)
    expect(startAtForCharOffset(deps(meta({})), 0, 6)).toBe(0)
  })

  it('drops the segment spokenStart from a matched boundary', () => {
    // Boundary timestamps are media-absolute; resume times are spoken-relative.
    expect(
      startAtForCharOffset(deps(meta({ spokenStart: 0.4, wordBoundaries: [{ offset: 6, at: 1.2 }] })), 0, 6),
    ).toBeCloseTo(0.8, 5)
    expect(
      startAtForCharOffset(deps(meta({ spokenStart: 0.4, boundaries: [{ offset: 6, at: 1.2 }] })), 0, 6),
    ).toBeCloseTo(0.8, 5)
  })
})

describe('spoken-relative boundary time helpers', () => {
  const segment = { text: 'Alpha beta gamma.', lang: 'en', indexStart: 0, indexEnd: 17 } as TtsSegment
  function metaWith(overrides: Partial<SegmentMeta>): SegmentMeta {
    return {
      index: 0,
      lang: 'en',
      text: segment.text,
      ranges: [],
      boundaries: [],
      baseOffset: 0,
      spokenStart: 0.4,
      ...overrides,
    }
  }
  const boundaries = [
    { offset: 0, at: 0.4, text: 'Alpha' },
    { offset: 6, at: 0.8, text: 'beta' },
  ]

  it('drops spokenStart when resolving a caret boundary', () => {
    expect(locateCaretBoundaryAtOrBefore(boundaries, 0, 0, 0.4)).toBe(0)
    expect(locateCaretBoundaryAtOrBefore(boundaries, 0, 6, 0.4)).toBeCloseTo(0.4, 5)
    // Default spokenStart 0 keeps the media-absolute time for callers that do
    // not track the leading silence.
    expect(locateCaretBoundaryAtOrBefore(boundaries, 0, 0)).toBeCloseTo(0.4, 5)
  })

  it('drops spokenStart when locating a selected range boundary', () => {
    expect(locateBoundaryStartWithinOrBefore(boundaries, 0, { from: 6, to: 10 }, 0.4)).toBeCloseTo(0.4, 5)
    expect(locateBoundaryStartWithinOrBefore(boundaries, 0, { from: 6, to: 10 })).toBeCloseTo(0.8, 5)
  })

  it('drops spokenStart in the before-range fallback', () => {
    // Range after every boundary: fall through to the last boundary at or before.
    expect(locateBoundaryStartWithinOrBefore(boundaries, 0, { from: 20, to: 25 }, 0.4)).toBeCloseTo(0.4, 5)
    // Range between boundaries: the loop breaks on the first boundary past it.
    expect(locateBoundaryStartWithinOrBefore(boundaries, 0, { from: 2, to: 5 }, 0.4)).toBeCloseTo(0, 5)
  })

  it('re-bases a spoken-relative position onto media-absolute boundaries', () => {
    const meta = metaWith({ boundaries, wordBoundaries: boundaries })
    expect(charOffsetAtPosition(meta, segment, 0, 1.6)).toBe(0)
    expect(charOffsetAtPosition(meta, segment, 0.4, 1.6)).toBe(6)
  })
})

describe('getHighlightRangeForPosition spoken-relative input', () => {
  const segment = { text: 'Alpha beta gamma.', lang: 'en', indexStart: 0, indexEnd: 17 } as TtsSegment
  const wordBoundaries = [
    { offset: 0, at: 0.4, text: 'Alpha' },
    { offset: 6, at: 0.8, text: 'beta' },
    { offset: 11, at: 1.2, text: 'gamma.' },
  ]
  const meta: SegmentMeta = {
    index: 0,
    lang: 'en',
    text: segment.text,
    ranges: [{ start: 0, end: 17, lang: 'en' }],
    boundaries: wordBoundaries,
    wordBoundaries,
    baseOffset: 0,
    spokenStart: 0.4,
    spokenEnd: 2,
    duration: 1.6,
  }

  it('re-bases a spoken-relative position before matching boundaries', () => {
    // at=0 is the start of speech (media 0.4); at=0.4 is media 0.8.
    expect(getHighlightRangeForPosition(meta, segment, 0, 0)).toEqual({ from: 0, to: 5 })
    expect(getHighlightRangeForPosition(meta, segment, 0.4, 0)).toEqual({ from: 6, to: 10 })
  })
})

describe('session-access', () => {
  const base = {
    segments: [{ text: 'hi', lang: 'en', indexStart: 0, indexEnd: 1 }],
    sourceContent: 'hi',
    selectedRange: null,
    resumeSelection: null,
    selectionScoped: false,
    content: 'hi',
  }

  it('matches when the editor selection equals the recorded selection', () => {
    expect(sessionMatchesEditor({ ...base, editorSelection: null })).toBe(true)
  })

  it('matches when the editor selection equals the resume selection', () => {
    expect(sessionMatchesEditor({ ...base, resumeSelection: { from: 0, to: 2 }, editorSelection: { from: 0, to: 2 } })).toBe(
      true,
    )
  })

  it('rejects when content changed or no segments exist', () => {
    expect(sessionMatchesEditor({ ...base, content: 'other', editorSelection: null })).toBe(false)
    expect(sessionMatchesEditor({ ...base, segments: [], editorSelection: null })).toBe(false)
  })

  it('reuses existing segments when content is unchanged and present', () => {
    const existing = base.segments
    expect(
      ensureSegments({
        sessionSegments: existing,
        sourceContent: 'hi',
        content: 'hi',
        fullSegmentsFor: () => [],
      }),
    ).toBe(existing)
  })

  it('splits fresh when content changed', () => {
    const fresh = [{ text: 'yo', lang: 'en', indexStart: 0, indexEnd: 1 }]
    expect(
      ensureSegments({
        sessionSegments: base.segments,
        sourceContent: 'old',
        content: 'new',
        fullSegmentsFor: () => fresh,
      }),
    ).toBe(fresh)
  })
})

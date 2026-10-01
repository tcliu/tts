import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { TtsBoundary } from './tts-reference'
import {
  buildSynthesisCacheZip,
  deriveSentenceRowsForExport,
  hashForFilename,
  zipFilenameForEntries,
} from './synthesis-cache-export'
import { attachPlaybackBounds, type PlaybackRow } from './synthesis-cache/audio-bounds'
import type { SynthesisCacheEntry } from './tts-client'

type LevelSpec = { until: number; level: number }

// Piecewise-constant buffer: windowRms of a constant region equals its level,
// which keeps the quiet/onset assertions exact up to window granularity.
function makeBuffer(specs: LevelSpec[], sampleRate = 24_000): AudioBuffer {
  const duration = specs[specs.length - 1]?.until ?? 0
  const data = new Float32Array(Math.ceil(duration * sampleRate))
  let prev = 0
  for (const spec of specs) {
    const i0 = Math.floor(prev * sampleRate)
    const i1 = Math.min(data.length, Math.floor(spec.until * sampleRate))
    for (let i = i0; i < i1; i += 1) data[i] = spec.level
    prev = spec.until
  }
  return {
    duration,
    sampleRate,
    length: data.length,
    numberOfChannels: 1,
    getChannelData: () => data,
  } as unknown as AudioBuffer
}

function row(index: number, offset: number, at: number, endAt: number, text: string): PlaybackRow {
  return { index, offset, at, end_at: endAt, duration: endAt - at, text, play_at: at, play_end: endAt }
}

type DerivedRow = { at: number; end_at: number; offset: number; duration: number | null; text: string }

function expectRows(actual: DerivedRow[], expected: DerivedRow[]) {
  expect(actual).toHaveLength(expected.length)
  for (let i = 0; i < expected.length; i += 1) {
    expect(actual[i]).toMatchObject({ offset: expected[i].offset, text: expected[i].text })
    expect(actual[i].at).toBeCloseTo(expected[i].at, 9)
    expect(actual[i].end_at).toBeCloseTo(expected[i].end_at, 9)
    expect(actual[i].duration).not.toBeNull()
    expect(actual[i].duration as number).toBeCloseTo(expected[i].duration as number, 9)
  }
}

function makeEntry(
  text: string,
  boundaries: TtsBoundary[],
  wordBoundaries: TtsBoundary[],
  spokenStart = 0.1,
  spokenEnd = 1.1,
): SynthesisCacheEntry {
  return {
    key: 'key',
    savedAt: 0,
    text,
    voiceId: 'zh-HK-TestNeural',
    rate: 1,
    bytes: 0,
    segment: {
      blob: new Blob(),
      boundaries,
      wordBoundaries,
      spokenStart,
      spokenEnd,
      etag: 'etag',
      rate: 1,
    },
  }
}

describe('hashForFilename', () => {
  it('is a 12-char url-safe token', () => {
    expect(hashForFilename('hello world')).toMatch(/^[A-Za-z0-9_-]{12}$/)
  })

  it('is deterministic and trims surrounding whitespace', () => {
    expect(hashForFilename('  hello ')).toBe(hashForFilename('hello'))
  })

  it('differs across inputs', () => {
    expect(hashForFilename('a')).not.toBe(hashForFilename('b'))
  })
})

describe('zipFilenameForEntries', () => {
  it('names a single-entry zip after the segment', () => {
    const [entry] = zipFixtures(1)
    expect(zipFilenameForEntries([entry])).toMatch(/^.{12}-zh-HK-TestNeural-\d{14}Z\.zip$/)
  })

  it('uses a generic name for multi-entry zips', () => {
    const entries = zipFixtures(2)
    expect(zipFilenameForEntries(entries)).toMatch(/^synthesis-cache-\d{14}Z\.zip$/)
  })
})

function zipFixtures(count: number): SynthesisCacheEntry[] {
  return Array.from({ length: count }, (_, i) => makeEntry(`文本 ${i}`, [], []))
}

describe('deriveSentenceRowsForExport', () => {
  it('derives one row per space-separated range from word boundaries', () => {
    const entry = makeEntry(
      '你好 世界',
      [{ offset: 0, at: 0.1, duration: 0.9, text: '你好 世界' }],
      [
        { offset: 0, at: 0.1, duration: 0.4, text: '你好' },
        { offset: 3, at: 0.7, duration: 0.4, text: '世界' },
      ],
    )
    const rows = deriveSentenceRowsForExport(entry, 1.0, [
      { at: 0.1, offset: 0, text: '你好', duration: 0.4 },
      { at: 0.7, offset: 3, text: '世界', duration: 0.4 },
    ])
    expectRows(rows, [
      { at: 0.1, end_at: 0.5, offset: 0, duration: 0.4, text: '你好' },
      { at: 0.7, end_at: 1.1, offset: 3, duration: 0.4, text: '世界' },
    ])
  })

  it('falls back to sentence boundaries when ranges alone do not split the text', () => {
    const boundaries: TtsBoundary[] = [
      { offset: 0, at: 0.1, duration: 0.4, text: '你好' },
      { offset: 2, at: 0.7, duration: 0.4, text: '世界' },
    ]
    const entry = makeEntry('你好世界', boundaries, boundaries)
    const rows = deriveSentenceRowsForExport(entry, 1.0, [
      { at: 0.1, offset: 0, text: '你好', duration: 0.4 },
      { at: 0.7, offset: 2, text: '世界', duration: 0.4 },
    ])
    expectRows(rows, [
      { at: 0.1, end_at: 0.5, offset: 0, duration: 0.4, text: '你好' },
      { at: 0.7, end_at: 1.1, offset: 2, duration: 0.4, text: '世界' },
    ])
  })

  it('emits a single full-span row when no metadata exists', () => {
    const entry = makeEntry('你好世界', [], [])
    const rows = deriveSentenceRowsForExport(entry, 2.5, [])
    expect(rows).toEqual([{ at: 0, end_at: 2.5, offset: 0, duration: 2.5, text: '你好世界' }])
  })
})

describe('attachPlaybackBounds', () => {
  it('keeps contiguous loud words on their own bounds (no onset chop, no tail bleed)', () => {
    const buffer = makeBuffer([{ until: 1.0, level: 0.1 }])
    const [a, b] = attachPlaybackBounds([row(1, 0, 0.2, 0.6, 'a'), row(2, 1, 0.6, 1.0, 'b')], buffer, 'word')
    expect(a.play_at).toBe(0.2)
    // Old relative-quiet logic extended to ~0.65 into b; the cut must stop at
    // b's immediate energy onset.
    expect(a.play_end).toBeGreaterThanOrEqual(0.6)
    expect(a.play_end).toBeLessThanOrEqual(0.6 + 0.008)
    expect(b.play_at).toBe(0.6)
    expect(b.play_end).toBe(1.0)
  })

  it('extends the tail only through silent gaps, capped at the word tail', () => {
    const buffer = makeBuffer([
      { until: 0.6, level: 0.1 },
      { until: 0.9, level: 0 },
      { until: 1.5, level: 0.1 },
    ])
    const [a, b] = attachPlaybackBounds([row(1, 0, 0.2, 0.6, 'a'), row(2, 1, 0.9, 1.4, 'b')], buffer, 'word')
    expect(a.play_end).toBeCloseTo(0.6 + 0.06, 6)
    // Reported gap (0.3s) is well above the refinement threshold: start stays.
    expect(b.play_at).toBe(0.9)
    expect(b.play_end).toBeCloseTo(1.46, 9)
  })

  it('never bleeds into the next word when the gap sits inside the next word span', () => {
    // Audio: a ends 0.42, silent 0.42-0.58, b audio starts 0.58 — but b's
    // reported span starts at 0.5.
    const buffer = makeBuffer([
      { until: 0.42, level: 0.1 },
      { until: 0.58, level: 0 },
      { until: 1.2, level: 0.1 },
    ])
    const [a, b] = attachPlaybackBounds([row(1, 0, 0.1, 0.5, 'a'), row(2, 1, 0.5, 0.9, 'b')], buffer, 'word')
    expect(a.play_end).toBeLessThan(0.58)
    expect(a.play_end).toBeCloseTo(0.5 + 0.06, 6)
    // b must keep its boundary start; the old logic shifted it ~20ms late.
    expect(b.play_at).toBe(0.5)
  })

  it('skips leading silence for contiguous rows instead of clipping the onset', () => {
    const buffer = makeBuffer([
      { until: 0.5, level: 0.1 },
      { until: 0.56, level: 0 },
      { until: 1.2, level: 0.1 },
    ])
    const [a, b] = attachPlaybackBounds([row(1, 0, 0.1, 0.5, 'a'), row(2, 1, 0.5, 0.9, 'b')], buffer, 'word')
    // Silence spans 0.5-0.56; b's refined start lands in it, never past 0.56.
    expect(b.play_at).toBeGreaterThanOrEqual(0.5)
    expect(b.play_at).toBeLessThanOrEqual(0.56)
    // a's tail stops at the same silence, before b's audio.
    expect(a.play_end).toBeLessThanOrEqual(0.56)
  })

  it('uses the smaller sentence tail cap', () => {
    const buffer = makeBuffer([
      { until: 0.6, level: 0.1 },
      { until: 1.0, level: 0 },
      { until: 2.0, level: 0.1 },
    ])
    const [a] = attachPlaybackBounds([row(1, 0, 0.2, 0.6, 'a'), row(2, 1, 1.0, 1.8, 'b')], buffer, 'sentence')
    expect(a.play_end).toBeCloseTo(0.6 + 0.028, 6)
  })

  it('falls back to metadata times when no buffer is available', () => {
    const [a, b] = attachPlaybackBounds([row(1, 0, 0.2, 0.6, 'a'), row(2, 1, 0.9, 1.4, 'b')], null, 'word')
    expect(a.play_at).toBe(0.2)
    expect(a.play_end).toBe(0.9)
    expect(b.play_at).toBe(0.9)
    expect(b.play_end).toBe(1.4)
  })
})

describe('buildSynthesisCacheZip', () => {
  function metadataFor(files: Record<string, Uint8Array>): { json: string; meta: Record<string, unknown> } {
    const json = Object.keys(files).find(name => name.endsWith('.json'))
    if (!json) throw new Error('no metadata file in zip')
    return { json, meta: JSON.parse(strFromU8(files[json])) as Record<string, unknown> }
  }

  it('packs an audio file, a metadata file, and one index.html per entry', async () => {
    const blob = await buildSynthesisCacheZip([makeEntry('alpha', [], []), makeEntry('beta', [], [])])
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const names = Object.keys(files)
    expect(names.filter(name => name.endsWith('.mp3'))).toHaveLength(2)
    expect(names.filter(name => name.endsWith('.json'))).toHaveLength(2)
    expect(names).toContain('index.html')

    const { json, meta } = metadataFor(files)
    expect(meta.voice_id).toBe('zh-HK-TestNeural')
    expect(meta.audio_filename).toBe(json.replace(/\.json$/, '.mp3'))
    expect(meta.sentence_boundaries).toBeInstanceOf(Array)
    expect(meta.word_boundaries).toBeInstanceOf(Array)
  })

  it('suffixes a duplicate segment name so both pairs stay addressable', async () => {
    const blob = await buildSynthesisCacheZip([makeEntry('same', [], []), makeEntry('same', [], [])])
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const mp3 = Object.keys(files)
      .filter(name => name.endsWith('.mp3'))
      .sort()
    expect(mp3).toHaveLength(2)
    expect(mp3[0]).not.toBe(mp3[1])
    expect(mp3.some(name => name.endsWith('-2.mp3'))).toBe(true)
  })

  it('escapes "<" in the embedded metadata so user text cannot break the JSON script', async () => {
    const blob = await buildSynthesisCacheZip([makeEntry('a <!-- b </script> c', [], [])])
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const html = strFromU8(files['index.html'])
    expect(html).not.toContain('<!-- b')
    expect(html).toContain('\\u003c!--')
    expect(html).toContain('audio_base64')
  })
})

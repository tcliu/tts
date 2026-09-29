import { describe, expect, it } from 'vitest'
import type { SegmentMeta } from '../playback/types'
import { activeBoundaryIndexFor, activeWordBoundaryFor } from './active-index'

const rangeMeta: SegmentMeta = {
  index: 0,
  lang: 'en',
  text: '0123456789',
  ranges: [
    { start: 0, end: 5, lang: 'en' },
    { start: 5, end: 10, lang: 'en' },
  ],
  boundaries: [],
  baseOffset: 0,
  duration: 10,
}

const boundaryMeta: SegmentMeta = {
  index: 0,
  lang: 'en',
  text: 'hello world',
  ranges: [{ start: 0, end: 11, lang: 'en' }],
  boundaries: [
    { offset: 0, at: 0 },
    { offset: 6, at: 1 },
  ],
  baseOffset: 0,
}

const wordMeta: SegmentMeta = {
  ...boundaryMeta,
  baseOffset: 10,
  wordBoundaries: [
    { offset: 0, at: 0, text: 'hello' },
    { offset: 6, at: 1, text: 'world' },
  ],
}

describe('activeBoundaryIndexFor', () => {
  it('returns -1 without meta', () => {
    expect(activeBoundaryIndexFor(undefined, 0, 0)).toBe(-1)
  })

  it('pins to the range containing the info offset', () => {
    expect(activeBoundaryIndexFor(rangeMeta, 2, 0)).toBe(0)
    expect(activeBoundaryIndexFor(rangeMeta, 7, 0)).toBe(1)
  })

  it('falls back to elapsed time when the pinned offset misses', () => {
    expect(activeBoundaryIndexFor(rangeMeta, 50, 6)).toBe(1)
    expect(activeBoundaryIndexFor(rangeMeta, 50, 3)).toBe(0)
    expect(activeBoundaryIndexFor(rangeMeta, 50, -0.5)).toBe(-1)
  })

  it('advances through ranges by elapsed time without a pinned offset', () => {
    expect(activeBoundaryIndexFor(rangeMeta, -1, 6)).toBe(1)
    expect(activeBoundaryIndexFor(rangeMeta, -1, 0)).toBe(0)
    expect(activeBoundaryIndexFor(rangeMeta, -1, -0.5)).toBe(-1)
  })

  it('interpolates fractional synthetic range starts', () => {
    const meta: SegmentMeta = {
      index: 0,
      lang: 'zh',
      text: 'ab cd',
      ranges: [
        { start: 0, end: 2, lang: 'zh' },
        { start: 3, end: 5, lang: 'zh' },
      ],
      boundaries: [],
      baseOffset: 0,
      duration: 4,
    }
    // Range 1 starts at (3/5)*4 = 2.4s, so 2.5s selects it.
    expect(activeBoundaryIndexFor(meta, -1, 1)).toBe(0)
    expect(activeBoundaryIndexFor(meta, -1, 2.5)).toBe(1)
  })

  it('uses spoken start/end for the segment duration', () => {
    const spoken: SegmentMeta = { ...rangeMeta, spokenStart: 2, spokenEnd: 12 }
    expect(activeBoundaryIndexFor(spoken, -1, 6)).toBe(1)
  })

  it('pins to the boundary containing the info offset', () => {
    expect(activeBoundaryIndexFor(boundaryMeta, 0, 0)).toBe(0)
    expect(activeBoundaryIndexFor(boundaryMeta, 7, 0)).toBe(1)
  })

  it('falls back to elapsed time over boundaries', () => {
    expect(activeBoundaryIndexFor(boundaryMeta, 50, 2)).toBe(1)
    expect(activeBoundaryIndexFor(boundaryMeta, 50, 0.5)).toBe(0)
    expect(activeBoundaryIndexFor(boundaryMeta, -1, -1)).toBe(-1)
  })

  it('offsets boundary times by spokenStart', () => {
    const spoken: SegmentMeta = { ...boundaryMeta, spokenStart: 0.5 }
    expect(activeBoundaryIndexFor(spoken, -1, 0.5)).toBe(1)
    expect(activeBoundaryIndexFor(spoken, -1, -1)).toBe(-1)
  })

  it('works over merged bracket boundaries', () => {
    const bracket: SegmentMeta = {
      ...boundaryMeta,
      boundaries: [
        { offset: 0, at: 0, text: '（' },
        { offset: 1, at: 0.5, text: 'hi' },
      ],
    }
    expect(activeBoundaryIndexFor(bracket, 0, 0)).toBe(0)
    expect(activeBoundaryIndexFor(bracket, -1, 0)).toBe(0)
  })
})

describe('activeWordBoundaryFor', () => {
  it('returns null without word boundaries', () => {
    expect(activeWordBoundaryFor(undefined, 0, null, 0)).toBeNull()
    expect(activeWordBoundaryFor(boundaryMeta, 0, null, 0)).toBeNull()
    expect(activeWordBoundaryFor({ ...wordMeta, wordBoundaries: [] }, 0, null, 0)).toBeNull()
  })

  it('pins to the exact word offset when kind is word', () => {
    expect(activeWordBoundaryFor(wordMeta, 10, 'word', 0)).toEqual({ offset: 0, at: 0, text: 'hello' })
    expect(activeWordBoundaryFor(wordMeta, 16, 'word', 0)).toEqual({ offset: 6, at: 1, text: 'world' })
    expect(activeWordBoundaryFor(wordMeta, 11, 'word', 0)).toBeNull()
  })

  it('advances through words by elapsed time', () => {
    expect(activeWordBoundaryFor(wordMeta, -1, null, 5)).toEqual({ offset: 6, at: 1, text: 'world' })
    expect(activeWordBoundaryFor(wordMeta, -1, null, 0.5)).toEqual({ offset: 0, at: 0, text: 'hello' })
    expect(activeWordBoundaryFor(wordMeta, -1, null, -1)).toBeNull()
  })

  it('uses elapsed time for word kind with a negative offset', () => {
    expect(activeWordBoundaryFor(wordMeta, -1, 'word', 5)).toEqual({ offset: 6, at: 1, text: 'world' })
  })

  it('offsets word times by spokenStart', () => {
    const spoken: SegmentMeta = { ...wordMeta, spokenStart: 0.5 }
    expect(activeWordBoundaryFor(spoken, -1, null, 0.5)).toEqual({ offset: 6, at: 1, text: 'world' })
  })
})

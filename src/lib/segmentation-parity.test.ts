import { describe, expect, it } from 'vitest'
import {
  splitHighlightRanges as referenceSplitHighlightRanges,
  splitTtsSegments as referenceSplitTtsSegments,
} from '../../tts.mjs'
import { splitTtsSegments } from './tts/segment/chunking'
import { splitHighlightRanges } from './tts/segment/highlight'

// The standalone reference script (`tts.mjs`) and the mirrored app modules
// implement the same segmentation and highlight algorithms. AGENTS.md treats
// `tts.mjs` as the behavioral reference, so this test runs both over a shared
// corpus and fails on any drift. Pick text where both implementations agree by
// design (CJK, Latin, punctuation, bracket edges, long-paragraph chunking);
// the app's richer language classification (franc fallback, Arabic/Cyrillic
// sub-classification) is deliberately out of the parity scope.
const CORPUS: string[] = [
  'Hello world. This is a test.',
  '你好世界。这是一个测试。',
  '你好 hello 世界 world',
  '第一段。\n\n第二段。',
  '「引用」测试。',
  '混合 mixed 文本。第二句 here!',
  '短。',
  'One sentence, then another; and a third: done.',
  `${'这是一句很长的话。'.repeat(60)}`,
  'ＡＢＣ　全角。',
]

interface ComparableSegment {
  text: string
  lang: string
  indexStart: number
  indexEnd: number
}

interface ComparableRange {
  start: number
  end: number
  lang: string
}

function normalizeSegments(segments: ComparableSegment[]): ComparableSegment[] {
  return segments.map(({ text, lang, indexStart, indexEnd }) => ({ text, lang, indexStart, indexEnd }))
}

function normalizeRanges(ranges: ComparableRange[]): ComparableRange[] {
  return ranges.map(({ start, end, lang }) => ({ start, end, lang }))
}

describe('segmentation parity with the tts.mjs reference', () => {
  for (const text of CORPUS) {
    it(`splits segments identically for ${JSON.stringify(text.slice(0, 24))}`, () => {
      const expected = normalizeSegments(referenceSplitTtsSegments(text) as ComparableSegment[])
      const actual = normalizeSegments(splitTtsSegments(text) as ComparableSegment[])
      expect(actual).toEqual(expected)
    })

    it(`splits highlight ranges identically for ${JSON.stringify(text.slice(0, 24))}`, () => {
      const expected = normalizeRanges(referenceSplitHighlightRanges(text) as ComparableRange[])
      const actual = normalizeRanges(splitHighlightRanges(text) as ComparableRange[])
      expect(actual).toEqual(expected)
    })
  }
})

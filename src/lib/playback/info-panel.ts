import type { SegmentMeta } from './types'

// Resolve the resume time (spoken seconds within the segment, measured from
// `spokenStart`) for a character offset clicked in the info panel. Pure: the
// caller supplies the segment's metadata and the already-measured segment
// duration.

export interface StartAtDeps {
  getMeta: (index: number) => SegmentMeta | undefined
  getSegmentDuration: (index: number) => number
}

export function startAtForCharOffset(deps: StartAtDeps, index: number, charOffset: number): number {
  const meta = deps.getMeta(index)
  if (!meta) return 0
  // Boundary timestamps are media-absolute (they include `spokenStart`); the
  // resume time handed to the audio player is measured from `spokenStart`.
  const spokenStart = meta.spokenStart ?? 0
  const wordBoundary = meta.wordBoundaries?.find(b => meta.baseOffset + b.offset === charOffset)
  if (wordBoundary) return Math.max(0, wordBoundary.at - spokenStart)
  const boundary = meta.boundaries.find(b => meta.baseOffset + b.offset === charOffset)
  if (boundary) return Math.max(0, boundary.at - spokenStart)
  // Fallback: synthetic sentence rows (CJK space/comma split) have no matching
  // SentenceBoundary — locate the highlight range instead and interpolate
  // timing by character offset.
  const range = meta.ranges.find(r => meta.baseOffset + r.start === charOffset)
  if (!range) return 0
  const segDuration = deps.getSegmentDuration(index)
  if (segDuration <= 0) return 0
  return (range.start / Math.max(1, meta.text.length)) * segDuration
}

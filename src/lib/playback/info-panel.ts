import type { SegmentMeta } from './types'

// Resolve the resume time (media seconds within the segment) for a character
// offset clicked in the info panel. Pure: the caller supplies the segment's
// metadata and the already-measured segment duration.

export interface StartAtDeps {
  getMeta: (index: number) => SegmentMeta | undefined
  getSegmentDuration: (index: number) => number
}

export function startAtForCharOffset(deps: StartAtDeps, index: number, charOffset: number): number {
  const meta = deps.getMeta(index)
  if (!meta) return 0
  const wordBoundary = meta.wordBoundaries?.find(b => meta.baseOffset + b.offset === charOffset)
  if (wordBoundary) return wordBoundary.at
  const boundary = meta.boundaries.find(b => meta.baseOffset + b.offset === charOffset)
  if (boundary) return boundary.at
  // Fallback: synthetic sentence rows (CJK space/comma split) have no matching
  // SentenceBoundary — locate the highlight range instead and interpolate
  // timing by character offset.
  const range = meta.ranges.find(r => meta.baseOffset + r.start === charOffset)
  if (!range) return 0
  const segDuration = deps.getSegmentDuration(index)
  if (segDuration <= 0) return 0
  return (range.start / Math.max(1, meta.text.length)) * segDuration
}

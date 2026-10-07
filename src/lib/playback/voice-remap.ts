import { activeBoundaryAt, highlightBoundaries } from './boundaries'
import type { TtsBoundary } from '../tts-reference'
import type { SegmentMeta } from './types'
import type { TtsSegment } from '../tts-reference'

// Boundary timestamps (`boundary.at`) are media-absolute — they include the
// segment's leading silence up to `spokenStart` — while the playback model
// measures resume/start times from `spokenStart`. Convert here so callers can
// hand the result straight to `setResumePosition`/`runPlayback`, which add
// `spokenStart` back once when seeking the audio element.
export function locateCaretBoundaryAtOrBefore(
  boundaries: TtsBoundary[],
  absoluteBase: number,
  caretOffset: number,
  spokenStart = 0,
): number {
  let candidate: number | null = null
  for (const b of boundaries) {
    const abs = absoluteBase + b.offset
    if (abs <= caretOffset) candidate = b.at
    else break
  }
  return candidate == null ? 0 : Math.max(0, candidate - spokenStart)
}

export function charOffsetAtPosition(
  meta: SegmentMeta | undefined,
  segment: TtsSegment | undefined,
  at: number,
  segmentDuration: number,
): number {
  if (!meta || !segment) return 0
  const boundaries = highlightBoundaries(meta)
  // `at` is spoken-relative; boundary timestamps are media-absolute.
  const mediaAt = at + (meta.spokenStart ?? 0)
  const active =
    boundaries.length > 0 && mediaAt < (boundaries[0]?.at ?? 0)
      ? boundaries[0]
      : activeBoundaryAt(boundaries, mediaAt)
  if (active?.text) {
    return active.offset
  }
  if (segmentDuration > 0) {
    return Math.min(segment.text.length, Math.round((at / segmentDuration) * segment.text.length))
  }
  return 0
}

export function resumeTimeForCharOffset(
  meta: SegmentMeta | undefined,
  segment: TtsSegment | undefined,
  charOffset: number,
  sessionOffset: number,
  segmentDuration: number,
): number {
  if (!meta || !segment) return 0
  const boundaries = highlightBoundaries(meta)
  if (boundaries.length > 0) {
    const absoluteBase = sessionOffset + segment.indexStart
    return locateCaretBoundaryAtOrBefore(boundaries, absoluteBase, absoluteBase + charOffset, meta.spokenStart ?? 0)
  }
  if (segmentDuration > 0) {
    return (charOffset / Math.max(1, segment.text.length)) * segmentDuration
  }
  return 0
}

import { getHighlightRangeForPosition } from './highlight'
import { segmentDurationAt as segmentDurationAtPure } from './progress'
import { RESUME_EPSILON } from './timing'
import type { PlaybackSession } from './session'
import type { SegmentMeta } from './types'

type PositioningEditor = {
  getSelectionRange: () => { from: number; to: number } | null
  setPlaybackHighlight?: (from: number, to: number) => void
  setPlaybackHighlightSelected?: (from: number, to: number) => void
}

export interface PositioningDeps {
  session: { get: () => PlaybackSession }
  meta: { map: () => Record<number, SegmentMeta> }
  audio: { get: () => HTMLAudioElement | null }
  editor: { get: () => PositioningEditor | null }
  progress: {
    getCurrentSegmentIndex: () => number
    setCurrentSegmentIndex: (value: number) => void
    getPlaybackElapsed: () => number
    setPlaybackElapsed: (value: number) => void
    setPlaybackDuration: (value: number) => void
    setTotalSegments: (value: number) => void
    setMeasuredTotal: (value: number) => void
    setPlayedDuration: (value: number) => void
  }
}

// Maps the spoken/editor position onto the session timeline: highlight ranges,
// resume position, and the finished-at-stop test.
export function createPositioning(deps: PositioningDeps) {
  function segmentDurationAt(index: number): number {
    return segmentDurationAtPure(deps.meta.map(), index)
  }

  function applyPlaybackHighlight(from: number, to: number) {
    const session = deps.session.get()
    const editor = deps.editor.get()
    if (!editor) return
    const useSelected =
      session.selectionScoped &&
      session.selectedRange &&
      from >= session.selectedRange.from &&
      to <= session.selectedRange.to &&
      !!editor.setPlaybackHighlightSelected
    if (useSelected) {
      editor.setPlaybackHighlightSelected?.(from, to)
    } else {
      editor.setPlaybackHighlight?.(from, to)
    }
  }

  function updateHighlightForPosition(index: number, at: number): { from: number; to: number } | null {
    const session = deps.session.get()
    const meta = deps.meta.map()[index]
    const segment = session.segments[index]
    if (!segment) return null
    const absoluteBase = session.offset + segment.indexStart
    const range = getHighlightRangeForPosition(meta, segment, at, absoluteBase)
    if (!range) return null
    applyPlaybackHighlight(range.from, range.to)
    return range
  }

  // A stop landing at (or in the trailing silence after) the spoken end means
  // the segment finished; treat it as a completed playback, not a pause.
  function finishedSegmentIndexAtStop(): number {
    const audio = deps.audio.get()
    if (!audio) {
      return -1
    }
    const index = Math.max(0, deps.progress.getCurrentSegmentIndex() - 1)
    const meta = deps.meta.map()[index]
    if (!meta) {
      return -1
    }
    const segmentDuration = segmentDurationAt(index)
    if (segmentDuration <= 0) {
      return -1
    }
    const audioAt = Math.max(0, audio.currentTime - (meta.spokenStart ?? 0))
    return audioAt >= segmentDuration - RESUME_EPSILON ? index : -1
  }

  function rememberResumePosition() {
    const session = deps.session.get()
    session.resumeIndex = Math.max(0, deps.progress.getCurrentSegmentIndex() - 1)
    const audio = deps.audio.get()
    const audioAt = audio
      ? Math.max(0, audio.currentTime - (deps.meta.map()[session.resumeIndex]?.spokenStart ?? 0))
      : deps.progress.getPlaybackElapsed()
    const nudgedAt = audioAt > RESUME_EPSILON ? audioAt + RESUME_EPSILON : audioAt
    const segmentDuration = segmentDurationAt(session.resumeIndex)
    session.resumeTime = segmentDuration > 0 ? Math.min(Math.max(0, nudgedAt), segmentDuration) : Math.max(0, nudgedAt)
    session.resumeSelection = deps.editor.get()?.getSelectionRange() ?? null
  }

  function setResumePosition(index: number, at: number, applySelection = true) {
    const session = deps.session.get()
    if (session.segments.length === 0) return
    const clampedIndex = Math.max(0, Math.min(index, session.segments.length - 1))
    let accumulated = 0
    for (let i = 0; i < clampedIndex; i += 1) {
      accumulated += segmentDurationAt(i)
    }
    const segmentDuration = segmentDurationAt(clampedIndex)
    const clampedAt = segmentDuration > 0 ? Math.min(Math.max(0, at), segmentDuration) : Math.max(0, at)
    session.resumeIndex = clampedIndex
    session.resumeTime = clampedAt
    deps.progress.setCurrentSegmentIndex(clampedIndex + 1)
    deps.progress.setTotalSegments(session.segments.length)
    deps.progress.setMeasuredTotal(accumulated)
    deps.progress.setPlayedDuration(accumulated)
    deps.progress.setPlaybackElapsed(clampedAt)
    deps.progress.setPlaybackDuration(segmentDuration)
    if (!applySelection) return
    session.resumeSelection = updateHighlightForPosition(clampedIndex, clampedAt) ?? session.resumeSelection
  }

  return {
    segmentDurationAt,
    applyPlaybackHighlight,
    updateHighlightForPosition,
    finishedSegmentIndexAtStop,
    rememberResumePosition,
    setResumePosition,
  }
}

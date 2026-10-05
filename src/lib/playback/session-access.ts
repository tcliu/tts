import type { TtsSegment } from '../tts-reference'
import { hasNonEmptySelection } from './selection-scope'

// Pure session/editor matching helpers used by the playback composable. They
// take plain values so the composable keeps only the rune-bound orchestration.

export function sessionMatchesEditor(input: {
  segments: TtsSegment[]
  sourceContent: string
  selectedRange: { from: number; to: number } | null
  resumeSelection: { from: number; to: number } | null
  selectionScoped: boolean
  editorSelection: { from: number; to: number } | null
  content: string
}): boolean {
  if (input.segments.length === 0 || input.sourceContent !== input.content) {
    return false
  }
  const selectedRange = input.editorSelection
  const matchesOriginal =
    (selectedRange?.from ?? null) === (input.selectedRange?.from ?? null) &&
    (selectedRange?.to ?? null) === (input.selectedRange?.to ?? null)
  const matchesResume =
    (selectedRange?.from ?? null) === (input.resumeSelection?.from ?? null) &&
    (selectedRange?.to ?? null) === (input.resumeSelection?.to ?? null)
  if (matchesResume) {
    return true
  }
  if (input.selectionScoped !== hasNonEmptySelection(selectedRange)) {
    return false
  }
  return matchesOriginal
}

export function ensureSegments(input: {
  sessionSegments: TtsSegment[]
  sourceContent: string
  content: string
  fullSegmentsFor: (content: string) => TtsSegment[]
}): TtsSegment[] {
  const contentChanged = input.sourceContent !== input.content
  if (input.sessionSegments.length > 0 && !contentChanged) return input.sessionSegments
  return input.fullSegmentsFor(input.content)
}

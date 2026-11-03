import type { I18nStore } from '#lib/i18n.svelte.js'

export interface SynthesisProgressState {
  isPlaying: boolean
  voiceSwitching: boolean
  synthesizedCount: number
  totalSegments: number
  epochStart: number | null
  epochDone: number
}

// True while segment audio is still being synthesized for the current run:
// playing or mid-switch with fewer recorded segments than the session holds.
// `synthesizedCount` advances as each synthesis task records its metadata, so
// the ratio doubles as the progress readout.
export function isSynthesisPending(state: SynthesisProgressState): boolean {
  if (state.totalSegments <= 0) return false
  if (state.synthesizedCount >= state.totalSegments) return false
  return state.isPlaying || state.voiceSwitching
}

// True while a switch-resumed run is still re-synthesizing its tail: the
// global count already holds the previous voice's entries, so only the
// epoch ratio sees the remaining work.
export function isEpochPending(state: SynthesisProgressState): boolean {
  if (state.epochStart == null || state.epochStart < 0) return false
  const remaining = state.totalSegments - state.epochStart
  if (remaining <= 0) return false
  return state.isPlaying && state.epochDone < remaining
}

// The status row must appear during the initial synthesis wait, when no
// segment has been recorded yet and the chips row would otherwise stay hidden.
export function showSynthesisRow(hasStatusRow: boolean, state: SynthesisProgressState): boolean {
  return hasStatusRow || isSynthesisPending(state) || isEpochPending(state)
}

// Switching takes precedence: a mid-playback voice reset resynthesizes a
// single already-counted segment, so the count ratio alone would read complete.
export function synthesisProgressText(
  i18n: Pick<I18nStore, 't'>,
  state: SynthesisProgressState,
): string | null {
  if (state.voiceSwitching) return i18n.t('playback.switching')
  if (isEpochPending(state) && state.epochStart != null) {
    const remaining = state.totalSegments - state.epochStart
    return i18n.t('playback.synthesizing', { done: Math.min(state.epochDone, remaining), total: remaining })
  }
  if (!isSynthesisPending(state)) return null
  return i18n.t('playback.synthesizing', { done: state.synthesizedCount, total: state.totalSegments })
}

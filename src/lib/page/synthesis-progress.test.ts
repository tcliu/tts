import { describe, expect, it } from 'vitest'
import { createAppI18n } from '#lib/i18n.svelte.js'
import {
  isEpochPending,
  isSynthesisPending,
  showSynthesisRow,
  synthesisProgressText,
  type SynthesisProgressState,
} from './synthesis-progress'

const i18n = createAppI18n()

function state(overrides: Partial<SynthesisProgressState> = {}): SynthesisProgressState {
  return {
    isPlaying: false,
    voiceSwitching: false,
    synthesizedCount: 0,
    totalSegments: 0,
    epochStart: null,
    epochDone: 0,
    ...overrides,
  }
}

describe('isSynthesisPending', () => {
  it('is pending while playing with segments left to synthesize', () => {
    expect(isSynthesisPending(state({ isPlaying: true, synthesizedCount: 0, totalSegments: 4 }))).toBe(true)
    expect(isSynthesisPending(state({ isPlaying: true, synthesizedCount: 3, totalSegments: 4 }))).toBe(true)
  })

  it('clears once every segment is recorded', () => {
    expect(isSynthesisPending(state({ isPlaying: true, synthesizedCount: 4, totalSegments: 4 }))).toBe(false)
  })

  it('is idle without a session or when stopped', () => {
    expect(isSynthesisPending(state({ isPlaying: true }))).toBe(false)
    expect(isSynthesisPending(state({ synthesizedCount: 0, totalSegments: 4 }))).toBe(false)
  })

  it('stays pending through a mid-playback voice switch', () => {
    expect(isSynthesisPending(state({ voiceSwitching: true, synthesizedCount: 4, totalSegments: 4 }))).toBe(false)
    expect(isSynthesisPending(state({ voiceSwitching: true, synthesizedCount: 1, totalSegments: 4 }))).toBe(true)
  })
})

describe('showSynthesisRow', () => {
  it('reveals the row during the initial synthesis wait', () => {
    const pending = state({ isPlaying: true, synthesizedCount: 0, totalSegments: 4 })
    expect(showSynthesisRow(false, pending)).toBe(true)
    expect(showSynthesisRow(true, pending)).toBe(true)
  })

  it('leaves a hidden row hidden once synthesis settles', () => {
    expect(showSynthesisRow(false, state())).toBe(false)
  })

  it('reveals the row for a switch-resumed tail the global count already covers', () => {
    const tail = state({ isPlaying: true, synthesizedCount: 5, totalSegments: 5, epochStart: 2, epochDone: 0 })
    expect(showSynthesisRow(false, tail)).toBe(true)
  })
})

describe('isEpochPending', () => {
  it('tracks the switch-resumed tail against its own start', () => {
    expect(isEpochPending(state({ isPlaying: true, epochStart: 2, epochDone: 1, totalSegments: 5 }))).toBe(true)
    expect(isEpochPending(state({ isPlaying: true, epochStart: 2, epochDone: 3, totalSegments: 5 }))).toBe(false)
  })

  it('ignores epochs without a run or without remaining work', () => {
    expect(isEpochPending(state({ epochStart: 2, epochDone: 0, totalSegments: 5 }))).toBe(false)
    expect(isEpochPending(state({ isPlaying: true, epochStart: 5, epochDone: 0, totalSegments: 5 }))).toBe(false)
    expect(isEpochPending(state())).toBe(false)
  })
})

describe('synthesisProgressText', () => {
  it('reads the live done/total ratio while playing', () => {
    expect(synthesisProgressText(i18n, state({ isPlaying: true, synthesizedCount: 2, totalSegments: 5 }))).toBe(
      'Synthesizing 2/5…',
    )
  })

  it('prefers the switching message during a voice switch', () => {
    expect(synthesisProgressText(i18n, state({ voiceSwitching: true, synthesizedCount: 5, totalSegments: 5 }))).toBe(
      'Switching voice…',
    )
  })

  it('reads the epoch tail ratio after a switch-resumed run starts', () => {
    expect(
      synthesisProgressText(
        i18n,
        state({ isPlaying: true, synthesizedCount: 5, totalSegments: 5, epochStart: 2, epochDone: 1 }),
      ),
    ).toBe('Synthesizing 1/3…')
  })

  it('returns null when there is nothing to report', () => {
    expect(synthesisProgressText(i18n, state({ isPlaying: true, synthesizedCount: 5, totalSegments: 5 }))).toBeNull()
    expect(synthesisProgressText(i18n, state())).toBeNull()
  })
})

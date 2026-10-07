import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TtsSegment } from '../tts/segment'
import { createSelectionSync, type SelectionSyncDeps } from './selection'

function segment(indexStart: number, indexEnd: number, text = 'hello'): TtsSegment {
  return { indexStart, indexEnd, text, lang: 'en', boundaries: [] } as unknown as TtsSegment
}

interface HarnessOptions {
  content?: string
  segments?: TtsSegment[]
  ensureSegmentsResult?: TtsSegment[]
  caret?: number | null
  isPlaying?: boolean
  isSuppressed?: boolean
  selectionScoped?: boolean
  sourceContent?: string
  meta?: Record<number, { boundaries: import('../tts-reference').TtsBoundary[]; spokenStart?: number }>
}

function harness(options: HarnessOptions = {}) {
  const content = options.content ?? 'hello world'
  let session = {
    segments: options.segments ?? [],
    sourceContent: options.sourceContent ?? content,
    selectionScoped: options.selectionScoped ?? false,
  }
  let caret = options.caret ?? null
  const calls = {
    reset: 0,
    clear: 0,
    refresh: 0,
    prime: [] as unknown[][],
    setResume: [] as unknown[][],
    warm: [] as unknown[][],
    getContent: 0,
  }
  const editor = {
    getCaretPosition: () => caret,
    getSelectionRange: () => null,
    clearPlaybackHighlight: vi.fn(),
  }
  const deps: SelectionSyncDeps = {
    session: {
      getSession: () => session,
      getSegmentMetaMap: () => (options.meta ?? {}) as unknown as Record<number, import('./types').SegmentMeta>,
      ensureSegments: vi.fn(() => options.ensureSegmentsResult ?? session.segments),
      fullSegmentsFor: vi.fn(() => session.segments),
      primeSession: vi.fn((...args: unknown[]) => calls.prime.push(args)),
      refreshSessionFromCache: vi.fn(() => {
        calls.refresh += 1
      }),
      clearSegments: vi.fn(() => {
        calls.clear += 1
      }),
      resetSession: vi.fn(() => {
        calls.reset += 1
      }),
      setResumePosition: vi.fn((...args: unknown[]) => calls.setResume.push(args)),
      warmSelectionScope: vi.fn((...args: unknown[]) => {
        calls.warm.push(args)
        return true
      }),
    },
    playback: {
      getIsPlaying: () => options.isPlaying ?? false,
      isSuppressed: () => options.isSuppressed ?? false,
      getPlaybackEnded: () => false,
      setPlaybackEnded: vi.fn(),
      stopPlayback: vi.fn(),
      runPlayback: vi.fn(async () => {}),
      locateCaretBoundaryAtOrBefore: vi.fn(() => 0),
    },
    editor: {
      getEditor: () => editor,
      getContent: () => {
        calls.getContent += 1
        return content
      },
    },
  }
  const sync = createSelectionSync(deps)
  return {
    sync,
    deps,
    calls,
    setCaret: (value: number | null) => {
      caret = value
    },
    setSession: (next: Partial<typeof session>) => {
      session = { ...session, ...next }
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('selection.syncSelectionStart guard rails', () => {
  it('is a no-op while suppressed playback excludes selection sync', () => {
    const h = harness({ isSuppressed: true })
    h.sync.syncSelectionStart({ from: 0, to: 3 })
    expect(h.deps.session.ensureSegments).not.toHaveBeenCalled()
    expect(h.calls.reset).toBe(0)
  })

  it('does not seek when playing but the range has no segments', () => {
    vi.useFakeTimers()
    const h = harness({ isPlaying: true, segments: [], content: 'hello' })
    h.sync.syncSelectionStart({ from: 0, to: 3 })
    vi.advanceTimersByTime(200)
    expect(h.deps.playback.runPlayback).not.toHaveBeenCalled()
    expect(h.calls.setResume).toEqual([])
  })

  it('does not seek when playing a scoped session', () => {
    vi.useFakeTimers()
    const h = harness({ isPlaying: true, selectionScoped: true, segments: [segment(0, 10)] })
    h.sync.syncSelectionStart({ from: 0, to: 3 })
    vi.advanceTimersByTime(200)
    expect(h.deps.playback.runPlayback).not.toHaveBeenCalled()
  })

  it('resets the session when the content is empty', () => {
    const h = harness({ content: '' })
    h.sync.syncSelectionStart(null)
    expect(h.calls.reset).toBe(1)
  })
})

describe('selection.syncSelectionStart non-empty range', () => {
  it('resets when no segments are produced for the content', () => {
    const h = harness({ content: 'hello', segments: [], ensureSegmentsResult: [] })
    h.sync.syncSelectionStart({ from: 0, to: 5 })
    expect(h.calls.reset).toBe(1)
    expect(h.calls.prime).toEqual([])
  })

  it('primes and warms a non-empty selection scope', () => {
    const h = harness({ content: 'hello', segments: [segment(0, 4)], sourceContent: '' })
    h.sync.syncSelectionStart({ from: 0, to: 5 })
    expect(h.calls.clear).toBe(1)
    expect(h.calls.prime).toHaveLength(1)
    expect(h.calls.warm).toHaveLength(1)
  })
})

describe('selection.syncSelectionStart caret handling', () => {
  it('re-primes the session when the caret segment has no metadata', () => {
    const h = harness({ content: 'hello', segments: [segment(0, 4)], caret: 2 })
    h.sync.syncSelectionStart(null)
    expect(h.calls.prime).toHaveLength(1)
    expect(h.calls.refresh).toBe(1)
    expect(h.calls.setResume).toEqual([])
  })

  it('positions resume at the caret boundary when metadata exists', () => {
    const h = harness({
      content: 'hello',
      segments: [segment(0, 4)],
      caret: 2,
      meta: { 0: { boundaries: [{ offset: 0, at: 1 }] } },
    })
    h.sync.syncSelectionStart(null)
    expect(h.calls.setResume).toEqual([[0, 0, false]])
  })

  it('threads the segment spokenStart into the caret-boundary lookup', () => {
    const h = harness({
      content: 'hello',
      segments: [segment(0, 4)],
      caret: 2,
      meta: { 0: { boundaries: [{ offset: 0, at: 1 }], spokenStart: 0.4 } },
    })
    h.sync.syncSelectionStart(null)
    expect(h.deps.playback.locateCaretBoundaryAtOrBefore).toHaveBeenCalledWith(
      [{ offset: 0, at: 1 }],
      0,
      2,
      0.4,
    )
  })

  it('primes the full scope for a collapsed caret in a scoped session', () => {
    const h = harness({ content: 'hello', segments: [segment(0, 4)], caret: 2, selectionScoped: true })
    h.sync.syncSelectionStart({ from: 2, to: 2 })
    expect(h.calls.prime).toHaveLength(1)
    expect(h.calls.refresh).toBe(1)
    expect(h.calls.setResume).toEqual([])
  })

  it('falls back to caret sync when the range is inverted', () => {
    const h = harness({ content: 'hello', segments: [segment(0, 4)], caret: null })
    // `to < from` reads as no selection and from !== to, so it recurses via
    // syncSelectionStart(null): the caret path runs a second time.
    h.sync.syncSelectionStart({ from: 5, to: 3 })
    expect(h.calls.getContent).toBe(2)
    expect(h.calls.prime).toEqual([])
  })
})

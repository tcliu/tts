import { splitTtsSegments, toWrittenLang, type TtsSegment, type TtsVoice } from '../tts-reference'
import { CANONICAL_SYNTHESIS_RATE } from '../tts-cache-key'
import { hasNonEmptySelection } from './selection-scope'
import { buildSegmentMeta } from './segment-meta'
import { isSynthesisCacheHydrated, onSynthesisCacheHydrated, peekCachedSynthesis } from '../tts-client'
import type { PlaybackSession } from './session'
import type { SegmentMeta } from './types'

type PrimingEditor = { getSelectionRange: () => { from: number; to: number } | null }

export interface SessionPrimingDeps {
  session: {
    get: () => PlaybackSession
    getSplitToken: () => object | null
    setSplitToken: (token: object | null) => void
    setTotalSegments: (count: number) => void
    setMetadataAvailable: (value: boolean) => void
    reset: () => void
  }
  voice: {
    resolveEffectiveVoice: (segmentLang: string) => TtsVoice | undefined
    pinVoiceForWrittenLang: (languageCode: string, edge: string) => void
  }
  meta: {
    record: (index: number, meta: SegmentMeta) => void
    hasAny: () => boolean
  }
  getContent: () => string
  getEditor: () => PrimingEditor | null
}

// Session priming: start or restore a playback session from the current editor
// content and surface only already-cached segments (no synthesis on warm-up).
export function createSessionPriming(deps: SessionPrimingDeps) {
  function primeSession(
    segments: TtsSegment[],
    offset: number,
    selectedRange: { from: number; to: number } | null = null,
  ) {
    const session = deps.session.get()
    // A new split invalidates index-keyed overrides from the prior session;
    // keep them only when the reference array is the same object. Reference
    // equality is compared outside $state (Svelte proxies would break `===`).
    const isSameRef = segments === deps.session.getSplitToken()
    if (!isSameRef) {
      session.langOverrides = new Map()
      session.voiceSelections = new Map()
      session.speed = null
    }
    session.segments = segments
    deps.session.setSplitToken(segments)
    session.offset = offset
    session.selectedRange = selectedRange
    session.selectionScoped = hasNonEmptySelection(selectedRange)
    session.sourceContent = deps.getContent()
    session.resumeSelection = selectedRange
    session.resumeIndex = 0
    session.resumeTime = 0
    deps.session.setTotalSegments(segments.length)
    if (!isSameRef) session.gen += 1
  }

  function refreshSessionFromCache() {
    // Surface only already-cached segments so the status strip and slider can
    // appear without the Info panel; uncached synthesis stays deferred to Play.
    // Resolve through the effective voice (pinned + default) so a manual chip
    // pick is respected, and pin the voice after a hit so the chip stays sticky.
    const session = deps.session.get()
    for (let index = 0; index < session.segments.length; index += 1) {
      const segment = session.segments[index]
      const voice = deps.voice.resolveEffectiveVoice(segment.lang)
      if (!voice?.edge) {
        continue
      }
      const cached = peekCachedSynthesis(segment.text, voice.edge)
      if (!cached) {
        continue
      }
      deps.meta.record(
        index,
        buildSegmentMeta(
          index,
          segment,
          {
            boundaries: cached.boundaries,
            wordBoundaries: cached.wordBoundaries,
            spokenStart: cached.spokenStart,
            spokenEnd: cached.spokenEnd,
            rate: cached.rate ?? CANONICAL_SYNTHESIS_RATE,
          },
          segment.indexStart,
        ),
      )
      deps.voice.pinVoiceForWrittenLang(toWrittenLang(segment.lang), voice.edge)
    }
    deps.session.setMetadataAvailable(deps.meta.hasAny())
  }

  function warmFromCache() {
    if (!isSynthesisCacheHydrated()) {
      // On boot the IndexedDB-backed segment cache may still be loading; defer
      // the scan until it lands so a reload surfaces previously synthesized
      // segments instead of warming from an empty map.
      onSynthesisCacheHydrated(() => warmFromCache())
      return
    }
    deps.session.reset()
    const content = deps.getContent()
    if (!content.trim()) {
      return
    }
    const segments = splitTtsSegments(content)
    if (segments.length === 0) {
      return
    }
    const selectedRange = deps.getEditor()?.getSelectionRange() ?? null
    const scopedSelection = hasNonEmptySelection(selectedRange) ? selectedRange : null
    primeSession(segments, 0, scopedSelection)
    refreshSessionFromCache()
  }

  return { primeSession, refreshSessionFromCache, warmFromCache }
}

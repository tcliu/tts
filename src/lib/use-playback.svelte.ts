import {
  activeHighlightRange,
  REFERENCE_LANGUAGES,
  splitHighlightRanges,
  splitTtsSegments,
  toWrittenLang,
  type HighlightRange,
  type TtsBoundary,
  type TtsSegment,
  type TtsVoice,
} from './tts-reference'
import { getCachedSynthesis, peekCachedSynthesis } from './tts-client'
import { CANONICAL_SYNTHESIS_RATE, canonicalRate } from './tts-cache-key'
import type { I18nStore } from '#lib/i18n.svelte.js'
import {
  hasNonEmptySelection,
  trimmedContentRange,
  buildReusableScopedSegments as buildReusableScopedSegmentsImpl,
  type ReusableScopedSegment,
} from './playback/selection-scope'
import {
  locatePlaybackPosition as locatePlaybackPositionPure,
  mediaAtForScaled as mediaAtForScaledPure,
  scaledAtForMedia as scaledAtForMediaPure,
  scaledDurationAt as scaledDurationAtPure,
} from './playback/progress'
import {
  locateCaretBoundaryAtOrBefore as locateCaretBoundaryAtOrBeforeImpl,
  charOffsetAtPosition as charOffsetAtPositionImpl,
  resumeTimeForCharOffset as resumeTimeForCharOffsetImpl,
} from './playback/voice-remap'
import { createAudioPlayer } from './playback/audio'
import { createVoiceSwitch } from './playback/voice-switch'
import { createSessionPriming } from './playback/session-priming'
import { createPositioning } from './playback/positioning'
import { createEmptySession, type PlaybackSession } from './playback/session'
import { LocalizedPlaybackError } from './playback/types'
import { createIsolatedPlayer } from './playback/isolated'
import { createSelectionSync } from './playback/selection'
import {
  effectiveSegmentLang as voiceSessionEffectiveSegmentLang,
  resolveEffectiveVoiceForWrittenLang as voiceSessionResolveEffectiveVoiceForWrittenLang,
  resolveEffectiveVoice as voiceSessionResolveEffectiveVoice,
  pinVoiceForWrittenLang as voiceSessionPinVoiceForWrittenLang,
  pinVoicesForSegments as voiceSessionPinVoicesForSegments,
} from './playback/voice-session'
import { createPlaybackEngine } from './playback/engine'
import { createScopedPlayback } from './playback/scoped'
import { fullSegmentsFor, resolveScopedPlaybackLang } from './playback/segment-cache'
import type { PlaybackStateApi } from './playback/state'
import type { SettingsHandle } from './use-settings.svelte'
import {
  activeBoundaryAt,
  highlightBoundaries,
  locateBoundaryStartWithinOrBefore,
  locateSegmentStartByCharOffset,
  trimWhitespaceRange,
} from './playback/boundaries'
import { readAudioDuration } from './playback/audio-helpers'
import { formatClock, RESUME_EPSILON } from './playback/timing'
import { statusForReason } from './playback/position-info'
import { positionSegmentTextAt, positionVoiceFacts } from './playback/position-facts'
import { startAtForCharOffset } from './playback/info-panel'
import { ensureSegments as ensureSegmentsImpl, sessionMatchesEditor as sessionMatchesEditorImpl } from './playback/session-access'

export {
  formatClock,
  RESUME_EPSILON,
  readAudioDuration,
  trimWhitespaceRange,
  activeBoundaryAt,
  highlightBoundaries,
  locateSegmentStartByCharOffset,
  locateBoundaryStartWithinOrBefore,
}

export type CodeEditorHandle = {
  getSelectionText: () => string
  getSelectionRange: () => { from: number; to: number } | null
  getCaretPosition?: () => number | null
  setSelection: (from: number, to: number) => boolean
  clearSelection: () => void
  setPlaybackHighlight?: (from: number, to: number) => void
  setPlaybackHighlightSelected?: (from: number, to: number) => void
  clearPlaybackHighlight?: () => void
  focus: () => void
  hasFocus: () => boolean
}

import type { SegmentMeta, PlaybackController } from './playback/types'
export type { SegmentMeta, PlaybackController } from './playback/types'

export interface PlaybackHandle {
  readonly isPlaying: boolean
  readonly hasSession: boolean
  readonly isPlaybackEnded: boolean
  readonly currentSegmentIndex: number
  readonly totalSegments: number
  readonly synthesizedCount: number
  readonly playedDuration: number
  readonly positionSegmentIndex: number
  readonly positionVoiceName: string
  readonly positionVoiceGender: string
  readonly positionVoiceLocale: string
  readonly positionVoiceEdge: string
  readonly positionVoiceIsDefault: boolean
  readonly positionSegmentLang: string
  readonly positionLanguageCode: string
  readonly positionSegmentText: string
  readonly playbackElapsed: number
  readonly playbackDuration: number
  readonly totalElapsed: number
  readonly totalDuration: number
  readonly statusMessage: string
  readonly metadataAvailable: boolean
  readonly voiceSwitching: boolean
  readonly synthesisEpoch: { start: number; done: number } | null
  readonly isSelectionScoped: boolean
  readonly activeInfoOffset: number
  readonly activeInfoKind: 'sentence' | 'word' | null
  readonly segments: Record<number, SegmentMeta>
  readonly currentSessionSegment: TtsSegment | null
  readonly sessionSource: string
  readonly playbackSpeed: number
  readonly effectiveSpeed: number
  initStatus: () => void
  onLocaleChanged: () => void
  startPlayback: () => Promise<void>
  stopPlayback: () => void
  seekTo: (elapsed: number) => Promise<void>
  playFromSegment: (index: number, charOffset?: number) => Promise<void>
  playSentence: (index: number, charOffset: number) => Promise<void>
  playWord: (index: number, charOffset: number) => Promise<void>
  syncSelectionStart: (range: { from: number; to: number } | null) => void
  warmFromCache: () => void
  primeSession: (
    segments: ReturnType<typeof splitTtsSegments>,
    offset: number,
    selectedRange?: { from: number; to: number } | null,
  ) => void
  recordSegment: (index: number, record: SegmentMeta) => void
  setSegmentDuration: (index: number, duration: number) => void
  setMetadataAvailability: (value: boolean) => void
  clearSegments: () => void
  resetSession: () => void
  resynthesizeSegment: (index: number, voiceEdge: string) => Promise<void>
  overrideSegmentLanguage: (index: number, lang: string) => Promise<void>
  overrideSegmentVoice: (index: number, voiceEdge: string) => Promise<void>
  resetSegmentVoice: (index: number) => Promise<void>
  effectiveVoiceEdge: (segmentLang: string) => string
  setPlaybackSpeed: (speed: number) => void
}

export interface PlaybackDeps {
  settings: SettingsHandle
  i18n: I18nStore
  getEditor: () => CodeEditorHandle | null
  getCacheScopeId: () => string
  prepareForPlayback: () => void
}

export function usePlayback(deps: PlaybackDeps): PlaybackHandle {
  let isPlaying = $state(false)
  let currentSegmentIndex = $state(0)
  let totalSegments = $state(0)
  let synthesizedCount = $state(0)
  let playedDuration = $state(0)
  let measuredTotal = $state(0)
  let playbackElapsed = $state(0)
  let playbackDuration = $state(0)
  let statusMessage = $state(deps.i18n.t('playback.ready'))

  let lastStatusReason = $state<'ready' | 'stopped' | 'switching' | 'finished' | 'error'>('ready')
  let playbackEnded = $state(false)
  let currentController: PlaybackController | null = null
  let currentAudio = $state<HTMLAudioElement | null>(null)
  let currentAudioUrl = ''

  let metadataAvailable = $state(false)

  const playAudioBlob = createAudioPlayer({
    i18n: deps.i18n,
    getCurrentAudio: () => currentAudio,
    setCurrentAudio: value => {
      currentAudio = value
    },
    getCurrentAudioUrl: () => currentAudioUrl,
    setCurrentAudioUrl: value => {
      currentAudioUrl = value
    },
    setPlaybackElapsed: value => {
      playbackElapsed = value
    },
    setPlaybackDuration: value => {
      playbackDuration = value
    },
  })
  let activeInfoOffset = $state(-1)
  let activeInfoKind = $state<'sentence' | 'word' | null>(null)

  let segmentMetaMap = $state<Record<number, SegmentMeta>>({})
  let session = $state<PlaybackSession>(createEmptySession())
  let currentSplitToken: object | null = null
  let applyingResumeSelection = false
  let suppressSelectionCounter = 0
  let selectionSync: ReturnType<typeof createSelectionSync> | null = null

  const effectiveSpeed = $derived(session.speed ?? deps.settings.speed)
  const playbackSpeed = $derived(effectiveSpeed)

  // True while a mid-playback voice switch has paused playback and is still
  // synthesizing the current segment for the new voice. Gates Play so a
  // second playback loop cannot race the pending resume.
  let voiceSwitching = $state(false)
  // Counts segment recordings since the latest switch-resumed run started, so
  // the progress pill can report the tail re-synthesis whose entries the
  // global synthesizedCount already holds from the previous voice.
  let synthesisEpoch = $state<{ start: number; done: number } | null>(null)
  // Bumped by every stop/session invalidation; a pending switch resume whose
  // generation no longer matches is abandoned.
  let voiceSwitchGeneration = 0

  // Wrappers that bind the current session state to the extracted pure helpers
  // in src/lib/playback/selection-scope.ts. Keeping them local preserves the
  // existing call sites while the helpers themselves live in a dedicated module
  // per references/svelte.md composable extraction.
  function buildReusableScopedSegments(
    scoped: { from: number; to: number },
    content: string,
  ): ReusableScopedSegment[] | null {
    return buildReusableScopedSegmentsImpl(scoped, content, {
      peekCachedSynthesis,
      resolveEffectiveVoice,
      fullSegments: fullSegmentsFor(content),
      sessionSegments: session.segments,
      segmentMetaMap,
    })
  }

  const positioning = createPositioning({
    session: { get: () => session },
    meta: { map: () => segmentMetaMap },
    audio: { get: () => currentAudio },
    editor: { get: () => deps.getEditor() },
    progress: {
      getCurrentSegmentIndex: () => currentSegmentIndex,
      setCurrentSegmentIndex: value => {
        currentSegmentIndex = value
      },
      getPlaybackElapsed: () => playbackElapsed,
      setPlaybackElapsed: value => {
        playbackElapsed = value
      },
      setPlaybackDuration: value => {
        playbackDuration = value
      },
      setTotalSegments: value => {
        totalSegments = value
      },
      setMeasuredTotal: value => {
        measuredTotal = value
      },
      setPlayedDuration: value => {
        playedDuration = value
      },
    },
  })
  const applyPlaybackHighlight = positioning.applyPlaybackHighlight

  function effectiveSegmentLang(index: number): string {
    return voiceSessionEffectiveSegmentLang(session, index)
  }

  function resolveEffectiveVoiceForWrittenLang(languageCode: string): TtsVoice | undefined {
    return voiceSessionResolveEffectiveVoiceForWrittenLang(session, languageCode, deps.settings.resolveVoiceForSegment)
  }

  function resolveEffectiveVoice(segmentLang: string): TtsVoice | undefined {
    return voiceSessionResolveEffectiveVoice(session, segmentLang, deps.settings.resolveVoiceForSegment)
  }

  function pinVoiceForWrittenLang(languageCode: string, edge: string) {
    return voiceSessionPinVoiceForWrittenLang(session, languageCode, edge)
  }

  function pinVoicesForSegments(segments: { lang: string }[]) {
    return voiceSessionPinVoicesForSegments(session, segments, deps.settings.resolveVoiceForSegment)
  }

  // Plain Map (not $state) — only read imperatively in launch/resynthesize/
  // playback loop. Generations are monotonic and intentionally never cleared;
  // stale tasks from prior runs are already guarded by `controller.cancelled`.
  // Bumped when a segment is re-synthesized outside the playback pipeline so
  // a queued task launched earlier can neither record stale meta nor play
  // stale audio.
  let taskGeneration = new Map<number, number>()

  const totalDuration = $derived.by(() => {
    void session.gen
    let total = 0
    for (let i = 0; i < session.segments.length; i += 1) {
      total += scaledDurationAt(i)
    }
    return total
  })

  const totalElapsed = $derived.by(() => {
    void session.gen
    if (session.segments.length === 0) return 0
    // Scaled elapsed = scaled completed + scaled current, using real wall time
    const curIdx = currentSegmentIndex > 0 ? currentSegmentIndex - 1 : session.resumeIndex
    // When not yet started, currentSegmentIndex===0 and resume at 0, no elapsed
    if (curIdx < 0) return 0
    // If playback has ended, show full duration
    if (playbackEnded) return totalDuration
    let scaled = 0
    for (let i = 0; i < curIdx; i += 1) {
      scaled += scaledDurationAt(i)
    }
    scaled += scaledAtForMedia(curIdx, playbackElapsed)
    // Clamp to duration
    if (scaled > totalDuration) return totalDuration
    if (scaled < 0) return 0
    return scaled
  })

  // Status-strip facts for the segment at the slider position, so lang and
  // voice stay meaningful before, during, and after playback.
  const positionLocation = $derived(locatePlaybackPosition(totalElapsed))
  const positionSegmentIndex = $derived(positionLocation ? positionLocation.index : -1)
  const positionSegmentLang = $derived.by(() => effectiveSegmentLang(positionSegmentIndex))
  const positionLanguageCode = $derived(toWrittenLang(positionSegmentLang))
  const positionVoice = $derived.by(() =>
    positionLanguageCode ? resolveEffectiveVoiceForWrittenLang(positionLanguageCode) : undefined,
  )
  const positionVoiceName = $derived(positionVoiceFacts(positionVoice).name)
  const positionVoiceGender = $derived(positionVoiceFacts(positionVoice).gender)
  const positionVoiceLocale = $derived(positionVoiceFacts(positionVoice).locale)
  const positionVoiceEdge = $derived(positionVoiceFacts(positionVoice).edge)
  const positionSegmentText = $derived.by(() => positionSegmentTextAt(session, positionSegmentIndex))

  // True when the position row shows the settings defaults: no language
  // override on the segment and the effective voice matches the default.
  const positionVoiceIsDefault = $derived.by(() => {
    if (positionSegmentIndex < 0) return true
    const original = session.segments[positionSegmentIndex]?.lang ?? ''
    if (!original) return true
    if (session.langOverrides.has(positionSegmentIndex)) return false
    const defaultEdge = deps.settings.resolveVoiceForSegment(original)?.edge ?? ''
    return positionVoiceEdge === defaultEdge
  })

  function currentStatusForReason(reason: typeof lastStatusReason): string {
    return statusForReason(deps.i18n, reason)
  }

  // Re-localize the status line when the locale changes, not when the reason
  // changes: `failPlaybackRun` records a specific localized error and this effect
  // runs after it, so recomputing on a reason change would replace the actionable
  // message with the generic failure text.
  let localizedLocale = deps.i18n.locale
  $effect(() => {
    const locale = deps.i18n.locale
    if (locale === localizedLocale) {
      return
    }
    localizedLocale = locale
    if (isPlaying) {
      return
    }
    statusMessage = currentStatusForReason(lastStatusReason)
  })

  $effect(() => {
    if (isPlaying && currentAudio) {
      const idx = currentSegmentIndex - 1
      const segRate = segmentMetaMap[idx]?.rate ?? CANONICAL_SYNTHESIS_RATE
      currentAudio.playbackRate = effectiveSpeed / segRate
    }
  })

  const finishedSegmentIndexAtStop = positioning.finishedSegmentIndexAtStop

  function stopPlayback() {
    // Invalidate a pending voice-switch resume: a Stop (or any path that
    // tears playback down) during the switch's synthesis must leave playback
    // stopped instead of restarting it.
    voiceSwitchGeneration += 1
    synthesisEpoch = null
    selectionSync?.invalidatePendingSeek()
    if (playbackEnded) {
      activeInfoOffset = -1
      activeInfoKind = null
      return
    }
    if (!currentController) {
      return
    }
    const finishedIndex = finishedSegmentIndexAtStop()
    rememberResumePosition()
    const controller = currentController
    controller.cancelled = true
    controller.abort.abort()
    controller.cancelAudio?.()
    currentController = null
    isPlaying = false
    currentAudio?.pause()
    currentAudio = null
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl)
      currentAudioUrl = ''
    }
    if (finishedIndex >= 0) {
      measuredTotal += segmentDurationAt(finishedIndex)
      playedDuration = measuredTotal
      playbackElapsed = 0
      lastStatusReason = 'finished'
      playbackEnded = true
      synthesizedCount = finishedIndex + 1
      session.resumeIndex = 0
      session.resumeTime = 0
      activeInfoOffset = -1
      activeInfoKind = null
      statusMessage = deps.i18n.t('playback.finished')
      return
    }
    lastStatusReason = 'stopped'
    playbackEnded = false
    activeInfoOffset = -1
    activeInfoKind = null
    statusMessage = deps.i18n.t('playback.stopped')
  }

  const segmentDurationAt = positioning.segmentDurationAt

  function scaledDurationAt(index: number): number {
    return scaledDurationAtPure(segmentMetaMap, effectiveSpeed, index)
  }

  function scaledAtForMedia(index: number, mediaAt: number): number {
    return scaledAtForMediaPure(segmentMetaMap, effectiveSpeed, index, mediaAt)
  }

  function mediaAtForScaled(index: number, scaledAt: number): number {
    return mediaAtForScaledPure(segmentMetaMap, effectiveSpeed, index, scaledAt)
  }

  const rememberResumePosition = positioning.rememberResumePosition

  function withSuppressedSelection<T>(fn: () => T): T {
    suppressSelectionCounter += 1
    try {
      return fn()
    } finally {
      suppressSelectionCounter -= 1
    }
  }

  function isSelectionSyncSuppressed(): boolean {
    return suppressSelectionCounter > 0 || applyingResumeSelection
  }

  // Run an editor mutation as our own positioning echo so the resulting
  // selection event is ignored by syncSelectionStart (prevents a seek from
  // snapping back to the last word or rebuilding the session).
  function applyOwnSelection(fn: () => void): void {
    applyingResumeSelection = true
    suppressSelectionCounter += 1
    try {
      withSuppressedSelection(fn)
    } finally {
      applyingResumeSelection = false
      suppressSelectionCounter -= 1
    }
  }

  const updateHighlightForPosition = positioning.updateHighlightForPosition

  function ensureSegments(content: string): ReturnType<typeof splitTtsSegments> {
    return ensureSegmentsImpl({
      sessionSegments: session.segments,
      sourceContent: session.sourceContent,
      content,
      fullSegmentsFor,
    })
  }

  function applyScopedSession(input: {
    segments: ReturnType<typeof splitTtsSegments>
    range: { from: number; to: number }
    content: string
    resumeSelection: { from: number; to: number }
  }) {
    const { segments, range, content, resumeSelection } = input
    session.segments = segments
    currentSplitToken = segments
    session.offset = 0
    session.selectedRange = range
    session.selectionScoped = true
    session.sourceContent = content
    session.resumeSelection = resumeSelection
    totalSegments = segments.length
  }

  function finishPlaybackRun(options?: {
    resetResume?: boolean
    clearActiveInfo?: boolean
    updateSynthesizedCount?: boolean
  }) {
    currentController = null
    isPlaying = false
    synthesisEpoch = null
    if (options?.clearActiveInfo ?? true) {
      activeInfoOffset = -1
      activeInfoKind = null
    }
    lastStatusReason = 'finished'
    playbackEnded = true
    if (options?.updateSynthesizedCount) {
      synthesizedCount = totalSegments
    }
    if (options?.resetResume) {
      session.resumeIndex = 0
      session.resumeTime = 0
    }
    playedDuration = measuredTotal
    playbackElapsed = 0
    deps.getEditor()?.clearPlaybackHighlight?.()
    statusMessage = deps.i18n.t('playback.finished')
  }

  function failPlaybackRun(error: unknown, options?: { clearActiveInfo?: boolean; clearHighlight?: boolean }) {
    currentController = null
    isPlaying = false
    synthesisEpoch = null
    if (options?.clearActiveInfo ?? true) {
      activeInfoOffset = -1
      activeInfoKind = null
    }
    lastStatusReason = 'error'
    metadataAvailable = false
    if (options?.clearHighlight ?? true) {
      deps.getEditor()?.clearPlaybackHighlight?.()
    }
    console.error(error)
    statusMessage = error instanceof LocalizedPlaybackError ? error.message : deps.i18n.t('playback.failed')
  }

  function recordSegmentMeta(index: number, meta: SegmentMeta) {
    recordSegment(index, meta)
    if (meta.boundaries.length > 0 || (meta.wordBoundaries?.length ?? 0) > 0) {
      metadataAvailable = true
    }
  }

  const setResumePosition = positioning.setResumePosition

  function locateCaretBoundaryAtOrBefore(
    boundaries: TtsBoundary[],
    absoluteBase: number,
    caretOffset: number,
    spokenStart = 0,
  ): number {
    return locateCaretBoundaryAtOrBeforeImpl(boundaries, absoluteBase, caretOffset, spokenStart)
  }

  function charOffsetAtPosition(index: number, at: number): number {
    return charOffsetAtPositionImpl(segmentMetaMap[index], session.segments[index], at, segmentDurationAt(index))
  }

  function resumeTimeForCharOffset(index: number, charOffset: number): number {
    return resumeTimeForCharOffsetImpl(
      segmentMetaMap[index],
      session.segments[index],
      charOffset,
      session.offset,
      segmentDurationAt(index),
    )
  }

  function sessionMatchesEditor(
    editor: { getSelectionRange: () => { from: number; to: number } | null },
    content: string,
  ): boolean {
    return sessionMatchesEditorImpl({
      segments: session.segments,
      sourceContent: session.sourceContent,
      selectedRange: session.selectedRange,
      resumeSelection: session.resumeSelection,
      selectionScoped: session.selectionScoped,
      editorSelection: editor.getSelectionRange(),
      content,
    })
  }

  function locatePlaybackPosition(scaledElapsed: number): { index: number; startAt: number } | null {
    return locatePlaybackPositionPure({
      segments: session.segments,
      metaMap: segmentMetaMap,
      effectiveSpeed,
      totalDuration,
      scaledElapsed,
    })
  }

  // One accessor object for the composable's rune state; every factory's dep
  // type is a structural subset of PlaybackStateApi, so the same object serves
  // all of them instead of a hand-built get/set block per factory.
  const stateApi: PlaybackStateApi = {
    getCurrentController: () => currentController,
    setCurrentController: v => {
      currentController = v
    },
    getSession: () => session,
    getSegmentMetaMap: () => segmentMetaMap,
    getTaskGeneration: () => taskGeneration,
    getIsPlaying: () => isPlaying,
    setIsPlaying: v => {
      isPlaying = v
    },
    getPlaybackEnded: () => playbackEnded,
    setPlaybackEnded: v => {
      playbackEnded = v
    },
    getLastStatusReason: () => lastStatusReason,
    setLastStatusReason: v => {
      lastStatusReason = v
    },
    getStatusMessage: () => statusMessage,
    setStatusMessage: v => {
      statusMessage = v
    },
    getActiveInfoOffset: () => activeInfoOffset,
    setActiveInfoOffset: v => {
      activeInfoOffset = v
    },
    getActiveInfoKind: () => activeInfoKind,
    setActiveInfoKind: v => {
      activeInfoKind = v
    },
    getCurrentSegmentIndex: () => currentSegmentIndex,
    setCurrentSegmentIndex: v => {
      currentSegmentIndex = v
    },
    getTotalSegments: () => totalSegments,
    setTotalSegments: v => {
      totalSegments = v
    },
    getPlaybackElapsed: () => playbackElapsed,
    setPlaybackElapsed: v => {
      playbackElapsed = v
    },
    getPlaybackDuration: () => playbackDuration,
    setPlaybackDuration: v => {
      playbackDuration = v
    },
    getMeasuredTotal: () => measuredTotal,
    setMeasuredTotal: v => {
      measuredTotal = v
    },
    getPlayedDuration: () => playedDuration,
    setPlayedDuration: v => {
      playedDuration = v
    },
    getSynthesizedCount: () => synthesizedCount,
    setSynthesizedCount: v => {
      synthesizedCount = v
    },
    getMetadataAvailable: () => metadataAvailable,
    setMetadataAvailable: v => {
      metadataAvailable = v
    },
    getCurrentAudio: () => currentAudio,
    getResumeIndex: () => session.resumeIndex,
    getResumeTime: () => session.resumeTime,
    setResumeTime: v => {
      session.resumeTime = v
    },
    getSwitchGeneration: () => voiceSwitchGeneration,
    setSwitchGeneration: v => {
      voiceSwitchGeneration = v
    },
    setSwitching: v => {
      voiceSwitching = v
    },
    setResumeSelection: v => {
      session.resumeSelection = v
    },
  }

  const __engine = createPlaybackEngine({
    core: stateApi,
    progress: stateApi,
    voice: {
      getEffectiveSegmentLang: effectiveSegmentLang,
      getResolveEffectiveVoice: resolveEffectiveVoice,
      pinVoiceForWrittenLang,
    },
    highlight: {
      updateHighlightForPosition,
      setSegmentDuration,
      applyPlaybackHighlight,
    },
    lifecycle: { finishPlaybackRun, failPlaybackRun },
    settings: {
      i18n: deps.i18n,
      synthesisConcurrency: deps.settings.synthesisConcurrency,
    },
    getCacheScopeId: () => deps.getCacheScopeId(),
    recordSegment,
    playAudioBlob,
  })
  const runPlayback = __engine.runPlayback

  const priming = createSessionPriming({
    session: {
      get: () => session,
      getSplitToken: () => currentSplitToken,
      setSplitToken: token => {
        currentSplitToken = token
      },
      setTotalSegments: count => {
        totalSegments = count
      },
      setMetadataAvailable: value => {
        metadataAvailable = value
      },
      reset: resetSession,
    },
    voice: {
      resolveEffectiveVoice,
      pinVoiceForWrittenLang,
    },
    meta: {
      record: recordSegmentMeta,
      hasAny: () => Object.keys(segmentMetaMap).length > 0,
    },
    getContent: () => deps.settings.content,
    getEditor: () => deps.getEditor(),
  })
  const warmFromCache = priming.warmFromCache
  const refreshSessionFromCache = priming.refreshSessionFromCache
  const primeSession = priming.primeSession

  async function startPlayback() {
    const editor = deps.getEditor()
    if (!deps.settings.canPlay || !editor || isPlaying || voiceSwitching) {
      return
    }
    const content = deps.settings.content
    const selectedRange = editor.getSelectionRange()
    if (hasNonEmptySelection(selectedRange) && selectedRange) {
      deps.prepareForPlayback()
      // `playSelectedText` can reject before it reaches an internal handler (an
      // unconfigured scoped language). Route that through `failPlaybackRun` so the
      // user sees the localized status instead of a silent no-op plus an
      // unhandled rejection.
      try {
        await playSelectedText(selectedRange)
      } catch (error) {
        failPlaybackRun(error)
      }
      return
    }
    if (sessionMatchesEditor(editor, content)) {
      playbackEnded = false
      deps.prepareForPlayback()
      await runPlayback(session.segments, session.offset, session.resumeIndex, session.resumeTime)
      return
    }
    const segments = splitTtsSegments(content)
    if (segments.length === 0) {
      return
    }
    const caretLikeOffset = selectedRange && selectedRange.from === selectedRange.to ? selectedRange.from : undefined
    const start =
      caretLikeOffset != null
        ? locateSegmentStartByCharOffset(segments, caretLikeOffset)
        : { index: 0, charOffset: undefined }
    primeSession(segments, 0, selectedRange)
    clearSegments()
    deps.prepareForPlayback()
    await runPlayback(segments, 0, start.index, 0, start.charOffset)
  }

  async function seekTo(elapsed: number) {
    // Inert while a voice switch owns playback: a paused seek here would be
    // clobbered by the switch's pending resume.
    if (voiceSwitching) return
    const position = locatePlaybackPosition(elapsed)
    if (!position) return
    if (isPlaying) {
      stopPlayback()
      await runPlayback(session.segments, session.offset, position.index, position.startAt)
      return
    }
    playbackEnded = false
    setResumePosition(position.index, position.startAt)
  }

  const isolatedPlayer = createIsolatedPlayer({
    state: stateApi,
    context: {
      get sessionOffset() {
        return session.offset
      },
      get effectiveSpeed() {
        return effectiveSpeed
      },
      get cacheScopeId() {
        return deps.getCacheScopeId()
      },
      i18n: deps.i18n,
      get sessionSegmentsLength() {
        return session.segments.length
      },
    },
    audio: {
      playAudioBlob,
      applyPlaybackHighlight,
      clearPlaybackHighlight: () => deps.getEditor()?.clearPlaybackHighlight?.(),
    },
    voice: {
      getEffectiveSegmentLang: effectiveSegmentLang,
      getResolveEffectiveVoice: resolveEffectiveVoice,
    },
  })
  const playIsolatedFragment = isolatedPlayer.playIsolatedFragment

  async function playFromSegment(index: number, charOffset?: number) {
    // Inert while a voice switch owns playback: starting a session here would
    // race the switch's pending resume for the same segment.
    if (voiceSwitching) return
    if (session.segments.length === 0) {
      return
    }
    playbackEnded = false
    stopPlayback()
    activeInfoOffset = -1
    activeInfoKind = null
    let startAt = 0
    if (charOffset != null) {
      startAt = startAtForCharOffset(
        {
          getMeta: idx => segmentMetaMap[idx],
          getSegmentDuration: segmentDurationAt,
        },
        index,
        charOffset,
      )
    }
    setResumePosition(index, startAt)
    await runPlayback(session.segments, session.offset, index, startAt)
  }

  async function playSentence(index: number, charOffset: number) {
    if (voiceSwitching) return
    if (session.segments.length === 0) {
      return
    }
    const meta = segmentMetaMap[index]
    const segment = session.segments[index]
    if (!meta || !segment) {
      await playFromSegment(index, charOffset)
      return
    }
    playbackEnded = false
    stopPlayback()
    const handled = await playIsolatedFragment('sentence', index, charOffset, meta, segment)
    if (!handled) {
      await playFromSegment(index, charOffset)
    }
  }

  async function playWord(index: number, charOffset: number) {
    if (voiceSwitching) return
    if (session.segments.length === 0) {
      return
    }
    const meta = segmentMetaMap[index]
    const segment = session.segments[index]
    if (!meta || !segment) {
      await playFromSegment(index, charOffset)
      return
    }
    playbackEnded = false
    stopPlayback()
    const handled = await playIsolatedFragment('word', index, charOffset, meta, segment)
    if (!handled) {
      await playFromSegment(index, charOffset)
    }
  }

  const __scoped = createScopedPlayback({
    content: {
      getContent: () => deps.settings.content,
      i18n: deps.i18n,
      getCacheScopeId: () => deps.getCacheScopeId(),
      getEffectiveSpeed: () => effectiveSpeed,
    },
    session: stateApi,
    control: stateApi,
    editor: {
      getEditor: () => deps.getEditor(),
      buildReusableScopedSegments,
      resolveEffectiveVoice,
      resolveScopedPlaybackLang,
      applyScopedSession,
      sessionMatchesEditor,
    },
    segment: {
      clearSegments,
      recordSegmentMeta,
      recordSegment,
      setSegmentDuration,
      pinVoicesForSegments,
      pinVoiceForWrittenLang,
      segmentDurationAt,
      updateHighlightForPosition,
      applyPlaybackHighlight,
    },
    lifecycle: {
      finishPlaybackRun,
      failPlaybackRun,
      runPlayback,
      stopPlayback,
      playAudioBlob,
    },
  })
  const warmSelectionScope = __scoped.warmSelectionScope
  const playSelectedText = __scoped.playSelectedText

  selectionSync = createSelectionSync({
    session: {
      getSession: () => session,
      getSegmentMetaMap: () => segmentMetaMap,
      ensureSegments,
      fullSegmentsFor,
      primeSession,
      refreshSessionFromCache,
      clearSegments,
      resetSession,
      setResumePosition,
      warmSelectionScope,
    },
    playback: {
      getIsPlaying: () => isPlaying,
      isSuppressed: isSelectionSyncSuppressed,
      getPlaybackEnded: () => playbackEnded,
      setPlaybackEnded: value => {
        playbackEnded = value
      },
      stopPlayback,
      runPlayback,
      locateCaretBoundaryAtOrBefore,
    },
    editor: {
      getEditor: deps.getEditor,
      getContent: () => deps.settings.content,
    },
  })

  function syncSelectionStart(range: { from: number; to: number } | null): void {
    const sync = selectionSync
    if (!sync) return
    sync.syncSelectionStart(range)
  }

  function recordSegment(index: number, record: SegmentMeta) {
    segmentMetaMap[index] = record
    synthesizedCount = Object.keys(segmentMetaMap).length
    // Count only tail re-recordings: lookahead also re-synthesizes already
    // played head segments, which must not inflate the epoch ratio.
    if (synthesisEpoch && index >= synthesisEpoch.start) {
      synthesisEpoch.done += 1
    }
  }

  function setSegmentDuration(index: number, duration: number) {
    const recorded = segmentMetaMap[index]
    if (recorded) {
      segmentMetaMap[index] = { ...recorded, duration }
    }
  }

  function clearSegments() {
    // A cleared metadata map invalidates any pending voice-switch resume that
    // still expects to re-anchor onto the old segment timings.
    voiceSwitchGeneration += 1
    synthesisEpoch = null
    segmentMetaMap = {}
    synthesizedCount = 0
    currentSegmentIndex = 0
    totalSegments = session.segments.length
    playedDuration = 0
    measuredTotal = 0
    playbackElapsed = 0
    playbackDuration = 0
    metadataAvailable = false
    selectionSync?.invalidatePendingSeek()
  }

  function resetSession() {
    stopPlayback()
    {
      const empty: ReturnType<typeof splitTtsSegments> = []
      session.segments = empty
      currentSplitToken = empty
    }
    session.offset = 0
    session.selectedRange = null
    session.selectionScoped = false
    session.sourceContent = ''
    session.resumeSelection = null
    session.resumeIndex = 0
    session.resumeTime = 0
    playbackEnded = false
    session.langOverrides = new Map()
    session.voiceSelections = new Map()
    session.speed = null
    clearSegments()
    initStatus()
  }

  function initStatus() {
    lastStatusReason = 'ready'
    statusMessage = deps.i18n.t('playback.ready')
  }

  function onLocaleChanged() {
    statusMessage = currentStatusForReason(lastStatusReason)
  }

  // Switch-resumed runs re-synthesize the tail in the new voice while the
  // global synthesizedCount still holds the previous voice's entries. The
  // epoch counts this run's recordings from its start index so the progress
  // pill can report the tail work; every exit path clears it.
  async function runPlaybackAfterSwitch(
    segments: TtsSegment[],
    offset: number,
    startIndex: number,
    startAt: number,
    startCharOffset?: number,
  ): Promise<void> {
    synthesisEpoch = { start: startIndex, done: 0 }
    try {
      await runPlayback(segments, offset, startIndex, startAt, startCharOffset)
    } finally {
      synthesisEpoch = null
    }
  }

  const voiceSwitch = createVoiceSwitch({
    session: {
      getSegments: () => session.segments,
      getMetaMap: () => segmentMetaMap,
      getOffset: () => session.offset,
      getLangOverrides: () => session.langOverrides,
      setLangOverrides: v => {
        session.langOverrides = v
      },
      getVoiceSelections: () => session.voiceSelections,
      setVoiceSelections: v => {
        session.voiceSelections = v
      },
      getSpeed: () => session.speed,
      setSpeed: v => {
        session.speed = v
      },
      getTaskGeneration: () => taskGeneration,
    },
    playback: stateApi,
    voice: {
      getEffectiveSegmentLang: effectiveSegmentLang,
      getResolveEffectiveVoice: resolveEffectiveVoice,
      resolveVoiceForSegment: deps.settings.resolveVoiceForSegment,
    },
    ops: {
      getCacheScopeId: () => deps.getCacheScopeId(),
      getCharOffsetAtPosition: charOffsetAtPosition,
      getResumeTimeForCharOffset: resumeTimeForCharOffset,
      stopPlayback,
      setResumePosition,
      runPlayback: runPlaybackAfterSwitch,
      recordSegmentMeta,
    },
    i18n: deps.i18n,
    defaultSpeed: deps.settings.speed,
  })
  const {
    resynthesizeSegment,
    overrideSegmentLanguage,
    overrideSegmentVoice,
    resetSegmentVoice,
    recordSessionVoiceOverride,
    setPlaybackSpeed,
  } = voiceSwitch

  return {
    get isPlaying() {
      return isPlaying
    },
    get hasSession() {
      return session.segments.length > 0
    },
    get sessionSource() {
      return session.sourceContent
    },
    get playbackSpeed() {
      return playbackSpeed
    },
    get effectiveSpeed() {
      return effectiveSpeed
    },
    get isPlaybackEnded() {
      return playbackEnded
    },
    get currentSegmentIndex() {
      return currentSegmentIndex
    },
    get totalSegments() {
      return totalSegments
    },
    get synthesizedCount() {
      return synthesizedCount
    },
    get playedDuration() {
      return playedDuration
    },
    get positionSegmentIndex() {
      return positionSegmentIndex
    },
    get positionVoiceName() {
      return positionVoiceName
    },
    get positionVoiceGender() {
      return positionVoiceGender
    },
    get positionVoiceLocale() {
      return positionVoiceLocale
    },
    get positionVoiceEdge() {
      return positionVoiceEdge
    },
    get positionVoiceIsDefault() {
      return positionVoiceIsDefault
    },
    get positionSegmentLang() {
      return positionSegmentLang
    },
    get positionLanguageCode() {
      return positionLanguageCode
    },
    get positionSegmentText() {
      return positionSegmentText
    },
    get playbackElapsed() {
      return playbackElapsed
    },
    get playbackDuration() {
      return playbackDuration
    },
    get totalElapsed() {
      return totalElapsed
    },
    get totalDuration() {
      return totalDuration
    },
    get statusMessage() {
      return statusMessage
    },
    get metadataAvailable() {
      return metadataAvailable
    },
    get voiceSwitching() {
      return voiceSwitching
    },
    get synthesisEpoch() {
      return synthesisEpoch
    },
    get isSelectionScoped() {
      return session.selectionScoped
    },
    get activeInfoOffset() {
      return activeInfoOffset
    },
    get activeInfoKind() {
      return activeInfoKind
    },
    setMetadataAvailability(value: boolean) {
      metadataAvailable = value
    },
    get segments() {
      return segmentMetaMap
    },
    get currentSessionSegment() {
      return positionSegmentIndex >= 0 ? (session.segments[positionSegmentIndex] ?? null) : null
    },
    initStatus,
    onLocaleChanged,
    startPlayback,
    stopPlayback,
    seekTo,
    playFromSegment,
    playSentence,
    playWord,
    syncSelectionStart,
    warmFromCache,
    primeSession,
    recordSegment,
    setSegmentDuration,
    clearSegments,
    resetSession,
    resynthesizeSegment,
    overrideSegmentLanguage,
    overrideSegmentVoice,
    resetSegmentVoice,
    effectiveVoiceEdge: (segmentLang: string) => resolveEffectiveVoice(segmentLang)?.edge ?? '',
    setPlaybackSpeed,
  }
}

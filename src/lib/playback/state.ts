import type { PlaybackSession } from './session'
import type { PlaybackController, SegmentMeta, StatusReason } from './types'

/**
 * One rune-backed accessor object shared by the playback factories.
 *
 * Each factory previously received its own hand-built get/set block over the
 * same composable state; those blocks were structural subsets of this API.
 * Build it once where the runes live (`use-playback.svelte.ts`) and pass the
 * same object to every factory, instead of redeclaring the closures per factory.
 */
export interface PlaybackStateApi {
  // Controller of the active playback run.
  getCurrentController: () => PlaybackController | null
  setCurrentController: (controller: PlaybackController | null) => void
  // Session and per-segment metadata.
  getSession: () => PlaybackSession
  getSegmentMetaMap: () => Record<number, SegmentMeta>
  getTaskGeneration: () => Map<number, number>
  // Run status shown in the toolbar.
  getIsPlaying: () => boolean
  setIsPlaying: (value: boolean) => void
  getPlaybackEnded: () => boolean
  setPlaybackEnded: (value: boolean) => void
  getLastStatusReason: () => StatusReason
  setLastStatusReason: (value: StatusReason) => void
  getStatusMessage: () => string
  setStatusMessage: (value: string) => void
  // Info-panel active sentence/word.
  getActiveInfoOffset: () => number
  setActiveInfoOffset: (value: number) => void
  getActiveInfoKind: () => 'sentence' | 'word' | null
  setActiveInfoKind: (value: 'sentence' | 'word' | null) => void
  // Progress counters.
  getCurrentSegmentIndex: () => number
  setCurrentSegmentIndex: (value: number) => void
  getTotalSegments: () => number
  setTotalSegments: (value: number) => void
  getPlaybackElapsed: () => number
  setPlaybackElapsed: (value: number) => void
  getPlaybackDuration: () => number
  setPlaybackDuration: (value: number) => void
  getMeasuredTotal: () => number
  setMeasuredTotal: (value: number) => void
  getPlayedDuration: () => number
  setPlayedDuration: (value: number) => void
  getSynthesizedCount: () => number
  setSynthesizedCount: (value: number) => void
  getMetadataAvailable: () => boolean
  setMetadataAvailable: (value: boolean) => void
  // Audio element and mid-playback voice switch.
  getCurrentAudio: () => HTMLAudioElement | null
  getResumeIndex: () => number
  getResumeTime: () => number
  setResumeTime: (value: number) => void
  getSwitchGeneration: () => number
  setSwitchGeneration: (value: number) => void
  setSwitching: (value: boolean) => void
  setResumeSelection: (value: { from: number; to: number } | null) => void
}

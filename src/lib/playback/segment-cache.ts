import { splitTtsSegments, type TtsSegment } from '../tts-reference'

// Full-document segmentation is O(n) (~17ms at 226KB) and selection events fire
// per pointer move during a drag, so memoize the most recent splits by content
// string. splitTtsSegments is pure, so keying on the exact text is safe; a small
// FIFO cache covers content plus the scoped selection text.
const FULL_SPLIT_CACHE_LIMIT = 4
const fullSplitCache = new Map<string, TtsSegment[]>()

export function fullSegmentsFor(content: string): TtsSegment[] {
  let segments = fullSplitCache.get(content)
  if (!segments) {
    segments = splitTtsSegments(content)
    if (fullSplitCache.size >= FULL_SPLIT_CACHE_LIMIT) {
      const oldest = fullSplitCache.keys().next()
      if (!oldest.done) fullSplitCache.delete(oldest.value)
    }
    fullSplitCache.set(content, segments)
  }
  return segments
}

export function resolveScopedPlaybackLang(scopedText: string, content: string): string {
  return splitTtsSegments(scopedText)[0]?.lang ?? fullSegmentsFor(content)[0]?.lang ?? 'en'
}

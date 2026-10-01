import { zipSync, strToU8 } from 'fflate'
import { sha256 } from 'js-sha256'
import { mergeBracketBoundaries, shouldUseRangeRows } from './bracket-merge'
import { syntheticRangeAt } from './playback/timing'
import {
  alignSentenceEndsWithWords,
  attachPlaybackBounds,
  createAudioContext,
  decodeAudioBuffer,
  totalAudioDurationSec,
} from './synthesis-cache/audio-bounds'
import { buildIndexHtml } from './synthesis-cache/index-template'
import { synthesisCacheKey } from './tts-cache-key'
import { splitHighlightRanges } from './tts-reference'
import type { SynthesisCacheEntry } from './tts-client'

function shortHash(value: string): string {
  const hex = sha256(value)
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return b64.slice(0, 12)
}

/** 12-char URL-safe filename token (client-safe js-sha256; trims input). */
export function hashForFilename(value: string): string {
  return shortHash(value.trim())
}

function sanitizeVoice(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'segment'
}

function utcStamp(date = new Date()): string {
  const pad = (value: number, len = 2) => String(value).padStart(len, '0')
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

export function zipFilenameForEntries(entries: SynthesisCacheEntry[]): string {
  const stamp = utcStamp()
  if (entries.length === 1) {
    const textHash = hashForFilename(entries[0].text)
    const voiceSlug = sanitizeVoice(entries[0].voiceId || 'unknown-voice')
    return `${textHash}-${voiceSlug}-${stamp}.zip`
  }
  return `synthesis-cache-${stamp}.zip`
}

export function deriveSentenceRowsForExport(
  entry: SynthesisCacheEntry,
  segDuration: number,
  sortedWords: Array<{ at: number; offset: number; text?: string; duration?: number | null }>,
): Array<{ at: number; end_at: number; offset: number; duration: number | null; text: string }> {
  const ranges = splitHighlightRanges(entry.text)
  const boundaries = entry.segment.boundaries ?? []
  const meta = { ranges, boundaries }

  function wordsInRange(start: number, end: number) {
    return sortedWords.filter(w => w.offset >= start && w.offset < end)
  }

  if (shouldUseRangeRows(meta)) {
    return ranges.map(range => {
      const raw = entry.text.slice(range.start, range.end)
      const text = raw.trim() !== '' ? raw.trim() : raw
      const words = wordsInRange(range.start, range.end)
      if (words.length > 0) {
        const at = words[0].at
        const last = words[words.length - 1]
        const nextWord = sortedWords.find(w => w.offset >= range.end)
        const lastEnd =
          last.duration != null
            ? last.at + last.duration
            : (nextWord?.at ??
              entry.segment.spokenEnd ??
              syntheticRangeAt({ start: range.end }, entry.text.length, segDuration))
        const end_at = Math.min(lastEnd, nextWord?.at ?? lastEnd)
        return { at, end_at, offset: range.start, duration: end_at - at, text }
      }
      const at = syntheticRangeAt({ start: range.start }, entry.text.length, segDuration)
      const end_at = syntheticRangeAt({ start: range.end }, entry.text.length, segDuration)
      return { at, end_at, offset: range.start, duration: end_at - at, text }
    })
  }
  if (boundaries.length === 0) {
    if (sortedWords.length > 0) {
      const at = sortedWords[0].at
      const end_at = entry.segment.spokenEnd ?? segDuration
      return [{ at, end_at, offset: 0, duration: end_at - at, text: entry.text }]
    }
    return [{ at: 0, end_at: segDuration, offset: 0, duration: segDuration, text: entry.text }]
  }
  const merged = mergeBracketBoundaries([...boundaries].sort((a, b) => a.at - b.at))
  return merged.map((b, i) => {
    const range = ranges.find(r => b.offset >= r.start && b.offset < r.end) ?? ranges[ranges.length - 1]
    const text = b.text ?? (range ? entry.text.slice(range.start, range.end) : '')
    const nextBoundary = merged[i + 1]
    const rangeEnd = nextBoundary ? nextBoundary.offset : entry.text.length
    const words = wordsInRange(b.offset, rangeEnd)
    if (words.length > 0) {
      const at = words[0].at
      const last = words[words.length - 1]
      const nextWordAt = sortedWords.find(w => w.offset >= rangeEnd)?.at
      const lastEnd =
        last.duration != null
          ? last.at + last.duration
          : (nextWordAt ?? entry.segment.spokenEnd ?? (b.duration != null ? b.at + b.duration : segDuration))
      const cappedEnd = nextWordAt != null ? Math.min(lastEnd, nextWordAt) : lastEnd
      const nextBoundaryAt = merged[i + 1]?.at
      const end_at = nextBoundaryAt != null ? Math.min(cappedEnd, nextBoundaryAt) : cappedEnd
      return { at, end_at, offset: b.offset, duration: end_at - at, text }
    }
    const next = merged[i + 1]
    const end_at = b.duration != null ? b.at + b.duration : (next?.at ?? entry.segment.spokenEnd ?? segDuration)
    return { at: b.at, end_at, offset: b.offset, duration: end_at - b.at, text }
  })
}

function bytesToBase64(bytes: Uint8Array): string {
  let value = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    value += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(value)
}

export async function buildSynthesisCacheZip(entries: SynthesisCacheEntry[]): Promise<Blob> {
  const files: Record<string, Uint8Array> = {}
  const usedNames = new Set<string>()

  function uniqueBase(base: string): string {
    let candidate = base
    let suffix = 1
    while (usedNames.has(candidate)) {
      suffix += 1
      candidate = `${base}-${suffix}`
    }
    usedNames.add(candidate)
    return candidate
  }

  const embeddedEntries: Array<Record<string, unknown>> = []

  const audioContext = createAudioContext()
  try {
    for (const entry of entries) {
      const cacheKey = synthesisCacheKey(entry.text, entry.voiceId)
      const textHash = hashForFilename(entry.text)
      const voiceSlug = sanitizeVoice(entry.voiceId || 'unknown-voice')
      const base = uniqueBase(`${textHash}-${voiceSlug}`)
      const audioName = `${base}.mp3`
      const metaName = `${base}.json`

      const audioBytes = new Uint8Array(await entry.segment.blob.arrayBuffer())
      files[audioName] = audioBytes
      const decodedBuffer = audioContext ? await decodeAudioBuffer(audioContext, audioBytes) : null

      const segDuration =
        entry.segment.spokenEnd != null && entry.segment.spokenStart != null
          ? Math.max(0, entry.segment.spokenEnd - entry.segment.spokenStart)
          : (decodedBuffer?.duration ?? totalAudioDurationSec(audioBytes, entry.segment.spokenEnd))

      const sortedWords = [...(entry.segment.wordBoundaries ?? [])]
        .filter(w => w.text && w.text.trim().length > 0)
        .sort((a, b) => a.at - b.at)
      const sentenceRows = deriveSentenceRowsForExport(entry, segDuration, sortedWords)
      const sentenceRowsWithPlayback = attachPlaybackBounds(
        sentenceRows.map((row, idx) => ({
          index: idx + 1,
          offset: row.offset,
          at: row.at,
          end_at: row.end_at,
          duration: row.duration,
          text: row.text,
          play_at: row.at,
          play_end: row.end_at,
        })),
        decodedBuffer,
        'sentence',
      )

      const sortedWordRows = sortedWords.map((w, idx) => {
        const nextAt = sortedWords[idx + 1]?.at
        const fallbackEnd =
          nextAt ??
          entry.segment.spokenEnd ??
          decodedBuffer?.duration ??
          totalAudioDurationSec(audioBytes, entry.segment.spokenEnd)
        const rawEnd = w.duration != null ? w.at + w.duration : fallbackEnd
        const end_at = nextAt != null ? Math.min(rawEnd, nextAt) : rawEnd
        return { at: w.at, end_at, offset: w.offset, duration: w.duration ?? end_at - w.at, text: w.text ?? '' }
      })

      const wordRows = sortedWords.map((w, idx) => ({
        index: idx + 1,
        offset: w.offset,
        at: w.at,
        duration: w.duration ?? null,
        end_at: sortedWordRows[idx].end_at,
        text: w.text ?? '',
        play_at: w.at,
        play_end: sortedWordRows[idx].end_at,
      }))
      const word_boundaries = attachPlaybackBounds(wordRows, decodedBuffer, 'word')
      const alignedSentenceRows = alignSentenceEndsWithWords(sentenceRowsWithPlayback, word_boundaries)

      const metadata = {
        key: cacheKey,
        text: entry.text,
        voice_id: entry.voiceId,
        doc_id: entry.docId ?? null,
        rate: entry.rate,
        saved_at: entry.savedAt,
        saved_at_iso: new Date(entry.savedAt).toISOString(),
        bytes: entry.bytes,
        etag: entry.segment.etag ?? null,
        spoken_start: entry.segment.spokenStart ?? null,
        spoken_end: entry.segment.spokenEnd ?? null,
        slug: `${textHash}-${voiceSlug}`,
        audio_filename: audioName,
        boundaries: entry.segment.boundaries,
        sentence_boundaries: alignedSentenceRows,
        word_boundaries,
      }
      const metadataJson = JSON.stringify(metadata, null, 2)
      files[metaName] = strToU8(metadataJson)
      // Embedded copy for index.html carries base64 once (per entry) for file:// playback
      // while per-file JSON stays lean (filename only) — avoids 2× duplication.
      const audioBase64 = bytesToBase64(audioBytes)
      embeddedEntries.push({ ...metadata, audio_base64: audioBase64 })
      // Yield between entries so the dialog's pending state can paint while
      // the (synchronous) zip/base64 work for large selections continues.
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  } finally {
    if (audioContext) void audioContext.close().catch(() => {})
  }

  // Escape every "<" so user text containing "<!--" cannot switch the
  // embedded <script type="application/json"> into an HTML comment state.
  const embeddedJson = JSON.stringify(embeddedEntries).replace(/</g, '\\u003c')
  files['index.html'] = buildIndexHtml(embeddedJson)

  const zipped = zipSync(files, { level: 6 })
  return new Blob([zipped as BlobPart], { type: 'application/zip' })
}

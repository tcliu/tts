const MP3_BITRATE = 48_000

// Last-resort estimate assuming edge-tts's fixed audio-24khz-48kbitrate-mono-mp3
// output; only used when spokenStart/spokenEnd and a decoded buffer are both
// unavailable.
export function totalAudioDurationSec(audioBytes: Uint8Array, spokenEnd?: number): number {
  const byteDuration = audioBytes.length / (MP3_BITRATE / 8)
  if (spokenEnd != null && spokenEnd > 0) return Math.max(byteDuration, spokenEnd)
  return byteDuration || 1
}

// Slice refinement constants. Refined bounds only move into genuinely
// silent audio: the silence floor is a fraction of the local speech level,
// so on contiguous CJK syllables (no inter-word gap) the start keeps `at`
// and the end caps at the next row's energy onset instead of drifting into
// its audio.
const ANALYSIS_WINDOW_SEC = 0.008
const START_REFINEMENT_GAP_SEC = 0.012
const WORD_TAIL_SEC = 0.06
const SENTENCE_TAIL_SEC = 0.028
const WORD_START_SKIP_SEC = 0.06
const SENTENCE_START_SKIP_SEC = 0.04
const SILENCE_RATIO = 0.25
const SILENCE_ABS_FLOOR = 0.004
const SPEECH_REF_ABS_MIN = 0.01

export type PlaybackRow = {
  index: number
  offset: number
  at: number
  end_at: number
  duration: number | null
  text: string
  play_at: number
  play_end: number
}

export function createAudioContext(): AudioContext | null {
  const AudioContextCtor =
    globalThis.AudioContext ||
    (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  return AudioContextCtor ? new AudioContextCtor() : null
}

// Decoding works on a suspended context, so one shared context serves the
// whole export; the caller closes it when done.
export function decodeAudioBuffer(ctx: AudioContext, audioBytes: Uint8Array): Promise<AudioBuffer | null> {
  const arrayBuffer = audioBytes.slice().buffer
  return ctx.decodeAudioData(arrayBuffer).catch(error => {
    console.warn('synthesis-cache-export: failed to decode segment audio', error)
    return null
  })
}

function windowRms(channel: Float32Array, start: number, end: number): number {
  let total = 0
  const count = Math.max(0, end - start)
  if (!count) return 0
  for (let i = start; i < end; i += 1) {
    const sample = channel[i] ?? 0
    total += sample * sample
  }
  return Math.sqrt(total / count)
}

function cutCandidates(
  buffer: AudioBuffer,
  boundaryAt: number,
  analysisEnd: number,
): Array<{ center: number; energy: number }> {
  const channel = buffer.getChannelData(0)
  const duration = buffer.duration || 0
  const sampleRate = buffer.sampleRate || 24_000
  const windowSize = Math.max(64, Math.round(sampleRate * ANALYSIS_WINDOW_SEC))
  const stepSize = Math.max(16, Math.round(windowSize / 4))
  const startSample = Math.max(0, Math.floor(boundaryAt * sampleRate))
  const endSample = Math.min(channel.length, Math.ceil(Math.min(duration, analysisEnd) * sampleRate))
  if (endSample <= startSample) return []
  const out: Array<{ center: number; energy: number }> = []
  for (let sample = startSample; sample < endSample; sample += stepSize) {
    const windowEnd = Math.min(channel.length, sample + windowSize)
    const energy = windowRms(channel, sample, windowEnd)
    out.push({ center: sample + Math.floor(windowSize / 2), energy })
  }
  return out
}

// Local speech level of a row's own span, floored so a quiet span still
// yields a usable reference for the silence floor.
function speechLevel(buffer: AudioBuffer, at: number, end: number): number {
  const channel = buffer.getChannelData(0)
  const sampleRate = buffer.sampleRate || 24_000
  const start = Math.max(0, Math.floor(at * sampleRate))
  const stop = Math.min(channel.length, Math.ceil(Math.max(at, end) * sampleRate))
  return Math.max(SPEECH_REF_ABS_MIN, windowRms(channel, start, stop))
}

function silenceFloor(ref: number, nextRef?: number): number {
  const base = nextRef != null ? Math.min(ref, nextRef) : ref
  return Math.max(SILENCE_ABS_FLOOR, base * SILENCE_RATIO)
}

// First sample where energy rises above the silence floor, or null when the
// whole window is silent. Unlike a relative "quietest window" search this
// can fail, which is what keeps cuts out of speech.
function findOnset(buffer: AudioBuffer, fromSec: number, toSec: number, floor: number): number | null {
  const sampleRate = buffer.sampleRate || 24_000
  const windowSize = Math.max(64, Math.round(sampleRate * ANALYSIS_WINDOW_SEC))
  for (const candidate of cutCandidates(buffer, fromSec, toSec)) {
    if (candidate.energy > floor) {
      return Math.max(fromSec, (candidate.center - Math.floor(windowSize / 2)) / sampleRate)
    }
  }
  return null
}

function resolveStart(
  buffer: AudioBuffer,
  kind: 'sentence' | 'word',
  at: number,
  prevEnd: number | null,
  ref: number,
): number {
  const duration = buffer.duration || 0
  const start = Math.max(0, Math.min(at, duration))
  if (prevEnd == null) return start
  if (at - prevEnd > START_REFINEMENT_GAP_SEC) return start
  // Contiguous rows: skip leading silence only (this row's own energy
  // onset). Never advance into audible audio — that would clip the onset.
  const skip = kind === 'word' ? WORD_START_SKIP_SEC : SENTENCE_START_SKIP_SEC
  const onset = findOnset(buffer, start, Math.min(duration, start + skip), silenceFloor(ref))
  return onset != null ? Math.min(onset, start + skip) : start
}

function resolveEnd(
  buffer: AudioBuffer,
  kind: 'sentence' | 'word',
  end: number,
  nextAt: number | null,
  ref: number,
  nextRef?: number,
): number {
  const duration = buffer.duration || 0
  const baseEnd = Math.max(0, Math.min(end, duration))
  const tail = kind === 'word' ? WORD_TAIL_SEC : SENTENCE_TAIL_SEC
  const tailLimit = Math.min(duration, baseEnd + tail)
  if (nextAt == null) return tailLimit
  // Extend only through silent tail and stop at the next row's energy
  // onset so the slice never contains the next word/sentence's audio.
  const onset = findOnset(buffer, baseEnd, tailLimit, silenceFloor(ref, nextRef))
  return onset != null ? Math.max(baseEnd, Math.min(onset, tailLimit)) : tailLimit
}

export function attachPlaybackBounds(
  rows: PlaybackRow[],
  buffer: AudioBuffer | null,
  kind: 'sentence' | 'word',
): PlaybackRow[] {
  if (!buffer) {
    return rows.map((row, idx) => ({
      ...row,
      play_at: row.at,
      play_end: idx < rows.length - 1 ? (rows[idx + 1].at ?? row.end_at) : row.end_at,
    }))
  }
  const refs = rows.map(row => speechLevel(buffer, row.at, row.end_at))
  return rows.map((row, idx) => {
    const prevEnd = idx > 0 ? rows[idx - 1].end_at : null
    const nextAt = idx < rows.length - 1 ? rows[idx + 1].at : null
    const playAt = resolveStart(buffer, kind, row.at, prevEnd, refs[idx])
    const playEnd = Math.max(
      playAt,
      resolveEnd(buffer, kind, row.end_at, nextAt, refs[idx], idx + 1 < rows.length ? refs[idx + 1] : undefined),
    )
    return { ...row, play_at: playAt, play_end: playEnd }
  })
}

export function alignSentenceEndsWithWords(sentences: PlaybackRow[], words: PlaybackRow[]): PlaybackRow[] {
  return sentences.map(sentence => {
    const lastWord = [...words]
      .reverse()
      .find(word => word.at >= sentence.at && Math.abs(word.end_at - sentence.end_at) < 1e-6)
    if (!lastWord) return sentence
    return { ...sentence, play_end: Math.max(sentence.play_at, lastWord.play_end) }
  })
}

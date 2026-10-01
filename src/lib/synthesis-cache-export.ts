import { zipSync, strToU8 } from 'fflate'
import { sha256 } from 'js-sha256'
import { mergeBracketBoundaries, shouldUseRangeRows } from './bracket-merge'
import { syntheticRangeAt } from './playback/timing'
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

const MP3_BITRATE = 48_000

// Last-resort estimate assuming edge-tts's fixed audio-24khz-48kbitrate-mono-mp3
// output; only used when spokenStart/spokenEnd and a decoded buffer are both
// unavailable.
function totalAudioDurationSec(audioBytes: Uint8Array, spokenEnd?: number): number {
  const byteDuration = audioBytes.length / (MP3_BITRATE / 8)
  if (spokenEnd != null && spokenEnd > 0) return Math.max(byteDuration, spokenEnd)
  return byteDuration || 1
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

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function bytesToBase64(bytes: Uint8Array): string {
  let value = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    value += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(value)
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
function decodeAudioBuffer(ctx: AudioContext, audioBytes: Uint8Array): Promise<AudioBuffer | null> {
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

function alignSentenceEndsWithWords(sentences: PlaybackRow[], words: PlaybackRow[]): PlaybackRow[] {
  return sentences.map(sentence => {
    const lastWord = [...words]
      .reverse()
      .find(word => word.at >= sentence.at && Math.abs(word.end_at - sentence.end_at) < 1e-6)
    if (!lastWord) return sentence
    return { ...sentence, play_end: Math.max(sentence.play_at, lastWord.play_end) }
  })
}

function buildIndexHtml(embeddedMetadata: string): Uint8Array {
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Synthesis Cache Export</title>
<style>
  :root{color-scheme:dark light}
  body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;background:#0f172a;color:#e2e8f0}
  h1{font-size:1.25rem}
  .entry{border:1px solid #334155;border-radius:12px;padding:1rem;margin:1rem 0;background:#1e293b}
  .segment-text{margin:.5rem 0;padding:.5rem .75rem;border-left:3px solid #38bdf8;background:#0f172a;border-radius:4px;white-space:pre-wrap;word-break:break-word}
  .audio-row{display:flex;align-items:center;gap:.75rem;margin:.5rem 0}
  .audio-row audio{flex:1;min-width:0}
  .muted{color:#94a3b8;font-size:.85em}
  .sentences,.words{list-style:none;padding:0;margin:.25rem 0;display:flex;flex-wrap:wrap;gap:.35rem}
  .sentences li,.words li{border:1px solid #334155;border-radius:8px;padding:.25rem .4rem;background:#0f172a;display:flex;gap:.35rem;align-items:center}
  .sentences li{flex:1 1 280px}
  .loading,.error{border:1px solid #334155;border-radius:12px;padding:1rem;background:#1e293b}
  .error{border-color:#b91c1c;color:#fecaca}
  button{cursor:pointer;border:1px solid #475569;background:#334155;color:#e2e8f0;border-radius:6px;padding:.15rem .4rem}
  button.playing{background:#0ea5e9;border-color:#0ea5e9}
  .idx{color:#94a3b8;font-size:.8em}
  .text{white-space:pre-wrap;word-break:break-word}
  a{color:#38bdf8}
</style>
<h1>Synthesis Cache</h1>
<p class="muted">Click ▶ on any sentence or word to play exactly its metadata time span from the exported segment audio (<code>at → end_at</code>). Segments load from the JSON files in this folder.</p>
<div id="status" class="loading">Loading export data...</div>
<div id="entries"></div>
<script id="embedded-metadata" type="application/json">${embeddedMetadata}</script>
<script>
(function(){
  var metadataByEntry = [];
  var audios = [];
  var statusEl = document.getElementById('status');
  var entriesEl = document.getElementById('entries');
  let audioCtx = null;
  let decodedBuffers = {};
  let currentSource = null;
  let currentBtn = null;
  let playGeneration = 0;

  function getCtx(){
    if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  function escapeHtml(value){
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setStatus(text, isError){
    if(!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = isError ? 'error' : 'loading';
  }

  function clearStatus(){
    if(statusEl) statusEl.remove();
    statusEl = null;
  }

  function clearPlaying(){
    if(currentBtn) currentBtn.classList.remove('playing');
    currentBtn = null;
  }
  function stopActive(){
    playGeneration++;
    if(currentSource){ try{ currentSource.stop(); }catch(_e){} currentSource = null; }
    clearPlaying();
  }

  function base64ToBytes(value){
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for(var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function ensureBuffer(entryIdx){
    if(decodedBuffers[entryIdx]) return decodedBuffers[entryIdx];
    var entry = metadataByEntry[entryIdx];
    if(!entry || !entry.audio_base64) throw new Error('missing audio');
    var bytes = base64ToBytes(entry.audio_base64);
    var ctx = getCtx();
    var decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
    decodedBuffers[entryIdx] = decoded;
    return decoded;
  }

  function renderEntry(entry, idx){
    return '<section class="entry" data-entry="' + idx + '">' +
      '<h2>Segment ' + (idx + 1) + ' · <code>' + escapeHtml(entry.slug) + '</code> <span class="muted">' + escapeHtml(entry.voice_id) + '</span></h2>' +
      '<blockquote class="segment-text">' + escapeHtml(entry.text) + '</blockquote>' +
      '<div class="audio-row"><span class="label">Full</span><audio controls preload="none" src="' + encodeURI(entry.audio_filename) + '"></audio><a download href="' + encodeURI(entry.audio_filename) + '">Download</a></div>' +
      '<div class="breakdown">' +
      '<h3>Sentences (' + entry.sentence_boundaries.length + ')</h3>' +
      '<ul class="sentences">' + entry.sentence_boundaries.map(function(s, si){
        return '<li><button data-entry="' + idx + '" data-kind="sentence" data-idx="' + si + '" data-play-at="' + (s.play_at ?? s.at) + '" data-play-end="' + (s.play_end ?? s.end_at) + '">▶</button> <span class="idx">S' + (si + 1) + '</span> <span class="text">' + escapeHtml(s.text) + '</span></li>';
      }).join('') + '</ul>' +
      '<h3>Words (' + entry.word_boundaries.length + ')</h3>' +
      '<ul class="words">' + entry.word_boundaries.map(function(w, wi){
        return '<li><button data-entry="' + idx + '" data-kind="word" data-idx="' + wi + '" data-play-at="' + (w.play_at ?? w.at) + '" data-play-end="' + (w.play_end ?? w.end_at) + '">▶</button> <span class="idx">W' + (wi + 1) + '</span> <span class="text">' + escapeHtml(w.text) + '</span></li>';
      }).join('') + '</ul>' +
      '</div></section>';
  }

  async function init(){
    try{
      var embedded = document.getElementById('embedded-metadata');
      var parsed = JSON.parse((embedded && embedded.textContent) || 'null');
      metadataByEntry = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
      if(metadataByEntry.length === 0){
        setStatus('No exported segment metadata.', false);
        return;
      }
      entriesEl.innerHTML = metadataByEntry.map(function(entry, idx){ return renderEntry(entry, idx); }).join('');
      audios = Array.from(document.querySelectorAll('.entry audio'));
      audios.forEach(function(a){ a.preload = 'auto'; try{ a.load(); }catch(_e){} });
      document.querySelector('h1').textContent = 'Synthesis Cache — ' + metadataByEntry.length + ' segment(s)';
      clearStatus();
    }catch(error){
      console.error(error);
      setStatus('Failed to load embedded segment metadata.', true);
    }
  }

  async function playSlice(entryIdx, playAt, playEnd, btn){
    if(currentBtn === btn){ stopActive(); return; }
    stopActive();
    const generation = playGeneration;
    audios.forEach(function(a){ try{ a.pause(); }catch(_e){} });
    currentBtn = btn;
    btn.classList.add('playing');
    var ctx = getCtx();
    if(ctx.state === 'suspended') await ctx.resume().catch(function(){});
    var buf;
    try{
      buf = await ensureBuffer(entryIdx);
    }catch(_e){
      clearPlaying();
      return;
    }
    if(generation !== playGeneration || currentBtn !== btn) return;
    var clampedAt = Math.max(0, Math.min(playAt, buf.duration - 0.01));
    var clampedDur = Math.min(Math.max(0, playEnd - clampedAt), Math.max(0, buf.duration - clampedAt));
    if(clampedDur <= 0.005){ clearPlaying(); return; }
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var gain = ctx.createGain();
    gain.gain.value = 1;
    src.connect(gain).connect(ctx.destination);
    currentSource = src;
    src.onended = function(){ if(currentSource === src){ clearPlaying(); currentSource = null; } };
    var startTime = ctx.currentTime + 0.015;
    var fade = 0.01;
    if(clampedDur > fade*2){
      gain.gain.setValueAtTime(1, startTime);
      gain.gain.linearRampToValueAtTime(1, startTime + clampedDur - fade);
      gain.gain.linearRampToValueAtTime(0, startTime + clampedDur);
    }
    try{ src.start(startTime, clampedAt, clampedDur); }catch(_e){ clearPlaying(); currentSource=null; }
  }

  document.addEventListener('click', function(e){
    var btn = e.target.closest('button[data-play-at]');
    if(!btn) return;
    var entryIdx = parseInt(btn.getAttribute('data-entry'),10);
    var at = parseFloat(btn.getAttribute('data-play-at'));
    var end = parseFloat(btn.getAttribute('data-play-end'));
    playSlice(entryIdx, at, end, btn);
  });
  document.addEventListener('click', function unlock(){ try{ getCtx().resume(); }catch(_e){} document.removeEventListener('click', unlock); }, {once:true});
  document.addEventListener('touchend', function unlock2(){ try{ getCtx().resume(); }catch(_e){} document.removeEventListener('touchend', unlock2); }, {once:true});
  document.addEventListener('play', function(e){
    if(e.target && e.target.tagName === 'AUDIO' && currentSource){
      try{ currentSource.stop(); }catch(_e){}
      currentSource = null;
      clearPlaying();
    }
  }, true);
  init();
})();
<\/script>
</html>`
  return strToU8(html)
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

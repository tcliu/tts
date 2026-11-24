import { randomUUID } from 'node:crypto'
import { connectTtsSocket } from './tts-socket'
import { parseEdgeMetadata, type TtsBoundary } from '#lib/tts-reference.js'
import { getEdgeTtsTimeoutMs } from './admin-properties'
import { generateMuid, generateSecMsGecToken } from './edge-drm'

const UTF8 = new TextDecoder()
const AUDIO_PATH_BYTES = new TextEncoder().encode('Path:audio\r\n')

// Locate a byte sequence without Node's `Buffer` helpers, so the Cloudflare
// worker build (which has no Node buffer search) shares this path.
function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer
    }
    return i
  }
  return -1
}

const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const EDGE_CHROMIUM = '143.0.3650.75'
const EDGE_GEC_VERSION = `2-${EDGE_CHROMIUM}`
const DEFAULT_SYNTHESIS_TIMEOUT_MS = 30_000
const EDGE_BASE_HEADERS = {
  'Accept-Encoding': 'gzip, deflate, br, zstd',
  'Accept-Language': 'en-US,en;q=0.9',
}

function synthesisTimeoutMs(): number {
  try {
    return getEdgeTtsTimeoutMs()
  } catch {
    return DEFAULT_SYNTHESIS_TIMEOUT_MS
  }
}
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

import { normalizeForChineseVoice } from './zh-variant'
export { ZH_VARIANT_PAIRS, normalizeForChineseVoice } from './zh-variant'

const EDGE_VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-.+Neural$/

export async function synthesizeEdgeTts(
  text: string,
  edgeVoice: string,
  rate = 1,
): Promise<{
  audio: Uint8Array
  boundaries: TtsBoundary[]
  wordBoundaries: TtsBoundary[]
  spokenStart?: number
  spokenEnd?: number
}> {
  if (!EDGE_VOICE_RE.test(edgeVoice)) throw new Error('Unknown voice')
  const ratePercent = `${Math.round((rate - 1) * 100)}%`
  // zh voice lexicons lack Japanese-exclusive kanji variants; synthesize the
  // normalized text so nothing is skipped. The transform never changes length,
  // so indexes into spokenText are also indexes into text.
  const spokenText = edgeVoice.startsWith('zh') ? normalizeForChineseVoice(text) : text
  const url =
    'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1' +
    `?TrustedClientToken=${EDGE_TOKEN}&Sec-MS-GEC=${generateSecMsGecToken()}&Sec-MS-GEC-Version=${EDGE_GEC_VERSION}` +
    `&ConnectionId=${randomUUID().replaceAll('-', '')}`

  const socket = connectTtsSocket(url, {
    ...EDGE_BASE_HEADERS,
    'User-Agent': USER_AGENT,
    Pragma: 'no-cache',
    'Cache-Control': 'no-cache',
    Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
    Cookie: `muid=${generateMuid()};`,
  })

  return new Promise<{
    audio: Uint8Array
    boundaries: TtsBoundary[]
    wordBoundaries: TtsBoundary[]
    spokenStart?: number
    spokenEnd?: number
  }>((resolve, reject) => {
    const audioChunks: Uint8Array[] = []
    const boundaries: TtsBoundary[] = []
    const wordBoundaries: TtsBoundary[] = []
    let wordCursor = 0
    let sentenceCursor = 0
    let wordSpanStart: number | undefined
    let wordSpanEnd: number | undefined
    let closed = false

    const timeout = setTimeout(() => {
      if (closed) return
      closed = true
      socket.terminate()
      reject(new Error('Edge TTS synthesis timed out'))
    }, synthesisTimeoutMs())

    const settle = (fn: () => void) => {
      clearTimeout(timeout)
      fn()
    }

    socket.onMessage(data => {
      const buffer = data
      const str = UTF8.decode(buffer)

      if (str.includes('audio.metadata')) {
        for (const event of parseEdgeMetadata(str)) {
          if (event.type === 'WordBoundary') {
            const at = event.offset * 1e-7
            const dur = (event.duration ?? 0) * 1e-7
            if (wordSpanStart == null || at < wordSpanStart) wordSpanStart = at
            if (wordSpanEnd == null || at + dur > wordSpanEnd) wordSpanEnd = at + dur
            if (event.text) {
              let index = spokenText.indexOf(event.text, wordCursor)
              if (index < 0) index = spokenText.indexOf(event.text)
              if (index >= 0) {
                wordCursor = index + event.text.length
                wordBoundaries.push({
                  offset: index,
                  at,
                  duration: event.duration != null ? event.duration * 1e-7 : undefined,
                  text: text.slice(index, index + event.text.length),
                })
              }
            }
            continue
          }
          if (event.type !== 'SentenceBoundary') continue
          if (!event.text) continue
          let index = spokenText.indexOf(event.text, sentenceCursor)
          if (index < 0) index = spokenText.indexOf(event.text)
          if (index < 0) continue
          sentenceCursor = index + event.text.length
          boundaries.push({
            offset: index,
            at: event.offset * 1e-7,
            duration: event.duration != null ? event.duration * 1e-7 : undefined,
            text: text.slice(index, index + event.text.length),
          })
        }
        return
      }

      const audioIndex = indexOfBytes(buffer, AUDIO_PATH_BYTES)
      if (audioIndex >= 0) {
        audioChunks.push(buffer.subarray(audioIndex + AUDIO_PATH_BYTES.length))
        return
      }

      if (str.includes('turn.end')) {
        closed = true
        socket.close()
        const totalLength = audioChunks.reduce((sum, chunk) => sum + chunk.length, 0)
        const output = new Uint8Array(totalLength)
        let offset = 0
        for (const chunk of audioChunks) {
          output.set(chunk, offset)
          offset += chunk.length
        }
        boundaries.sort((a, b) => a.at - b.at)
        wordBoundaries.sort((a, b) => a.at - b.at)
        const spokenStart = wordSpanStart ?? boundaries[0]?.at
        const lastBoundary = boundaries.length > 0 ? boundaries[boundaries.length - 1] : undefined
        const spokenEnd =
          wordSpanEnd ?? (lastBoundary ? (lastBoundary.at ?? 0) + (lastBoundary.duration ?? 0) : undefined)
        settle(() => resolve({ audio: output, boundaries, wordBoundaries, spokenStart, spokenEnd }))
      }
    })

    socket.onError(error => {
      if (!closed) {
        closed = true
        settle(() => reject(new Error(error.message || 'Edge WebSocket error')))
      }
    })

    // Any close that did not go through turn.end is abnormal for this flow;
    // reject so callers never wait on a pending promise.
    socket.onClose(code => {
      if (!closed) {
        closed = true
        settle(() => reject(new Error(`Edge WebSocket closed unexpectedly (code ${code})`)))
      }
    })

    socket.onOpen(() => {
      const config = JSON.stringify({
        context: {
          synthesis: {
            audio: {
              metadataoptions: { sentenceBoundaryEnabled: true, wordBoundaryEnabled: true },
              outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
            },
          },
        },
      })

      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
        `<voice name='${escapeXml(edgeVoice)}'><prosody pitch='+0Hz' rate='${ratePercent}' volume='+0%'>` +
        `${escapeXml(spokenText)}</prosody></voice></speak>`

      try {
        socket.send(
          `X-Timestamp:${new Date().toString()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${config}`,
        )
        socket.send(
          `X-RequestId:${randomUUID().replaceAll('-', '')}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${new Date().toISOString()}\r\nPath:ssml\r\n\r\n${ssml}`,
        )
      } catch (error) {
        if (!closed) {
          closed = true
          settle(() => reject(error instanceof Error ? error : new Error('Edge WebSocket send failed')))
        }
      }
    })
  })
}

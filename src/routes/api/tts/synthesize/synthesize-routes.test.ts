import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetRateLimit } from '#lib/server/rate-limit.js'

vi.mock('#lib/server/edge-tts.js', () => ({
  synthesizeEdgeTts: vi.fn(async (text: string) => ({
    audio: new Uint8Array([1, 2, 3]),
    boundaries: [{ offset: 0, at: 0, text }],
    wordBoundaries: [],
    spokenStart: 0,
    spokenEnd: 1,
  })),
}))

import { setCachedSynthesis, synthesisCacheKey, type CachedSynthesis } from '#lib/server/tts-cache.js'
import { getCachedSynthesis } from '#lib/server/tts-cache.js'
import { synthesizeEdgeTts } from '#lib/server/edge-tts.js'
import { createRouteEvent, jsonBody, routeHandler } from '../../../../test/route-event'
import { POST as synthesizeRoute } from './+server'

const POST = routeHandler(synthesizeRoute)

interface ErrorBody {
  error: string
  max_length?: number
}

const VOICE = 'en-US-AriaNeural'
const savedEnv = new Map<string, string | undefined>()
let cacheDir = ''

function setEnv(key: string, value: string | undefined) {
  if (!savedEnv.has(key)) savedEnv.set(key, process.env[key])
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

beforeEach(async () => {
  cacheDir = await mkdtemp(path.join(tmpdir(), 'synthesize-routes-'))
  setEnv('TTS_CACHE_DIR', cacheDir)
  setEnv('TTS_PROPERTIES_FILE', path.join(cacheDir, 'admin-properties.json'))
  setEnv('TTS_RATE_LIMIT_MAX', undefined)
  setEnv('TTS_MAX_TEXT_LENGTH', undefined)
  resetRateLimit()
  vi.mocked(synthesizeEdgeTts).mockClear()
})

afterEach(async () => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  savedEnv.clear()
  resetRateLimit()
  await rm(cacheDir, { recursive: true, force: true })
})

function synthesize(body: unknown, clientAddress = '203.0.113.70', headers: Record<string, string> = {}) {
  return POST(
    createRouteEvent({
      method: 'POST',
      path: '/api/tts/synthesize',
      clientAddress,
      headers,
      body,
    }).event,
  )
}

describe('POST /api/tts/synthesize validation', () => {
  it('rejects a body that is not JSON', async () => {
    const response = await synthesize('not-json')

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'invalid_request' })
  })

  it('requires non-empty text', async () => {
    const response = await synthesize({ text: '   ', voice: VOICE, rate: 1 })

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'text_required' })
  })

  it('caps the text length at the configured property', async () => {
    process.env.TTS_MAX_TEXT_LENGTH = '5'
    const response = await synthesize({ text: 'too long', voice: VOICE, rate: 1 })

    expect(response.status).toBe(413)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'text_too_long', max_length: 5 })
  })

  it('requires a voice', async () => {
    const response = await synthesize({ text: 'hello', rate: 1 })

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'voice_required' })
  })

  it('whitelists the voice against the reference list', async () => {
    const response = await synthesize({ text: 'hello', voice: 'xx-XX-NopeNeural', rate: 1 })

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'unknown_voice' })
  })

  it('rejects a rate outside the supported speeds', async () => {
    const response = await synthesize({ text: 'hello', voice: VOICE, rate: 99 })

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'invalid_rate' })
  })
})

describe('POST /api/tts/synthesize caching and throttling', () => {
  it('serves a cached segment without synthesizing', async () => {
    const key = synthesisCacheKey('hello', VOICE, 1)
    const cached: CachedSynthesis = {
      audio: Buffer.from([9, 8, 7]).toString('base64'),
      boundaries: [],
      wordBoundaries: [],
      spokenStart: 0,
      spokenEnd: 1,
      text: 'hello',
      voice: VOICE,
    }
    const etag = await setCachedSynthesis(key, cached)

    const response = await synthesize({ text: 'hello', voice: VOICE, rate: 1 })

    expect(response.status).toBe(200)
    expect(response.headers.get('etag')).toBe(etag)
    expect((await jsonBody<{ audio: string }>(response)).audio).toBe(cached.audio)
    expect(synthesizeEdgeTts).not.toHaveBeenCalled()
    expect(await getCachedSynthesis(key)).not.toBeNull()
  })

  it('answers 304 for a matching If-None-Match', async () => {
    const key = synthesisCacheKey('hello', VOICE, 1)
    const etag = await setCachedSynthesis(key, {
      audio: Buffer.from([1]).toString('base64'),
      boundaries: [],
      wordBoundaries: [],
      spokenStart: 0,
      spokenEnd: 1,
      text: 'hello',
      voice: VOICE,
    })

    const response = await synthesize({ text: 'hello', voice: VOICE, rate: 1 }, '203.0.113.71', {
      'if-none-match': etag,
    })

    expect(response.status).toBe(304)
    expect(await response.text()).toBe('')
  })

  it('throttles uncached requests once the configured maximum is reached', async () => {
    process.env.TTS_RATE_LIMIT_MAX = '1'

    expect((await synthesize({ text: 'first', voice: VOICE, rate: 1 }, '203.0.113.72')).status).toBe(200)
    const limited = await synthesize({ text: 'second', voice: VOICE, rate: 1 }, '203.0.113.72')

    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
    expect(await jsonBody<ErrorBody>(limited)).toEqual({ error: 'rate_limited' })
  })

  it('keeps cache hits exempt from the rate limit', async () => {
    process.env.TTS_RATE_LIMIT_MAX = '1'
    await setCachedSynthesis(synthesisCacheKey('cached', VOICE, 1), {
      audio: Buffer.from([2]).toString('base64'),
      boundaries: [],
      wordBoundaries: [],
      spokenStart: 0,
      spokenEnd: 1,
      text: 'cached',
      voice: VOICE,
    })

    expect((await synthesize({ text: 'cached', voice: VOICE, rate: 1 }, '203.0.113.73')).status).toBe(200)
    expect((await synthesize({ text: 'cached', voice: VOICE, rate: 1 }, '203.0.113.73')).status).toBe(200)
  })
})

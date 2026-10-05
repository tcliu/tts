import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearServerCache,
  deleteServerCacheEntries,
  getCachedSynthesis,
  listServerCacheEntries,
  loadServerCacheOverview,
  pruneCache,
  setCachedSynthesis,
  synthesisCacheKey,
  synthesisEtag,
  matchesIfNoneMatch,
} from './tts-cache'

let cacheRoot: string
let logged: string[]

beforeEach(async () => {
  cacheRoot = await mkdtemp(path.join(tmpdir(), 'tts-cache-'))
  process.env.TTS_CACHE_DIR = cacheRoot
  logged = []
  vi.spyOn(console, 'log').mockImplementation(line => {
    logged.push(String(line))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.TTS_CACHE_TTL_MS
  delete process.env.TTS_CACHE_MAX_ENTRIES
  delete process.env.TTS_CACHE_MAX_BYTES
})

afterAll(async () => {
  delete process.env.TTS_CACHE_DIR
  await rm(cacheRoot, { recursive: true, force: true })
})

const DAY_MS = 24 * 60 * 60 * 1000

async function writeEnvelope(name: string, savedAt: number, value: Record<string, unknown> = { audio: 'QUJD' }) {
  await writeFile(path.join(cacheRoot, `${name}.json`), JSON.stringify({ savedAt, value }), 'utf-8')
}

describe('tts-cache', () => {
  it('round-trips a synthesis payload by key', async () => {
    const key = synthesisCacheKey('Hello', 'en-US-AriaNeural', 1)
    const value = { audio: 'QUJD', boundaries: [{ offset: 0, at: 0.1 }] }
    expect(await getCachedSynthesis(key)).toBeNull()
    await setCachedSynthesis(key, value)
    const result = await getCachedSynthesis(key)
    expect(result?.value).toEqual(value)
    expect(result?.etag).toBe(synthesisEtag(value))
  })

  it('uses the same server cache key across playback rates', () => {
    expect(synthesisCacheKey('Hello', 'en-US-AriaNeural', 1)).toBe(synthesisCacheKey('Hello', 'en-US-AriaNeural', 3))
  })

  it('returns the computed etag from setCachedSynthesis so callers avoid rehashing', async () => {
    const key = synthesisCacheKey('Hello', 'en-US-AriaNeural', 1)
    const value = { audio: 'QUJD', boundaries: [{ offset: 0, at: 0.1 }] }
    await expect(setCachedSynthesis(key, value)).resolves.toBe(synthesisEtag(value))
  })

  it('derives stable etags for identical content and distinct ones for changed content', () => {
    const value = { audio: 'QUJD', boundaries: [{ offset: 0, at: 0.1 }] }
    expect(synthesisEtag(value)).toBe(synthesisEtag({ ...value }))
    // Optional fields normalize to their defaults on both sides.
    expect(synthesisEtag(value)).toBe(
      synthesisEtag({ ...value, wordBoundaries: [], spokenStart: undefined, spokenEnd: undefined }),
    )
    expect(synthesisEtag(value)).not.toBe(synthesisEtag({ ...value, audio: 'RFlY' }))
    expect(synthesisEtag(value)).not.toBe(synthesisEtag({ ...value, boundaries: [{ offset: 0, at: 0.2 }] }))
  })

  it('serves legacy envelopes written before etags existed with a derived etag', async () => {
    const value = { audio: 'QUJD', boundaries: [{ offset: 0, at: 0.1 }] }
    await writeFile(path.join(cacheRoot, 'legacy.json'), JSON.stringify({ savedAt: Date.now(), value }), 'utf-8')
    const result = await getCachedSynthesis('legacy')
    expect(result?.value).toEqual(value)
    expect(result?.etag).toBe(synthesisEtag(value))
    expect(logged).toEqual([])
  })

  it('matches If-None-Match values tolerantly per RFC 7232', () => {
    const etag = 'abc123'
    expect(matchesIfNoneMatch(etag, etag)).toBe(true)
    expect(matchesIfNoneMatch(`"${etag}"`, etag)).toBe(true)
    expect(matchesIfNoneMatch(`W/"${etag}"`, etag)).toBe(true)
    expect(matchesIfNoneMatch(`"other", ${etag}`, etag)).toBe(true)
    expect(matchesIfNoneMatch('*', etag)).toBe(true)
    expect(matchesIfNoneMatch('*', 'anything')).toBe(true)
    expect(matchesIfNoneMatch('"other"', etag)).toBe(false)
    expect(matchesIfNoneMatch('', etag)).toBe(false)
  })

  it('returns null for unknown keys and malformed files, logging only the malformed read', async () => {
    expect(await getCachedSynthesis(synthesisCacheKey('Missing', 'v', 1))).toBeNull()
    expect(logged).toEqual([])
    const { writeFile, mkdir } = await import('node:fs/promises')
    await mkdir(cacheRoot, { recursive: true })
    await writeFile(path.join(cacheRoot, 'broken.json'), 'not json', 'utf-8')
    expect(await getCachedSynthesis('broken')).toBeNull()
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatch(/WARN ip=unknown action=tts_cache_read_error key="broken" error=/)
  })

  it('lists unexpired entries newest-first and reports all files in the overview stats', async () => {
    const now = Date.now()
    await writeEnvelope('old', now - 8 * DAY_MS, { audio: 'QUJD', text: 'old' })
    await writeEnvelope('mid', now - 1000, { audio: 'QUJD', text: 'mid' })
    await writeEnvelope('new', now, { audio: 'QUJD', text: 'new' })

    const entries = await listServerCacheEntries()
    expect(entries.map(e => e.key)).toEqual(['new', 'mid'])
    expect(entries[0]).toMatchObject({ text: 'new' })

    const overview = await loadServerCacheOverview()
    expect(overview.entries.map(e => e.key)).toEqual(['new', 'mid'])
    // Stats cover every file, including the expired one the visible list hides.
    expect(overview.stats.entries).toBe(3)
    expect(overview.stats.bytes).toBeGreaterThan(0)
  })

  it('prunes expired entries and logs the result', async () => {
    const now = Date.now()
    await writeEnvelope('expired', now - 8 * DAY_MS)
    await writeEnvelope('fresh', now)

    await pruneCache()

    const remaining = (await listServerCacheEntries()).map(e => e.key)
    expect(remaining).toEqual(['fresh'])
    expect(logged.join('\n')).toContain('INFO ip=unknown action=tts_cache_pruned')
  })

  it('evicts the oldest entries past the configured maximum', async () => {
    process.env.TTS_CACHE_MAX_ENTRIES = '1'
    const now = Date.now()
    await writeEnvelope('oldest', now - 2000)
    await writeEnvelope('middle', now - 1000)
    await writeEnvelope('newest', now)

    await pruneCache()

    expect((await listServerCacheEntries()).map(e => e.key)).toEqual(['newest'])
  })

  it('deletes only safe cache keys and skips traversal attempts', async () => {
    await writeEnvelope('safe_key', Date.now())
    expect(await deleteServerCacheEntries(['../escape', 'a/b', 'safe_key'])).toEqual({ deleted: 1 })
    expect(await getCachedSynthesis('safe_key')).toBeNull()
    expect(await getCachedSynthesis('../escape')).toBeNull()
  })

  it('clears every cache entry', async () => {
    await writeEnvelope('one', Date.now())
    await writeEnvelope('two', Date.now())
    expect(await clearServerCache()).toEqual({ deleted: 2 })
    expect(await listServerCacheEntries()).toEqual([])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MAX_REQUESTS,
  RETRY_AFTER_S,
  WINDOW_MS,
  isRateLimited,
  maxRequests,
  resetRateLimit,
} from './rate-limit'

let savedPropertiesFile: string | undefined

describe('rate-limit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    // Point the managed-properties reader at a missing file so the compiled
    // default is used regardless of any local .data file.
    savedPropertiesFile = process.env.TTS_PROPERTIES_FILE
    process.env.TTS_PROPERTIES_FILE = '/tmp/tts-rate-limit-test-does-not-exist.json'
    resetRateLimit()
  })

  afterEach(() => {
    vi.useRealTimers()
    if (savedPropertiesFile === undefined) {
      delete process.env.TTS_PROPERTIES_FILE
    } else {
      process.env.TTS_PROPERTIES_FILE = savedPropertiesFile
    }
    resetRateLimit()
  })

  it('allows the budget then blocks the same ip within the window', () => {
    const limit = maxRequests()
    for (let i = 0; i < limit; i += 1) {
      expect(isRateLimited('1.1.1.1')).toBe(false)
    }
    expect(isRateLimited('1.1.1.1')).toBe(true)
  })

  it('tracks each ip independently', () => {
    for (let i = 0; i < maxRequests(); i += 1) {
      isRateLimited('a')
    }
    expect(isRateLimited('a')).toBe(true)
    expect(isRateLimited('b')).toBe(false)
  })

  it('clears an expired bucket after the window', () => {
    for (let i = 0; i < maxRequests(); i += 1) {
      isRateLimited('c')
    }
    expect(isRateLimited('c')).toBe(true)
    vi.advanceTimersByTime(WINDOW_MS + 1)
    expect(isRateLimited('c')).toBe(false)
  })

  it('resetRateLimit clears every bucket', () => {
    for (let i = 0; i < maxRequests(); i += 1) {
      isRateLimited('d')
    }
    expect(isRateLimited('d')).toBe(true)
    resetRateLimit()
    expect(isRateLimited('d')).toBe(false)
  })

  it('exposes the default budget and retry window', () => {
    expect(maxRequests()).toBe(DEFAULT_MAX_REQUESTS)
    expect(RETRY_AFTER_S).toBe(60)
    expect(WINDOW_MS).toBe(60_000)
  })
})

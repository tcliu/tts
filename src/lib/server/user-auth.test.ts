import { createHmac } from 'node:crypto'
import type { Cookies } from '@sveltejs/kit'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  USER_SESSION_COOKIE,
  USER_SESSION_MAX_AGE,
  USER_SESSION_REMEMBER_MAX_AGE,
  USER_SESSION_REMEMBER_TTL_MS,
  USER_SESSION_TTL_MS,
  createUserSessionToken,
  getCurrentUserId,
} from './user-auth'

const TEST_SECRET = 'test-user-session-secret'

let savedEnv: Record<string, string | undefined>

function cookiesWith(token: string | null | undefined): Pick<Cookies, 'get'> {
  return { get: () => token ?? undefined }
}

function signBody(body: string, secret = TEST_SECRET): string {
  return createHmac('sha256', secret).update(body).digest('base64url')
}

function encodePayload(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

beforeEach(() => {
  savedEnv = {
    SESSION_SECRET: process.env.SESSION_SECRET,
    PROFILE: process.env.PROFILE,
    NODE_ENV: process.env.NODE_ENV,
    VERCEL: process.env.VERCEL,
  }
  delete process.env.PROFILE
  delete process.env.VERCEL
  process.env.NODE_ENV = 'test'
  process.env.SESSION_SECRET = TEST_SECRET
})

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
})

describe('user session constants', () => {
  it('keeps the derived cookie max-ages in step with the TTLs', () => {
    expect(USER_SESSION_COOKIE).toBe('tts-user-session')
    expect(USER_SESSION_MAX_AGE).toBe(USER_SESSION_TTL_MS / 1000)
    expect(USER_SESSION_REMEMBER_MAX_AGE).toBe(USER_SESSION_REMEMBER_TTL_MS / 1000)
  })
})

describe('createUserSessionToken / getCurrentUserId', () => {
  it('round-trips the user id through cookies', () => {
    const token = createUserSessionToken(42)
    expect(getCurrentUserId(cookiesWith(token))).toBe(42)
  })

  it('honors an explicit TTL', () => {
    expect(getCurrentUserId(cookiesWith(createUserSessionToken(7, 60_000)))).toBe(7)
    expect(getCurrentUserId(cookiesWith(createUserSessionToken(7, -1000)))).toBeNull()
  })

  it('rejects missing or malformed tokens', () => {
    expect(getCurrentUserId(cookiesWith(null))).toBeNull()
    expect(getCurrentUserId(cookiesWith(undefined))).toBeNull()
    expect(getCurrentUserId(cookiesWith(''))).toBeNull()
    expect(getCurrentUserId(cookiesWith('no-dot'))).toBeNull()
    expect(getCurrentUserId(cookiesWith('a.b.c'))).toBeNull()
    expect(getCurrentUserId(cookiesWith('.signature'))).toBeNull()
    expect(getCurrentUserId(cookiesWith('body.'))).toBeNull()
  })

  it('rejects signatures of the wrong length', () => {
    expect(getCurrentUserId(cookiesWith('body.short'))).toBeNull()
  })

  it('rejects tampered signatures of the expected length', () => {
    const token = createUserSessionToken(9)
    const [body, signature] = token.split('.')
    const last = signature.slice(-1) === 'A' ? 'B' : 'A'
    const tampered = `${body}.${signature.slice(0, -1)}${last}`
    expect(tampered).not.toBe(token)
    expect(getCurrentUserId(cookiesWith(tampered))).toBeNull()
  })

  it('rejects tokens signed with a different secret', () => {
    const body = encodePayload({ sub: 1, exp: Date.now() + 60_000 })
    const foreign = `${body}.${signBody(body, 'other-secret')}`
    expect(getCurrentUserId(cookiesWith(foreign))).toBeNull()
  })

  it('rejects bodies that are not JSON', () => {
    const body = Buffer.from('not-json', 'utf8').toString('base64url')
    expect(getCurrentUserId(cookiesWith(`${body}.${signBody(body)}`))).toBeNull()
  })

  it('rejects payloads with missing or expired exp', () => {
    const noExp = encodePayload({ sub: 1 })
    expect(getCurrentUserId(cookiesWith(`${noExp}.${signBody(noExp)}`))).toBeNull()

    const stringExp = encodePayload({ sub: 1, exp: 'tomorrow' })
    expect(getCurrentUserId(cookiesWith(`${stringExp}.${signBody(stringExp)}`))).toBeNull()

    const expired = encodePayload({ sub: 1, exp: Date.now() - 1000 })
    expect(getCurrentUserId(cookiesWith(`${expired}.${signBody(expired)}`))).toBeNull()
  })

  it('rejects payloads with a non-integer sub', () => {
    for (const sub of ['1', 1.5, Number.MAX_SAFE_INTEGER + 1, null]) {
      const body = encodePayload({ sub, exp: Date.now() + 60_000 })
      expect(getCurrentUserId(cookiesWith(`${body}.${signBody(body)}`))).toBeNull()
    }
    const missingSub = encodePayload({ exp: Date.now() + 60_000 })
    expect(getCurrentUserId(cookiesWith(`${missingSub}.${signBody(missingSub)}`))).toBeNull()
  })
})

describe('sessionSecret', () => {
  it('trims an explicit secret', () => {
    process.env.SESSION_SECRET = '  spaced-secret  '
    const token = createUserSessionToken(3)
    const [body] = token.split('.')
    const expected = createHmac('sha256', 'spaced-secret').update(body).digest('base64url')
    expect(token).toBe(`${body}.${expected}`)
    expect(getCurrentUserId(cookiesWith(token))).toBe(3)
  })

  it('falls back to the dev secret outside prod', () => {
    delete process.env.SESSION_SECRET
    const token = createUserSessionToken(5)
    const [body] = token.split('.')
    const expected = createHmac('sha256', 'dev-session-secret').update(body).digest('base64url')
    expect(token).toBe(`${body}.${expected}`)
    expect(getCurrentUserId(cookiesWith(token))).toBe(5)
  })

  it('requires SESSION_SECRET in production', () => {
    delete process.env.SESSION_SECRET
    process.env.PROFILE = 'prod'
    expect(() => createUserSessionToken(1)).toThrow('SESSION_SECRET must be set in production')
  })
})

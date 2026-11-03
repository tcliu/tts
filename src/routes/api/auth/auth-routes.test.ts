import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '#lib/server/db/index.js'
import { createRouteEvent, jsonBody, routeHandler } from '../../../test/route-event'
import { POST as loginRoute } from './login/+server'
import { POST as registerRoute } from './register/+server'

const login = routeHandler(loginRoute)
const register = routeHandler(registerRoute)

interface ErrorBody {
  error: string
  min_length?: number
}

interface UserBody {
  user: { username: string }
}

let sqlitePath = ''
const savedEnv = new Map<string, string | undefined>()

function setEnv(key: string, value: string | undefined) {
  if (!savedEnv.has(key)) savedEnv.set(key, process.env[key])
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

beforeEach(async () => {
  sqlitePath = path.join(await mkdtemp(path.join(tmpdir(), 'auth-routes-')), 'test.sqlite')
  setEnv('SQLITE_PATH', sqlitePath)
  setEnv('SESSION_SECRET', 'auth-routes-test-secret')
  setEnv('ADMIN_USERNAME', 'admin')
  setEnv('ADMIN_PASSWORD', 'admin-password-123')
  setEnv('ADMIN_PASSWORD_HASH', undefined)
})

afterEach(async () => {
  await closeDb()
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  savedEnv.clear()
  await rm(path.dirname(sqlitePath), { recursive: true, force: true })
})

const PASSWORD = 'password-123'

async function registerUser(username: string, clientAddress: string): Promise<Response> {
  return register(
    createRouteEvent({
      method: 'POST',
      path: '/api/auth/register',
      clientAddress,
      body: { username, email: `${username}@example.com`, password: PASSWORD },
    }).event,
  )
}

function loginAttempt(identifier: string, password: string, clientAddress: string | null): Promise<Response> {
  return login(
    createRouteEvent({
      method: 'POST',
      path: '/api/auth/login',
      clientAddress,
      body: { identifier, password },
    }).event,
  )
}

describe('POST /api/auth/register', () => {
  it('creates a user and issues a session cookie', async () => {
    const kit = createRouteEvent({
      method: 'POST',
      path: '/api/auth/register',
      clientAddress: '203.0.113.1',
      body: { username: 'alice', email: 'alice@example.com', password: PASSWORD },
    })
    const response = await register(kit.event)

    expect(response.status).toBe(201)
    expect((await jsonBody<UserBody>(response)).user.username).toBe('alice')
    expect(kit.setCookies.map(cookie => cookie.name)).toContain('tts-user-session')
  })

  it('rejects the reserved admin username with a generic code', async () => {
    const response = await registerUser('admin', '203.0.113.2')

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'registration_failed' })
  })

  it('names the configured minimum length for a short password', async () => {
    const response = await register(
      createRouteEvent({
        method: 'POST',
        path: '/api/auth/register',
        clientAddress: '203.0.113.3',
        body: { username: 'shorty', email: 'shorty@example.com', password: 'abc' },
      }).event,
    )

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'password_too_short', min_length: 8 })
  })

  it('does not disclose that a duplicate account already exists', async () => {
    await registerUser('dupe', '203.0.113.4')
    const duplicate = await registerUser('dupe', '203.0.113.5')

    expect(duplicate.status).toBe(400)
    expect(await jsonBody<ErrorBody>(duplicate)).toEqual({ error: 'registration_failed' })
  })
})

describe('POST /api/auth/login', () => {
  it('returns one generic error for both an unknown account and a wrong password', async () => {
    await registerUser('bob', '203.0.113.10')

    const unknown = await loginAttempt('nobody', PASSWORD, '203.0.113.11')
    const wrong = await loginAttempt('bob', 'not-the-password', '203.0.113.12')

    expect(unknown.status).toBe(401)
    expect(wrong.status).toBe(401)
    expect(await jsonBody<ErrorBody>(unknown)).toEqual({ error: 'invalid_credentials' })
    expect(await jsonBody<ErrorBody>(wrong)).toEqual({ error: 'invalid_credentials' })
  })

  it('issues a user session cookie on success', async () => {
    await registerUser('carol', '203.0.113.20')
    const kit = createRouteEvent({
      method: 'POST',
      path: '/api/auth/login',
      clientAddress: '203.0.113.21',
      body: { identifier: 'carol', password: PASSWORD },
    })

    const response = await login(kit.event)

    expect(response.status).toBe(200)
    expect(kit.setCookies.map(cookie => cookie.name)).toContain('tts-user-session')
  })

  it('signs the configured admin in as an admin', async () => {
    const kit = createRouteEvent({
      method: 'POST',
      path: '/api/auth/login',
      clientAddress: '203.0.113.22',
      body: { identifier: 'admin', password: 'admin-password-123' },
    })

    const response = await login(kit.event)

    expect(response.status).toBe(200)
    expect(await jsonBody<{ admin: boolean }>(response)).toEqual({ admin: true })
    expect(kit.setCookies.map(cookie => cookie.name)).toContain('tts-admin-session')
  })

  it('throttles repeated failures from one address', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await loginAttempt('ghost', 'wrong', '203.0.113.30')
    }

    const limited = await loginAttempt('ghost', 'wrong', '203.0.113.30')

    expect(limited.status).toBe(429)
    expect(await jsonBody<ErrorBody>(limited)).toEqual({ error: 'rate_limited' })
  })

  // Regression: the adapters return the raw proxy header and type it `string`,
  // so a missing header arrives as `null`. Keying the throttle on null made every
  // lookup miss, which disabled the limiter entirely.
  it('throttles a client whose address resolves to null instead of failing open', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await loginAttempt('ghost', 'wrong', null)
    }

    const limited = await loginAttempt('ghost', 'wrong', null)

    expect(limited.status).toBe(429)
  })

  it('does not clear the failure bucket after a successful login', async () => {
    await registerUser('dave', '203.0.113.40')
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await loginAttempt('dave', 'wrong', '203.0.113.41')
    }
    expect((await loginAttempt('dave', PASSWORD, '203.0.113.41')).status).toBe(200)
    expect((await loginAttempt('dave', 'wrong', '203.0.113.41')).status).toBe(401)

    expect((await loginAttempt('dave', 'wrong', '203.0.113.41')).status).toBe(429)
  })
})

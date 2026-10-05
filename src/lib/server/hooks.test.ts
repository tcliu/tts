import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RequestEvent } from '@sveltejs/kit'
import { handle } from '../../hooks.server'
import { createUserSessionToken, USER_SESSION_COOKIE } from './user-auth'
import { findUserById } from './users'

vi.mock('./users', () => ({ findUserById: vi.fn() }))

const findUserByIdMock = vi.mocked(findUserById)

let logged: string[]

function makeEvent(input: {
  url?: string
  method?: string
  headers?: Record<string, string>
  cookie?: string
}): { event: RequestEvent; locals: App.Locals } {
  const url = new URL(input.url ?? 'https://example.test/api/info')
  const request = new Request(url, { method: input.method ?? 'GET', headers: input.headers })
  const locals: App.Locals = { user: null }
  const event = {
    request,
    url,
    cookies: { get: (name: string) => (name === USER_SESSION_COOKIE ? input.cookie : undefined) },
    locals,
    getClientAddress: () => '127.0.0.1',
  } as unknown as RequestEvent
  return { event, locals }
}

const resolveOk = async () => new Response('ok')

beforeEach(() => {
  process.env.SESSION_SECRET = 'test-secret'
  logged = []
  vi.spyOn(console, 'log').mockImplementation(line => {
    logged.push(String(line))
  })
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('hooks.server cross-site guard', () => {
  it('blocks a cross-site API mutation with 403 and logs it', async () => {
    const { event, locals } = makeEvent({
      url: 'https://example.test/api/documents',
      method: 'POST',
      headers: { origin: 'https://evil.test' },
    })
    const response = await handle({ event, resolve: resolveOk })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'cross_site_request' })
    // The guard fails closed before session resolution.
    expect(locals.user).toBeNull()
    expect(findUserByIdMock).not.toHaveBeenCalled()
    expect(logged.join('\n')).toContain('WARN ip=127.0.0.1 action=cross_site_request_blocked')
  })

  it('blocks a cross-site fetch-metadata signal without an Origin header', async () => {
    const { event } = makeEvent({
      url: 'https://example.test/api/documents',
      method: 'DELETE',
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    const response = await handle({ event, resolve: resolveOk })
    expect(response.status).toBe(403)
  })

  it('allows same-origin mutations and safe methods', async () => {
    const sameOrigin = makeEvent({
      url: 'https://example.test/api/documents',
      method: 'POST',
      headers: { origin: 'https://example.test' },
    })
    expect((await handle({ event: sameOrigin.event, resolve: resolveOk })).status).toBe(200)

    const safeMethod = makeEvent({
      url: 'https://example.test/api/documents',
      method: 'GET',
      headers: { origin: 'https://evil.test' },
    })
    expect((await handle({ event: safeMethod.event, resolve: resolveOk })).status).toBe(200)

    const nonApi = makeEvent({
      url: 'https://example.test/docs',
      method: 'POST',
      headers: { origin: 'https://evil.test' },
    })
    expect((await handle({ event: nonApi.event, resolve: resolveOk })).status).toBe(200)
  })
})

describe('hooks.server session resolution', () => {
  it('resolves an active user into locals', async () => {
    const token = createUserSessionToken(42)
    findUserByIdMock.mockResolvedValue({
      id: 42,
      username: 'reader',
      email: 'reader@example.com',
      status: 'active',
    })
    const { event, locals } = makeEvent({ cookie: token })
    await handle({ event, resolve: resolveOk })
    expect(findUserByIdMock).toHaveBeenCalledWith(42)
    expect(locals.user).toEqual({ id: 42, username: 'reader', email: 'reader@example.com' })
  })

  it('drops an inactive user to null', async () => {
    const token = createUserSessionToken(7)
    findUserByIdMock.mockResolvedValue({
      id: 7,
      username: 'gone',
      email: 'gone@example.com',
      status: 'inactive',
    })
    const { event, locals } = makeEvent({ cookie: token })
    await handle({ event, resolve: resolveOk })
    expect(locals.user).toBeNull()
  })

  it('leaves locals null without a session cookie', async () => {
    const { event, locals } = makeEvent({})
    await handle({ event, resolve: resolveOk })
    expect(locals.user).toBeNull()
    expect(findUserByIdMock).not.toHaveBeenCalled()
  })

  it('treats a forged cookie as signed out', async () => {
    const { event, locals } = makeEvent({ cookie: 'forged.token' })
    await handle({ event, resolve: resolveOk })
    expect(locals.user).toBeNull()
    expect(findUserByIdMock).not.toHaveBeenCalled()
  })
})

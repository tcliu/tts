import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AdminAuthError,
  AdminRequestError,
  adminErrorCode,
  adminErrorMessage,
  adminLogin,
  adminLogout,
  clearAdminServerCache,
  fetchAdminProperties,
  fetchAdminServerCache,
  fetchAdminServerCacheAudio,
  fetchAdminSession,
  updateAdminProperties,
} from './admin-client'
import type { I18nStore } from '#lib/i18n.svelte.js'

const i18n: I18nStore = { locale: 'en', setLocale: () => {}, t: key => key }

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

const wireProperty = {
  key: 'k',
  label_key: 'l',
  description_key: 'd',
  kind: 'number' as const,
  default_value: 1,
  env_key: 'E',
  value: 2,
  source: 'file' as const,
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('admin error mapping', () => {
  it('maps request, timeout, and unknown errors to stable codes', () => {
    expect(adminErrorCode(new AdminRequestError('invalid_property'))).toBe('invalid_property')
    expect(adminErrorCode(Object.assign(new Error('t'), { name: 'TimeoutError' }))).toBe('request_timeout')
    expect(adminErrorCode(Object.assign(new Error('a'), { name: 'AbortError' }))).toBe('request_timeout')
    expect(adminErrorCode(new Error('x'))).toBe('request_failed')
    expect(adminErrorCode('nope')).toBe('request_failed')
  })

  it('localizes each known code with a generic fallback', () => {
    expect(adminErrorMessage('rate_limited', i18n)).toBe('admin.errorRateLimited')
    expect(adminErrorMessage('invalid_request', i18n)).toBe('admin.errorBadRequest')
    expect(adminErrorMessage('invalid_property', i18n)).toBe('admin.errorInvalidProperty')
    expect(adminErrorMessage('request_timeout', i18n)).toBe('admin.errorTimeout')
    expect(adminErrorMessage('anything_else', i18n)).toBe('admin.errorGeneric')
  })
})

describe('admin-client requests', () => {
  it('maps snake_case property fields to camelCase', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ properties: [wireProperty] }))
    vi.stubGlobal('fetch', fetchMock)
    const properties = await fetchAdminProperties()
    expect(properties[0]).toEqual({
      key: 'k',
      labelKey: 'l',
      descriptionKey: 'd',
      kind: 'number',
      defaultValue: 1,
      envKey: 'E',
      min: undefined,
      max: undefined,
      value: 2,
      source: 'file',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/properties',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('sends updates as a PUT with the properties payload', async () => {
    const calls: Array<[string, RequestInit]> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([url, init])
        return jsonResponse({ properties: [] })
      }),
    )
    await updateAdminProperties([{ key: 'k', value: 5 }])
    expect(calls[0][0]).toBe('/api/admin/properties')
    expect(calls[0][1].method).toBe('PUT')
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ properties: [{ key: 'k', value: 5 }] })
  })

  it('maps cache entries and sends only the selected keys', async () => {
    const calls: Array<[string, RequestInit]> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([url, init])
        return jsonResponse({
          stats: { entries: 1, bytes: 2 },
          entries: [{ key: 'a', text: 't', voice: 'v', saved_at: 3, bytes: 4 }],
        })
      }),
    )
    const selected = await clearAdminServerCache(['a'])
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ keys: ['a'] })
    expect(selected.entries[0]).toEqual({ key: 'a', text: 't', voice: 'v', savedAt: 3, bytes: 4 })
    expect(selected.stats).toEqual({ entries: 1, bytes: 2 })

    await clearAdminServerCache()
    expect(JSON.parse(String(calls[1][1].body))).toEqual({})
  })

  it('reads the cache overview', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ stats: { entries: 0, bytes: 0 }, entries: [] })),
    )
    await expect(fetchAdminServerCache()).resolves.toEqual({ stats: { entries: 0, bytes: 0 }, entries: [] })
  })

  it('encodes the audio key in the query string', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ audio: 'x', etag: 'e' }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchAdminServerCacheAudio('a/b c')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/synthesis-cache/audio?key=a%2Fb%20c',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('throws AdminAuthError on a 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 401 })),
    )
    await expect(fetchAdminSession()).rejects.toBeInstanceOf(AdminAuthError)
  })

  it('throws AdminRequestError with the wire code, defaulting to request_failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'rate_limited' }, { status: 429 })),
    )
    await expect(adminLogin('u', 'p')).rejects.toMatchObject({ name: 'AdminRequestError', code: 'rate_limited' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    )
    await expect(adminLogout()).rejects.toMatchObject({ code: 'request_failed' })
  })

  it('tolerates a non-JSON success body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not json', { status: 200 })),
    )
    await expect(fetchAdminSession()).resolves.toEqual({})
  })
})

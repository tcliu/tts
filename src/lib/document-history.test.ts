import { afterEach, describe, expect, it, vi } from 'vitest'

// `dev` is a compile-time literal in kit, so it has to be switchable here for
// the suite to cover both the dev warning and the silent production path.
const envState = vi.hoisted(() => ({ browser: true, dev: true }))
vi.mock('$app/env', () => ({
  get browser() {
    return envState.browser
  },
  get dev() {
    return envState.dev
  },
}))
// The base path is switchable per test so the `{base}/{docId}` handling is
// exercised both at the site root (`resolve('')` → `/`) and under a base
// (`resolve('')` → `/base/`), which is the case the trailing-slash strip in
// `parseDocId` exists for.
const pathState = vi.hoisted(() => ({ base: '/' }))
vi.mock('$app/paths', () => ({ resolve: (pathname: string) => `${pathState.base}${pathname}` }))
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

import { goto } from '$app/navigation'
import {
  buildDocUrl,
  lastDocUrl,
  parseDocId,
  pushDocHistory,
  readLastDocId,
  rememberDocId,
  replaceDocHistory,
} from './document-history'

const gotoMock = vi.mocked(goto)

describe('document-history', () => {
  afterEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    envState.dev = true
    pathState.base = '/'
    window.history.replaceState(null, '', '/')
  })

  it('builds the base url for a fresh buffer', () => {
    expect(buildDocUrl(null)).toBe('/')
  })

  it('builds a path of {base}/{docId} for a document', () => {
    expect(buildDocUrl('abc-123')).toBe('/abc-123')
  })

  it('encodes document ids that are not url-safe', () => {
    expect(buildDocUrl('a/b?c')).toBe('/a%2Fb%3Fc')
  })

  it('round-trips a document id through parseDocId', () => {
    window.history.replaceState(null, '', '/abc-123')
    expect(parseDocId()).toBe('abc-123')
  })

  it('returns null from parseDocId on the base path', () => {
    window.history.replaceState(null, '', '/')
    expect(parseDocId()).toBeNull()
  })

  it('pushes a history entry with a shallow navigation when the url changes', () => {
    window.history.replaceState(null, '', '/')
    pushDocHistory('doc-1')
    expect(gotoMock).toHaveBeenCalledOnce()
    expect(gotoMock).toHaveBeenCalledWith('/doc-1', {
      shallow: true,
      replace: false,
      state: { docId: 'doc-1' },
    })
  })

  it('does not push a duplicate entry for the current url', () => {
    window.history.replaceState(null, '', '/doc-1')
    pushDocHistory('doc-1')
    expect(gotoMock).not.toHaveBeenCalled()
  })

  it('replaces the current entry with a shallow navigation', () => {
    window.history.replaceState(null, '', '/')
    replaceDocHistory('doc-2')
    expect(gotoMock).toHaveBeenCalledOnce()
    expect(gotoMock).toHaveBeenCalledWith('/doc-2', {
      shallow: true,
      replace: true,
      state: { docId: 'doc-2' },
    })
  })

  it('strips a trailing slash from the docId', () => {
    window.history.replaceState(null, '', '/Ab3xZ9/')
    expect(parseDocId()).toBe('Ab3xZ9')
  })

  it('handles a document url under a configured base path', () => {
    // `resolve('')` keeps the base path's trailing slash (`/base/`), so both
    // the url builder and the parser have to converge on the same prefix.
    pathState.base = '/base/'
    expect(buildDocUrl(null)).toBe('/base/')
    expect(buildDocUrl('abc-123')).toBe('/base/abc-123')

    window.history.replaceState(null, '', '/base/abc-123')
    expect(parseDocId()).toBe('abc-123')
    window.history.replaceState(null, '', '/base/')
    expect(parseDocId()).toBeNull()
  })

  it('warns instead of dropping a rejected shallow navigation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      gotoMock.mockRejectedValueOnce(new Error('navigation aborted'))
      window.history.replaceState(null, '', '/')
      pushDocHistory('doc-1')
      await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('/doc-1'), expect.any(Error)))
    } finally {
      warn.mockRestore()
    }
  })

  it('stays silent when a shallow navigation is rejected in a production build', async () => {
    envState.dev = false
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      gotoMock.mockRejectedValueOnce(new Error('navigation aborted'))
      window.history.replaceState(null, '', '/')
      pushDocHistory('doc-1')
      // Let the rejection settle before asserting the absence of a warning.
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(gotoMock).toHaveBeenCalled()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('returns the raw id when decodeURIComponent would throw', () => {
    window.history.replaceState(null, '', '/%ZZ')
    expect(parseDocId()).toBe('%ZZ')
  })

  it('remembers the active doc id on push', () => {
    window.history.replaceState(null, '', '/')
    pushDocHistory('doc-1')
    expect(readLastDocId()).toBe('doc-1')
  })

  it('clears the remembered doc id for a fresh buffer', () => {
    rememberDocId('doc-1')
    window.history.replaceState(null, '', '/doc-1')
    pushDocHistory(null)
    expect(readLastDocId()).toBeNull()
  })

  it('remembers the active doc id on replace', () => {
    window.history.replaceState(null, '', '/')
    replaceDocHistory('doc-2')
    expect(readLastDocId()).toBe('doc-2')
  })

  it('persists even when the url already shows the doc', () => {
    window.history.replaceState(null, '', '/doc-9')
    pushDocHistory('doc-9')
    expect(readLastDocId()).toBe('doc-9')
  })

  it('falls back to the editor root without a remembered doc', () => {
    expect(lastDocUrl()).toBe('/')
  })

  it('builds the remembered doc url', () => {
    rememberDocId('doc-7')
    expect(lastDocUrl()).toBe('/doc-7')
  })
})

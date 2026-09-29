import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAdminPresence } from './use-admin-presence.svelte'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useAdminPresence', () => {
  it('reflects the authenticated session flag', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ authenticated: true, configured: true }), { status: 200 })),
    )
    const presence = useAdminPresence()
    expect(presence.isAdmin).toBe(false)

    await presence.refresh()
    expect(presence.isAdmin).toBe(true)
  })

  it('stays false when the session request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    const presence = useAdminPresence()
    await presence.refresh()
    expect(presence.isAdmin).toBe(false)
  })
})

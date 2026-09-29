import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESYNC_DEBOUNCE_MS } from '../use-metadata.svelte'
import { createWarmCacheController } from './warm-cache'

describe('createWarmCacheController', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  function harness(initialContent = 'a', initialDocId: string | null = 'd1') {
    let content = initialContent
    let docId = initialDocId
    const warmFromCache = vi.fn()
    const controller = createWarmCacheController({
      getContent: () => content,
      getDocId: () => docId,
      warmFromCache,
    })
    return {
      controller,
      warmFromCache,
      setContent: (next: string) => {
        content = next
      },
      setDocId: (next: string | null) => {
        docId = next
      },
    }
  }

  it('warms immediately on the first content and on a document change', () => {
    const h = harness()
    h.controller.handleEffect()
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)

    h.controller.handleEffect()
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)

    h.setDocId('d2')
    h.controller.handleEffect()
    expect(h.warmFromCache).toHaveBeenCalledTimes(2)
  })

  it('debounces a content edit and warms after the delay', () => {
    const h = harness()
    h.controller.handleEffect()
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)

    h.setContent('ab')
    const cleanup = h.controller.handleEffect()
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(RESYNC_DEBOUNCE_MS - 1)
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(h.warmFromCache).toHaveBeenCalledTimes(2)
    expect(cleanup).toBeTypeOf('function')
  })

  it('cancels a pending debounce on cleanup', () => {
    const h = harness()
    h.controller.handleEffect()
    h.setContent('ab')
    const cleanup = h.controller.handleEffect()
    if (typeof cleanup !== 'function') throw new Error('expected handleEffect to return a cleanup')
    cleanup()
    vi.advanceTimersByTime(RESYNC_DEBOUNCE_MS * 2)
    expect(h.warmFromCache).toHaveBeenCalledTimes(1)
  })
})

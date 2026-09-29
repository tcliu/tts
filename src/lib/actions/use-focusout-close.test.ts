import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFocusoutClose, type FocusoutCloseRefs } from './use-focusout-close'

function focusEvent(relatedTarget: Node | null): FocusEvent {
  const event = new Event('focusout') as FocusEvent
  Object.defineProperty(event, 'relatedTarget', { value: relatedTarget })
  return event
}

function blurActive(): void {
  const active = document.activeElement as HTMLElement | null
  active?.blur?.()
}

afterEach(blurActive)

describe('createFocusoutClose', () => {
  it('does nothing while closed', async () => {
    blurActive()
    const close = vi.fn()
    const handler = createFocusoutClose(
      () => false,
      () => ({ container: null, panel: null }),
      close,
    )
    handler(focusEvent(null))
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()
  })

  it('ignores focus that stays inside the container or panel', async () => {
    blurActive()
    const container = document.createElement('div')
    const inside = document.createElement('button')
    container.appendChild(inside)
    const refs: FocusoutCloseRefs = { container, panel: null }
    const close = vi.fn()
    const handler = createFocusoutClose(() => true, () => refs, close)

    handler(focusEvent(inside))
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()
  })

  it('closes when focus leaves to an outside target', async () => {
    blurActive()
    const container = document.createElement('div')
    const outside = document.createElement('button')
    document.body.append(container, outside)
    const close = vi.fn()
    const handler = createFocusoutClose(() => true, () => ({ container, panel: null }), close)

    handler(focusEvent(outside))
    await Promise.resolve()
    expect(close).toHaveBeenCalledOnce()

    container.remove()
    outside.remove()
  })

  it('stays open when focus lands back inside during the microtask', async () => {
    blurActive()
    const container = document.createElement('div')
    container.tabIndex = -1
    const outside = document.createElement('button')
    document.body.append(container, outside)
    const close = vi.fn()
    const handler = createFocusoutClose(() => true, () => ({ container, panel: null }), close)

    handler(focusEvent(outside))
    container.focus()
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()

    container.remove()
    outside.remove()
  })
})

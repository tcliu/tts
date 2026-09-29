import { describe, expect, it, vi } from 'vitest'
import { clickOutside } from './click-outside'

function pointerDown(target: EventTarget): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
}

describe('clickOutside', () => {
  it('fires only for a pointerdown outside the node, and stops after destroy', () => {
    const node = document.createElement('div')
    const child = document.createElement('span')
    node.appendChild(child)
    document.body.appendChild(node)

    const handler = vi.fn()
    const action = clickOutside(node, handler)

    pointerDown(child)
    expect(handler).not.toHaveBeenCalled()

    pointerDown(document.body)
    expect(handler).toHaveBeenCalledTimes(1)

    action.destroy()
    pointerDown(document.body)
    expect(handler).toHaveBeenCalledTimes(1)

    node.remove()
  })

  it('honors include elements and the enabled flag, and accepts updated options', () => {
    const node = document.createElement('div')
    const extra = document.createElement('div')
    document.body.append(node, extra)

    const handler = vi.fn()
    const action = clickOutside(node, { handler, include: [extra] })
    pointerDown(extra)
    expect(handler).not.toHaveBeenCalled()

    action.update({ handler, enabled: false })
    pointerDown(document.body)
    expect(handler).not.toHaveBeenCalled()

    action.update({ handler, enabled: true })
    pointerDown(document.body)
    expect(handler).toHaveBeenCalledTimes(1)

    action.destroy()
    node.remove()
    extra.remove()
  })
})

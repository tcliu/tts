import { afterEach, describe, expect, it, vi } from 'vitest'
import { clickOutside } from './click-outside'

const appended: HTMLElement[] = []

function append(...nodes: HTMLElement[]): void {
  for (const node of nodes) {
    document.body.appendChild(node)
    appended.push(node)
  }
}

function pointerDown(target: EventTarget): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
}

afterEach(() => {
  for (const node of appended.splice(0)) node.remove()
})

describe('clickOutside', () => {
  it('fires only for a pointerdown outside the node, and stops after destroy', () => {
    const node = document.createElement('div')
    const child = document.createElement('span')
    node.appendChild(child)
    append(node)

    const handler = vi.fn()
    const action = clickOutside(node, handler)

    pointerDown(child)
    expect(handler).not.toHaveBeenCalled()

    pointerDown(document.body)
    expect(handler).toHaveBeenCalledTimes(1)

    action.destroy()
    pointerDown(document.body)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('honors include elements and the enabled flag, and accepts updated options', () => {
    const node = document.createElement('div')
    const extra = document.createElement('div')
    append(node, extra)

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
  })
})

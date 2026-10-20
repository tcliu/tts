import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPositionPanel } from '../test/create-position-panel.svelte'
import type { PositionPanelOptions } from './position-panel.svelte'

const VIEWPORT_MARGIN = 8

function rect(left: number, top: number, width: number, height: number) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() {},
  }
}

function makeTrigger(r: ReturnType<typeof rect>) {
  const trigger = document.createElement('button')
  trigger.getBoundingClientRect = () => r as DOMRect
  return trigger
}

function makeNode(width: number, height: number) {
  const node = document.createElement('div')
  Object.defineProperty(node, 'offsetWidth', { configurable: true, value: width })
  Object.defineProperty(node, 'offsetHeight', { configurable: true, value: height })
  return node
}

// The action's `$effect` runs in a microtask; awaiting one lets the effect
// body (portal + position) land before assertions.
const tick = () => Promise.resolve()

async function setup(options: PositionPanelOptions, node = makeNode(120, 200)) {
  const host = document.createElement('div')
  const next = document.createElement('span')
  host.appendChild(node)
  host.appendChild(next)
  document.body.appendChild(host)
  const created = createPositionPanel(node, () => options)
  await tick()
  return { node, host, next, ...created }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('positionPanel', () => {
  it('portals the open panel to the body and anchors it below the trigger', async () => {
    const trigger = makeTrigger(rect(100, 50, 80, 30))
    const { node } = await setup({ getTrigger: () => trigger, getOpen: () => true })

    expect(node.parentNode).toBe(document.body)
    expect(node.style.visibility).toBe('visible')
    expect(node.style.left).toBe('100px')
    expect(node.style.top).toBe(`${50 + 30 + VIEWPORT_MARGIN}px`)
    // Floors the panel at the trigger width.
    expect(node.style.minWidth).toBe('80px')
  })

  it('right-aligns the panel to the trigger edge', async () => {
    const trigger = makeTrigger(rect(300, 50, 80, 30))
    const { node } = await setup({ getTrigger: () => trigger, getOpen: () => true, align: 'right' }, makeNode(120, 100))

    expect(node.style.left).toBe(`${300 + 80 - 120}px`)
  })

  it('flips above the trigger when there is no room below and more room above', async () => {
    const trigger = makeTrigger(rect(100, 700, 80, 30))
    const { node } = await setup({ getTrigger: () => trigger, getOpen: () => true }, makeNode(120, 200))

    expect(node.style.top).toBe(`${700 - VIEWPORT_MARGIN - 200}px`)
  })

  it('clamps a panel that overflows the viewport back inside the margin', async () => {
    const trigger = makeTrigger(rect(-40, 50, 80, 30))
    const { node } = await setup({ getTrigger: () => trigger, getOpen: () => true }, makeNode(120, 100))

    expect(node.style.left).toBe(`${VIEWPORT_MARGIN}px`)
  })

  it('caps a panel wider than the viewport and clears the cap when it fits', async () => {
    const trigger = makeTrigger(rect(100, 50, 80, 30))
    const huge = await setup({ getTrigger: () => trigger, getOpen: () => true }, makeNode(window.innerWidth + 500, 100))
    expect(huge.node.style.maxWidth).toBe(`${window.innerWidth - VIEWPORT_MARGIN * 2}px`)
    huge.dispose()

    const narrow = await setup({ getTrigger: () => trigger, getOpen: () => true }, makeNode(120, 100))
    expect(narrow.node.style.maxWidth).toBe('')
  })

  it('portals the node in sheet mode without streaming positioning styles', async () => {
    const { node } = await setup({ getTrigger: () => null, getOpen: () => true, presentation: 'sheet' })

    expect(node.parentNode).toBe(document.body)
    expect(node.style.visibility).toBe('visible')
    expect(node.style.left).toBe('')
    expect(node.style.top).toBe('')
    expect(node.style.maxWidth).toBe('')
  })

  it('hides and removes the panel on destroy', async () => {
    const trigger = makeTrigger(rect(100, 50, 80, 30))
    const host = document.createElement('div')
    const next = document.createElement('span')
    const node = makeNode(120, 100)
    host.appendChild(node)
    host.appendChild(next)
    document.body.appendChild(host)

    const { handle } = createPositionPanel(node, () => ({ getTrigger: () => trigger, getOpen: () => true }))
    await tick()
    expect(node.parentNode).toBe(document.body)

    handle.destroy()

    expect(node.style.visibility).toBe('hidden')
    // The panel was portalled to the body, so the destroy removes it outright:
    // re-inserting it would resurrect it as a hidden orphan.
    expect(node.parentNode).toBe(null)
    expect(host.children[0]).toBe(next)
  })

  it('leaves the panel hidden and unpositioned without a trigger', async () => {
    const { node } = await setup({ getTrigger: () => null, getOpen: () => true })

    expect(node.style.visibility).toBe('hidden')
    expect(node.style.left).toBe('')
  })
})

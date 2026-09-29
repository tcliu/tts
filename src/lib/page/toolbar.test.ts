import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPlaybackArrowHandler } from './toolbar'

type ArrowHandlerDeps = Parameters<typeof createPlaybackArrowHandler>[0]

const appended: HTMLElement[] = []

function append(...nodes: HTMLElement[]): void {
  for (const node of nodes) {
    document.body.appendChild(node)
    appended.push(node)
  }
}

afterEach(() => {
  for (const node of appended.splice(0)) node.remove()
})

function keyEvent(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, cancelable: true })
  event.preventDefault = vi.fn()
  return event
}

function makeHandler(overrides: Partial<ArrowHandlerDeps> = {}) {
  const playback = { synthesizedCount: 1, totalElapsed: 50, seekTo: vi.fn() }
  const deps: ArrowHandlerDeps = {
    getEditorRef: () => null,
    getDrawerPanelRef: () => null,
    getPlayback: () => playback,
    getSliderMax: () => 100,
    dialogsOpen: () => false,
    ...overrides,
  }
  return { handler: createPlaybackArrowHandler(deps), playback }
}

describe('createPlaybackArrowHandler', () => {
  it('ignores non-arrow keys', () => {
    const { handler, playback } = makeHandler()
    handler(keyEvent('Enter'))
    expect(playback.seekTo).not.toHaveBeenCalled()
  })

  it('ignores arrows while the editor, an editable, a dialog, or the drawer owns focus', () => {
    const editorFocused = makeHandler({ getEditorRef: () => ({ hasFocus: () => true }) })
    editorFocused.handler(keyEvent('ArrowRight'))
    expect(editorFocused.playback.seekTo).not.toHaveBeenCalled()

    const input = document.createElement('input')
    input.type = 'text'
    append(input)
    input.focus()
    const editable = makeHandler()
    editable.handler(keyEvent('ArrowRight'))
    expect(editable.playback.seekTo).not.toHaveBeenCalled()

    const dialog = makeHandler({ dialogsOpen: () => true })
    dialog.handler(keyEvent('ArrowRight'))
    expect(dialog.playback.seekTo).not.toHaveBeenCalled()

    const panel = document.createElement('div')
    panel.tabIndex = -1
    append(panel)
    panel.focus()
    const inDrawer = makeHandler({ getDrawerPanelRef: () => panel })
    inDrawer.handler(keyEvent('ArrowRight'))
    expect(inDrawer.playback.seekTo).not.toHaveBeenCalled()
  })

  it('ignores arrows without a synthesized session or slider range', () => {
    const empty = makeHandler()
    empty.playback.synthesizedCount = 0
    empty.handler(keyEvent('ArrowRight'))
    expect(empty.playback.seekTo).not.toHaveBeenCalled()

    const noRange = makeHandler({ getSliderMax: () => 0 })
    noRange.handler(keyEvent('ArrowRight'))
    expect(noRange.playback.seekTo).not.toHaveBeenCalled()
  })

  it('seeks by 5% and clamps to the slider range', () => {
    const right = makeHandler()
    right.handler(keyEvent('ArrowRight'))
    expect(right.playback.seekTo).toHaveBeenCalledWith(55)

    const left = makeHandler()
    left.playback.totalElapsed = 3
    left.handler(keyEvent('ArrowLeft'))
    expect(left.playback.seekTo).toHaveBeenCalledWith(0)

    const clamp = makeHandler()
    clamp.playback.totalElapsed = 99
    clamp.handler(keyEvent('ArrowRight'))
    expect(clamp.playback.seekTo).toHaveBeenCalledWith(100)
  })
})

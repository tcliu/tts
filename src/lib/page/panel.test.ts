import { describe, expect, it, vi } from 'vitest'
import { createPanelActionHandler, panelActionDisabled } from './panel'

const base = {
  isPlaying: false,
  canPlay: true,
  saveDisabled: false,
  currentDocId: 'doc',
  isDirty: false,
}

describe('panelActionDisabled', () => {
  it('gates play by canPlay unless already playing', () => {
    expect(panelActionDisabled('play', { ...base, canPlay: false })).toBe(true)
    expect(panelActionDisabled('play', { ...base, canPlay: false, isPlaying: true })).toBe(false)
  })

  it('gates copy, save, and reset', () => {
    expect(panelActionDisabled('copy', { ...base, canPlay: false })).toBe(true)
    expect(panelActionDisabled('save', { ...base, saveDisabled: true })).toBe(true)
    expect(panelActionDisabled('reset', { ...base, isDirty: false })).toBe(true)
    expect(panelActionDisabled('reset', { ...base, isDirty: true })).toBe(false)
    expect(panelActionDisabled('reset', { ...base, currentDocId: null, canPlay: true })).toBe(false)
    expect(panelActionDisabled('reset', { ...base, currentDocId: null, canPlay: false })).toBe(true)
  })

  it('leaves info/clone/upload/delete enabled by default', () => {
    for (const action of ['info', 'clone', 'upload', 'delete'] as const) {
      expect(panelActionDisabled(action, base)).toBe(false)
    }
  })
})

function harness(overrides: { currentDocId?: string | null } = {}) {
  const playback = { isPlaying: false, stopPlayback: vi.fn(), startPlayback: vi.fn(async () => {}) }
  const editor = {
    requestResetEditor: vi.fn(),
    saveDocument: vi.fn(),
    copyEditorContent: vi.fn(async () => {}),
    requestCloneDocument: vi.fn(),
    requestUpload: vi.fn(),
    requestDeleteDocument: vi.fn(),
    currentDocId: 'doc' as string | null,
    ...overrides,
  }
  const deps = {
    getPlayback: () => playback,
    getEditor: () => editor,
    getShowMetadata: () => false,
    setShowMetadata: vi.fn(),
  }
  return { handler: createPanelActionHandler(deps), playback, editor, deps }
}

describe('createPanelActionHandler', () => {
  it('starts or stops playback', () => {
    const h = harness()
    h.handler('play')
    expect(h.playback.startPlayback).toHaveBeenCalledOnce()
    h.playback.isPlaying = true
    h.handler('play')
    expect(h.playback.stopPlayback).toHaveBeenCalledOnce()
  })

  it('dispatches editor actions', () => {
    const h = harness()
    h.handler('save')
    h.handler('reset')
    h.handler('copy')
    h.handler('clone')
    h.handler('upload')
    h.handler('delete')
    expect(h.editor.saveDocument).toHaveBeenCalledOnce()
    expect(h.editor.requestResetEditor).toHaveBeenCalledOnce()
    expect(h.editor.copyEditorContent).toHaveBeenCalledOnce()
    expect(h.editor.requestCloneDocument).toHaveBeenCalledOnce()
    expect(h.editor.requestUpload).toHaveBeenCalledOnce()
    expect(h.editor.requestDeleteDocument).toHaveBeenCalledWith('doc')
  })

  it('toggles the info panel', () => {
    const h = harness()
    h.handler('info')
    expect(h.deps.setShowMetadata).toHaveBeenCalledWith(true)
  })

  it('does not delete without a current document', () => {
    const h = harness({ currentDocId: null })
    h.handler('delete')
    expect(h.editor.requestDeleteDocument).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from 'vitest'
import { isEditableActiveElement } from './slider'

function element(tag: string): HTMLElement {
  return document.createElement(tag)
}

describe('isEditableActiveElement', () => {
  it('is false for null, buttons, and plain elements', () => {
    expect(isEditableActiveElement(null)).toBe(false)
    expect(isEditableActiveElement(element('div'))).toBe(false)
    expect(isEditableActiveElement(element('button'))).toBe(false)
  })

  it('is true for a textarea and a non-range input', () => {
    expect(isEditableActiveElement(element('textarea'))).toBe(true)
    const text = document.createElement('input')
    text.type = 'text'
    expect(isEditableActiveElement(text)).toBe(true)
  })

  it('is false for a range input and true for contenteditable', () => {
    const range = document.createElement('input')
    range.type = 'range'
    expect(isEditableActiveElement(range)).toBe(false)

    const editable = element('div')
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    expect(isEditableActiveElement(editable)).toBe(true)
  })
})

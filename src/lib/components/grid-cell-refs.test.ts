// Owned-node registry behavior: create/re-key/destroy must keep lookups
// pointing at the live node after a row or column insert shifts an index.
import { describe, expect, it } from 'vitest'

import { createGridCellRefs } from './grid-cell-refs'

const cell = (tag = 'div') => document.createElement(tag)

describe('createGridCellRefs', () => {
  it('registers and looks up each ref kind by its key', () => {
    const refs = createGridCellRefs()
    const box = cell('td')
    const input = document.createElement('textarea')
    const row = cell('td')
    const col = cell('th')

    refs.cellBoxRef(box, { ri: 1, ci: 2 })
    refs.cellInputRef(input, { ri: 1, ci: 2 })
    refs.rowSelectorRef(row, { ri: 1 })
    refs.colSelectorRef(col, { ci: 2 })

    expect(refs.cellBox(1, 2)).toBe(box)
    expect(refs.cellInput(1, 2)).toBe(input)
    expect(refs.rowSelector(1)).toBe(row)
    expect(refs.colSelector(2)).toBe(col)
  })

  it('returns null for an unknown key', () => {
    const refs = createGridCellRefs()

    expect(refs.cellBox(9, 9)).toBeNull()
    expect(refs.cellInput(9, 9)).toBeNull()
    expect(refs.rowSelector(9)).toBeNull()
    expect(refs.colSelector(9)).toBeNull()
  })

  it('re-keys on update and clears the previous key', () => {
    const refs = createGridCellRefs()
    const box = cell('td')
    const life = refs.cellBoxRef(box, { ri: 0, ci: 0 })

    life?.update?.({ ri: 0, ci: 1 })

    expect(refs.cellBox(0, 0)).toBeNull()
    expect(refs.cellBox(0, 1)).toBe(box)
  })

  it('keeps the entry when update re-keys to the same index', () => {
    const refs = createGridCellRefs()
    const box = cell('td')
    const life = refs.cellBoxRef(box, { ri: 3, ci: 4 })

    life?.update?.({ ri: 3, ci: 4 })

    expect(refs.cellBox(3, 4)).toBe(box)
  })

  it('removes its own entry on destroy', () => {
    const refs = createGridCellRefs()
    const box = cell('td')
    const life = refs.cellBoxRef(box, { ri: 0, ci: 0 })

    life?.destroy?.()

    expect(refs.cellBox(0, 0)).toBeNull()
  })

  it('does not remove a re-keyed entry through a stale destroy', () => {
    const refs = createGridCellRefs()
    const stale = cell('td')
    const fresh = cell('td')
    const life = refs.cellBoxRef(stale, { ri: 0, ci: 0 })

    // A later instance takes the same key; the stale action must not delete it.
    refs.cellBoxRef(fresh, { ri: 0, ci: 0 })
    life?.destroy?.()

    expect(refs.cellBox(0, 0)).toBe(fresh)
  })

  it('keeps the cell box and its editor in separate stores', () => {
    const refs = createGridCellRefs()
    const box = cell('td')
    const input = document.createElement('textarea')

    refs.cellBoxRef(box, { ri: 0, ci: 0 })
    refs.cellInputRef(input, { ri: 0, ci: 0 })

    expect(refs.cellBox(0, 0)).toBe(box)
    expect(refs.cellInput(0, 0)).toBe(input)
  })
})

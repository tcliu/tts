import { describe, expect, it } from 'vitest'
import { useDocumentsDrawer } from './use-documents-drawer.svelte'
import type { DocumentsHandle } from './use-documents.svelte'

const documents = [
  { id: 'a', name: 'Alpha', content: 'a', updatedAt: 1 },
  { id: 'b', name: 'Beta', content: 'b', updatedAt: 2 },
]
const handle: Pick<DocumentsHandle, 'documents'> = { documents }

describe('useDocumentsDrawer', () => {
  it('starts closed, unfiltered, and lists every document', () => {
    const drawer = useDocumentsDrawer(handle)
    expect(drawer.drawerOpen).toBe(false)
    expect(drawer.documentSearch).toBe('')
    expect(drawer.visibleDocuments.map(doc => doc.id)).toEqual(['a', 'b'])
  })

  it('filters by case-insensitive name', () => {
    const drawer = useDocumentsDrawer(handle)
    drawer.documentSearch = 'ALP'
    expect(drawer.visibleDocuments.map(doc => doc.id)).toEqual(['a'])
    drawer.documentSearch = 'zzz'
    expect(drawer.visibleDocuments).toEqual([])
  })

  it('openDrawer opens and resets the search', () => {
    const drawer = useDocumentsDrawer(handle)
    drawer.documentSearch = 'zzz'
    drawer.openDrawer()
    expect(drawer.drawerOpen).toBe(true)
    expect(drawer.documentSearch).toBe('')
  })

  it('toggleDrawer flips state and resets the search only when opening', () => {
    const drawer = useDocumentsDrawer(handle)
    expect(drawer.toggleDrawer()).toBe(true)
    drawer.documentSearch = 'zzz'
    expect(drawer.toggleDrawer()).toBe(false)
    expect(drawer.documentSearch).toBe('zzz')
    expect(drawer.toggleDrawer()).toBe(true)
    expect(drawer.documentSearch).toBe('')
  })

  it('closeDrawer closes without touching the search', () => {
    const drawer = useDocumentsDrawer(handle)
    drawer.openDrawer()
    drawer.documentSearch = 'a'
    drawer.closeDrawer()
    expect(drawer.drawerOpen).toBe(false)
    expect(drawer.documentSearch).toBe('a')
  })
})

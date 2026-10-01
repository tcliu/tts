import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const pageSource = readFileSync('src/routes/[[docId]]/+page.svelte', 'utf-8')
const drawerSource = readFileSync('src/lib/components/DocumentsDrawer.svelte', 'utf-8')
const synthesisCacheSource = readFileSync('src/lib/use-synthesis-cache.svelte.ts', 'utf-8')

describe('doc route drawer layout contract', () => {
  it('renders the documents drawer regardless of drawerOpen state', () => {
    expect(pageSource).toContain('<DocumentsDrawer')
    expect(pageSource).not.toMatch(/\{#if\s+drawer\.drawerOpen\}[\s\S]*<DocumentsDrawer/)
  })

  it('keeps large screens docked by default but still lets the button toggle the drawer', () => {
    expect(pageSource).toContain('let dockedDrawerOpen = $state(true)')
    expect(pageSource).toContain('const drawerVisible = $derived(isDocked ? dockedDrawerOpen : drawer.drawerOpen)')
    expect(pageSource).toContain('<AppShell')
    expect(pageSource).toContain("mode={isDocked ? 'docked' : 'floating'}")
    expect(pageSource).toContain('open={drawerVisible}')
    expect(pageSource).toContain('ariaExpanded={drawerVisible}')
    expect(pageSource).toContain('dockedDrawerOpen = !dockedDrawerOpen')
    expect(drawerSource).not.toContain('-translate-x-full')
    expect(drawerSource).not.toContain('lg:pointer-events-none')
  })

  it('keeps the first paint docked and hides the pre-measure docked pane below lg', () => {
    expect(pageSource).toContain('let isDocked = $state(true)')
    expect(pageSource).toContain('@media (max-width: 63.999rem)')
    expect(pageSource).toContain(":global(.app-shell-pane[data-drawer-presentation='docked'])")
  })

  it('only autofocuses the drawer search in overlay mode', () => {
    expect(pageSource).toContain('const overlayDrawerOpen = $derived(!isDocked && drawer.drawerOpen)')
    expect(pageSource).toContain('if (!overlayDrawerOpen) {')
  })

  it('invalidates cache clears by the current scope segment instead of any document segment', () => {
    expect(pageSource).toContain('const synthesisCache = useSynthesisCache({')
    expect(synthesisCacheSource).toContain('function currentScopeSegment(')
    expect(synthesisCacheSource).toContain('const playbackSegment = deps.playback.currentSessionSegment')
    expect(synthesisCacheSource).toContain('function currentScopeInvalidatedByClearedKeys(')
    expect(synthesisCacheSource).toContain(
      'const shouldReset = keys.length > 0 && currentScopeInvalidatedByClearedKeys(keys)',
    )
  })
})

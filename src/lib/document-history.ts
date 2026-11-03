import { browser, dev } from '$app/env'
import { goto } from '$app/navigation'
import { resolve } from '$app/paths'

// Document navigation keeps each opened document in the URL as
// `{base}/{docId}` so the browser Back/Forward buttons move between documents.
// The single-page app keeps documents in localStorage, so the URL carries only
// the active document id (or the base path for a fresh buffer).

// SvelteKit 3 no longer exports `base` from `$app/paths`; `resolve()` is its
// replacement and still prefixes the configured base path.
function rootPath(): string {
  // An empty pathname resolves to the base-prefixed root (`/`, or `/base/`).
  return resolve('')
}

export function buildDocUrl(docId: string | null): string {
  const root = rootPath()
  if (!docId) {
    return root
  }
  const sep = root.endsWith('/') ? '' : '/'
  return `${root}${sep}${encodeURIComponent(docId)}`
}

export function parseDocId(): string | null {
  if (!browser || typeof window === 'undefined') {
    return null
  }
  const path = window.location.pathname
  // `resolve('')` keeps the base path's trailing slash; strip it so both `/`
  // and `/base` (with or without the slash) reduce to the same prefix.
  const root = rootPath().replace(/\/$/, '')
  const rest = path.startsWith(root) ? path.slice(root.length) : path
  let trimmed = rest.startsWith('/') ? rest.slice(1) : rest
  if (trimmed.endsWith('/') && trimmed.length > 1) {
    trimmed = trimmed.slice(0, -1)
  }
  if (trimmed === '') {
    return null
  }
  try {
    return decodeURIComponent(trimmed)
  } catch {
    return trimmed
  }
}

// Last-opened document id so auth/admin round-trips can return to the same
// doc: push/replace persist every slug update (cleared for a fresh buffer),
// and login/admin read it back from localStorage.
const LAST_DOC_KEY = 'tts:last-doc-id'

export function readLastDocId(): string | null {
  if (typeof localStorage === 'undefined') {
    return null
  }
  const raw = localStorage.getItem(LAST_DOC_KEY)
  return raw && raw.length > 0 ? raw : null
}

export function rememberDocId(docId: string | null): void {
  if (typeof localStorage === 'undefined') {
    return
  }
  if (docId) {
    localStorage.setItem(LAST_DOC_KEY, docId)
  } else {
    localStorage.removeItem(LAST_DOC_KEY)
  }
}

export function lastDocUrl(): string {
  return buildDocUrl(readLastDocId())
}

// Duplicate-entry guard: compare the requested id against the id the current
// URL resolves to, so base-path handling stays consistent with parseDocId.
function urlShowsDocId(docId: string | null): boolean {
  return parseDocId() === docId
}

// SvelteKit 3 owns the history entries its router created, so a raw
// `history.pushState`/`replaceState` desyncs it. Shallow navigation is the
// supported replacement: the single-page editor stays mounted (no `load`
// re-run, no remount) and the document id rides along as page state.
function navigateShallow(docId: string | null, replace: boolean): void {
  const url = buildDocUrl(docId)
  void goto(url, { shallow: true, replace, state: { docId: docId ?? null } }).catch(error => {
    // A rejected shallow navigation (no matching route, or a navigation that
    // started before the app booted) leaves the editor state authoritative and
    // only the URL stale; the id is already remembered, so the next document
    // navigation rewrites the URL. Surface it in dev instead of dropping it,
    // because a silent rejection is otherwise indistinguishable from success.
    if (dev) {
      console.warn(`document-history: shallow navigation to ${url} was rejected`, error)
    }
  })
}

export function pushDocHistory(docId: string | null): void {
  rememberDocId(docId)
  // Avoid stacking duplicate consecutive entries (e.g. re-opening the doc
  // already shown by the current URL).
  if (!browser || urlShowsDocId(docId)) {
    return
  }
  navigateShallow(docId, false)
}

export function replaceDocHistory(docId: string | null): void {
  rememberDocId(docId)
  if (!browser || urlShowsDocId(docId)) {
    return
  }
  navigateShallow(docId, true)
}

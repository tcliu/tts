#!/usr/bin/env node
// A clean svelte-check cache.
//
// `svelte-check` mirrors every component into generated `<Name>.svelte.ts` files
// under `.svelte-kit/.svelte-check/` and reuses them incrementally. Neither
// `svelte-kit sync` nor the checker prunes entries for components that have since
// been deleted, so a stale mirror keeps failing the gate with errors in files that
// no longer exist. Clear the cache before each run so `check` reports the tree
// that is actually on disk.
import { rmSync } from 'node:fs'
import { join } from 'node:path'

rmSync(join(process.cwd(), '.svelte-kit', '.svelte-check'), { recursive: true, force: true })

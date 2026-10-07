import { isProdRuntime } from '../profile'
import { D1_BINDING_NAME } from '../../d1-binding.mjs'
import { createD1Db, isD1Database, type D1DatabaseLike } from './d1'
import { createNeonDb } from './neon'
import { createSqliteDb } from './sqlite'
import { toDbError } from './errors'
import type { Db, DbKind } from './types'

// Database selector. One file per provider (`sqlite.ts`, `neon.ts`, `d1.ts`);
// this module owns backend resolution, caching, and the public surface the
// server uses. Add a provider by implementing the `Db` interface in its own
// file and adding one branch to `resolveDbConfig`.
export type { Db, DbKind, DbQuery, DbResult } from './types'
export { isUniqueViolation } from './errors'

// Cloudflare exposes vars and bindings (including the D1 database) on
// `event.platform.env`, never `process.env`. The request hook stashes it here;
// the object is stable for the isolate's lifetime, so one cell is correct and
// request-safe.
let platformEnv: Record<string, unknown> | null = null

export function setPlatformEnv(env: Record<string, unknown> | null | undefined): void {
  platformEnv = env ?? null
}

// Merge platform vars/bindings over `process.env` so `PROFILE` and the D1
// binding resolve the same way in production; an explicit `env` wins.
function resolveEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (env) return env
  // The platform env carries binding objects, so it is cast at this boundary.
  return platformEnv ? { ...process.env, ...(platformEnv as NodeJS.ProcessEnv) } : process.env
}

function getDatabaseUrl(env: NodeJS.ProcessEnv): string {
  return String(env.DATABASE_URL || '').trim()
}

// The D1 binding is exposed under the shared `D1_BINDING_NAME` — the same key
// the deploy renders into the generated wrangler config — so the runtime and the
// deploy cannot drift.
function getD1Binding(env: Record<string, unknown>): D1DatabaseLike | null {
  const value = env[D1_BINDING_NAME]
  return isD1Database(value) ? value : null
}

export interface DbConfig {
  kind: DbKind
  key: string
  create: () => Promise<Db>
}

// Production is Neon unless a D1 binding is the only backend; dev is always
// local SQLite.
export function resolveDbConfig(env?: NodeJS.ProcessEnv): DbConfig {
  const resolved = resolveEnv(env)
  const d1 = getD1Binding(resolved)
  if (isProdRuntime(resolved) && !getDatabaseUrl(resolved) && d1) {
    return { kind: 'd1', key: 'd1', create: async () => createD1Db(d1) }
  }
  if (isProdRuntime(resolved)) {
    return { kind: 'neon', key: 'neon', create: async () => createNeonDb() }
  }
  return { kind: 'sqlite', key: 'sqlite', create: createSqliteDb }
}

let cached: { key: string; db: Db } | null = null
let pending: { key: string; promise: Promise<Db> } | null = null

export async function getDb(env?: NodeJS.ProcessEnv): Promise<Db> {
  const config = resolveDbConfig(env)
  // D1 is stateless (no pool) and its binding can differ per request, so it is
  // never cached.
  if (config.kind === 'd1') {
    return config.create()
  }
  if (cached && cached.key === config.key) {
    return cached.db
  }
  // Coalesce concurrent initializations of the same backend only.
  if (pending && pending.key === config.key) {
    return pending.promise
  }
  const promise = (async () => {
    const db = await config.create().catch(error => {
      throw toDbError(error)
    })
    const previous = cached
    cached = { key: config.key, db }
    if (previous && previous.key !== config.key) {
      await previous.db.close().catch(() => {})
    }
    return db
  })()
  pending = { key: config.key, promise }
  try {
    return await promise
  } finally {
    if (pending?.promise === promise) {
      pending = null
    }
  }
}

export async function closeDb(): Promise<void> {
  // Settle an in-flight init first so a db it is about to cache is closed too,
  // not leaked past the reset.
  await pending?.promise.catch(() => {})
  pending = null
  const current = cached
  cached = null
  if (current) {
    await current.db.close()
  }
}

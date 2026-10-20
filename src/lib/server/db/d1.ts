import { isRowsReturningSql, toSqliteQuery } from '../../sql-rewrite.mjs'
import type { Db, DbQuery, DbResult } from './types'

// Cloudflare D1 provider (optional production backend; selected when a D1
// binding is present and no DATABASE_URL is configured). D1 has no interactive
// transactions, so `transaction` fails closed instead of running
// non-atomically; atomic work uses a single statement. Statements go through the
// shared SQLite translation (`toSqliteQuery`), so D1 and the local SQLite
// provider cannot drift.
export interface D1PreparedStatement {
  bind(...params: unknown[]): D1PreparedStatement
  all(): Promise<{ results?: unknown[] }>
  run(): Promise<{ meta?: { changes?: number | null } }>
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatement
}

export function isD1Database(value: unknown): value is D1DatabaseLike {
  return Boolean(value) && typeof (value as D1DatabaseLike).prepare === 'function'
}

export function createD1Db(database: D1DatabaseLike): Db {
  async function run<T>(sql: string, params: unknown[] = []): Promise<DbResult<T>> {
    const { text, values } = toSqliteQuery(sql, params)
    if (isRowsReturningSql(sql)) {
      const outcome = await database
        .prepare(text)
        .bind(...values)
        .all()
      const rows = (outcome.results ?? []) as T[]
      return { rows, rowCount: rows.length }
    }
    const outcome = await database
      .prepare(text)
      .bind(...values)
      .run()
    return { rows: [], rowCount: outcome.meta?.changes ?? null }
  }

  return {
    kind: 'd1',
    query: run,
    // D1 has no interactive transactions, so a multi-statement `transaction`
    // cannot be atomic and would silently weaken callers' invariants (the
    // per-user document quota). Fail closed; atomic work uses a single
    // statement instead.
    transaction<T>(_fn: (query: DbQuery) => Promise<T>): Promise<T> {
      return Promise.reject(
        new Error('D1 does not support interactive transactions; use a single atomic statement'),
      )
    },
    async close(): Promise<void> {},
  }
}

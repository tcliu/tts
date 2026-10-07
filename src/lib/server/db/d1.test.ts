import { describe, expect, it } from 'vitest'
import { createD1Db, type D1DatabaseLike, type D1PreparedStatement } from './d1'

interface Call {
  sql: string
  params: unknown[]
  mode: 'all' | 'run'
}

// Records every prepared statement and its bound values, and answers with the
// shape the caller expects.
function recordingDatabase(calls: Call[]): D1DatabaseLike {
  const statement = (sql: string, mode: 'all' | 'run') => {
    let bound: unknown[] = []
    const prepared: D1PreparedStatement = {
      bind(...params: unknown[]) {
        bound = params
        return prepared
      },
      async all() {
        calls.push({ sql, params: bound, mode })
        return { results: [{ id: 'row' }] }
      },
      async run() {
        calls.push({ sql, params: bound, mode })
        return { meta: { changes: 3 } }
      },
    }
    return prepared
  }
  return {
    prepare(sql: string) {
      return statement(sql, /^\s*(select|with\b)/i.test(sql) || /returning\b/i.test(sql) ? 'all' : 'run')
    },
  }
}

describe('d1 provider', () => {
  it('binds a repeated $n once per occurrence in appearance order', async () => {
    const calls: Call[] = []
    const db = createD1Db(recordingDatabase(calls))
    await db.query('insert into t (a, b) select $1, $2 where a = $1 returning id', ['u', 'name'])
    expect(calls).toHaveLength(1)
    expect(calls[0].sql).toBe('insert into t (a, b) select ?, ? where a = ? returning id')
    expect(calls[0].params).toEqual(['u', 'name', 'u'])
    expect(calls[0].mode).toBe('all')
  })

  it('rewrites now() and coerces booleans, dates, and undefined', async () => {
    const calls: Call[] = []
    const db = createD1Db(recordingDatabase(calls))
    const when = new Date('2024-01-02T03:04:05.000Z')
    await db.query('insert into t (a, b, c, d, e) values ($1, $2, $3, $4, now())', [true, when, undefined, 1])
    expect(calls[0].sql).toContain("strftime('%Y-%m-%dT%H:%M:%fZ','now')")
    expect(calls[0].params).toEqual([1, when.toISOString(), null, 1])
  })

  it('maps rowCount from meta.changes for a write', async () => {
    const calls: Call[] = []
    const db = createD1Db(recordingDatabase(calls))
    const result = await db.query('update t set a = 1')
    expect(calls[0].mode).toBe('run')
    expect(result).toEqual({ rows: [], rowCount: 3 })
  })

  it('fails closed on interactive transactions', async () => {
    const db = createD1Db(recordingDatabase([]))
    await expect(db.transaction(async () => 'x')).rejects.toThrow(/interactive transactions/)
  })
})

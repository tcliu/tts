import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }))
vi.mock('./db', () => ({ getDb }))
vi.mock('./admin-properties', () => ({ getDocumentMaxPerUser: () => 7 }))

import { DocumentQuotaError, upsertUserDocument } from './documents'

type Row = Record<string, unknown>

// A Db double that records the statements a backend path issues and answers
// them from a per-test script. The SQLite path has real-database tests in
// documents.test.ts; this file covers the Neon and D1 branches those cannot
// reach locally. Each statement records whether it ran inside
// `db.transaction`, so a regression that moves the lock or the read-modify-write
// out of the transaction fails the test instead of passing silently.
function fakeDb(kind: 'd1' | 'neon' | 'sqlite', answer: (sql: string, params?: unknown[]) => Row[]) {
  const statements: { sql: string; params?: unknown[]; inTransaction: boolean }[] = []
  let inTransaction = false
  const query = async (sql: string, params?: unknown[]) => {
    statements.push({ sql, params, inTransaction })
    const rows = answer(sql, params)
    return { rows, rowCount: rows.length }
  }
  const db = {
    kind,
    query,
    transaction: async <T>(fn: (q: typeof query) => Promise<T>): Promise<T> => {
      inTransaction = true
      try {
        return await fn(query)
      } finally {
        inTransaction = false
      }
    },
    close: async () => {},
  }
  return { db, statements }
}

const document = { id: 'doc1', name: 'Notes', content: 'x', updatedAt: 1000 }
const savedRow = { id: 'doc1', name: 'Notes', content: 'x', updated_at: 1000 }

function neonAnswer(sql: string, total: number): Row[] {
  if (sql.includes('for update')) return [{ id: 1 }]
  if (sql.includes('select id from user_documents')) return []
  if (sql.includes('count(*)')) return [{ total }]
  return [savedRow]
}

beforeEach(() => {
  getDb.mockReset()
})

describe('upsertUserDocument backend paths', () => {
  it('runs the whole Neon write inside one transaction behind the row lock', async () => {
    const { db, statements } = fakeDb('neon', sql => neonAnswer(sql, 0))
    getDb.mockResolvedValue(db)

    await expect(upsertUserDocument(1, document)).resolves.toMatchObject({ id: 'doc1' })

    expect(statements[0]?.sql).toContain('select id from users where id = $1 for update')
    expect(statements.every(statement => statement.inTransaction)).toBe(true)
  })

  it('rejects a Neon write over quota before inserting', async () => {
    const { db, statements } = fakeDb('neon', sql => neonAnswer(sql, 7))
    getDb.mockResolvedValue(db)

    await expect(upsertUserDocument(1, document)).rejects.toThrow(DocumentQuotaError)
    expect(statements.some(statement => statement.sql.includes('insert into'))).toBe(false)
  })

  it('upserts a D1 document in one quota-checking statement outside a transaction', async () => {
    const { db, statements } = fakeDb('d1', () => [savedRow])
    getDb.mockResolvedValue(db)

    await expect(upsertUserDocument(1, document)).resolves.toMatchObject({ id: 'doc1' })

    expect(statements).toHaveLength(1)
    expect(statements[0]?.sql).toContain('insert into user_documents')
    expect(statements[0]?.sql).toContain('where (select count(*)')
    expect(statements[0]?.inTransaction).toBe(false)
    // The quota travels as a parameter so the statement stays portable.
    expect(statements[0]?.params?.at(-1)).toBe(7)
  })

  it('maps an empty insert result to the quota error', async () => {
    const { db } = fakeDb('neon', sql => (sql.includes('insert into') ? [] : neonAnswer(sql, 0)))
    getDb.mockResolvedValue(db)

    await expect(upsertUserDocument(1, document)).rejects.toThrow(DocumentQuotaError)
  })
})

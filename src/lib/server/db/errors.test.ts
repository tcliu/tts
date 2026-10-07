import { describe, expect, it } from 'vitest'
import { isUniqueViolation, toDbError } from './errors'

describe('isUniqueViolation', () => {
  it('recognizes SQLite and Postgres unique-violation codes', () => {
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBe(true)
    expect(isUniqueViolation({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' })).toBe(true)
    expect(isUniqueViolation({ code: '23505' })).toBe(true)
  })

  it('falls back to the SQLite message and rejects unrelated errors', () => {
    expect(isUniqueViolation(new Error('UNIQUE constraint failed: users.username'))).toBe(true)
    expect(isUniqueViolation(new Error('syntax error'))).toBe(false)
    expect(isUniqueViolation(null)).toBe(false)
  })
})

describe('toDbError', () => {
  it('passes an Error through unchanged', () => {
    const error = new Error('boom')
    expect(toDbError(error)).toBe(error)
  })

  it('wraps a non-Error value with the cause preserved', () => {
    const event = { type: 'error' }
    const error = toDbError(event)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toBe('Database unavailable')
    expect(error.cause).toBe(event)
  })
})

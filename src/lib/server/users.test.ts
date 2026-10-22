import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from './db'
import { createUser, findUserByCredentials, findUserById } from './users'

let sqlitePath = ''
let savedSqlitePath: string | undefined

beforeEach(async () => {
  savedSqlitePath = process.env.SQLITE_PATH
  sqlitePath = path.join(await mkdtemp(path.join(tmpdir(), 'users-')), 'test.sqlite')
  process.env.SQLITE_PATH = sqlitePath
})

afterEach(async () => {
  await closeDb()
  if (savedSqlitePath === undefined) {
    delete process.env.SQLITE_PATH
  } else {
    process.env.SQLITE_PATH = savedSqlitePath
  }
  await rm(path.dirname(sqlitePath), { recursive: true, force: true })
})

async function insertWithStatus(username: string, status: string): Promise<number> {
  const db = await getDb()
  // A database that predates the status check constraint can hold any value;
  // relax the constraint so the test can model that stale row.
  await db.query('pragma ignore_check_constraints = on')
  const result = await db.query<{ id: number }>(
    'insert into users (username, email, password_hash, status) values ($1, $2, $3, $4) returning id',
    [username, `${username}@example.com`, 'hash', status],
  )
  return Number(result.rows[0]?.id)
}

describe('user status resolution', () => {
  it('fails closed: only the active status reads as active', async () => {
    const activeId = await insertWithStatus('activeuser', 'active')
    const inactiveId = await insertWithStatus('inactiveuser', 'inactive')
    const staleId = await insertWithStatus('staleuser', 'bogus')

    expect((await findUserById(activeId))?.status).toBe('active')
    expect((await findUserById(inactiveId))?.status).toBe('inactive')
    expect((await findUserById(staleId))?.status).toBe('inactive')
  })

  it('rejects a stale non-active status on the credentials path', async () => {
    const created = await createUser({
      username: 'stalecred',
      email: 'stalecred@example.com',
      password: 's3cret-password',
    })
    const db = await getDb()
    await db.query('pragma ignore_check_constraints = on')
    await db.query('update users set status = $1 where id = $2', ['bogus', created.id])

    await expect(findUserByCredentials('stalecred', 's3cret-password')).resolves.toBeNull()
  })
})

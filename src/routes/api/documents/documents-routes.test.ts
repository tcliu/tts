import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '#lib/server/db/index.js'
import { createUser } from '#lib/server/users.js'
import { createRouteEvent, jsonBody, routeHandler } from '../../../test/route-event'
import { DELETE as deleteRoute, GET as getRoute, PUT as putRoute } from './+server'

const GET = routeHandler(getRoute)
const PUT = routeHandler(putRoute)
const DELETE = routeHandler(deleteRoute)

interface ErrorBody {
  error: string
}

interface ListBody {
  documents: Array<{ id: string; name: string; content: string; updated_at: number }>
}

type LocalsUser = { id: number; username: string; email: string }

let sqlitePath = ''
let savedSqlitePath: string | undefined
let savedQuota: string | undefined

beforeEach(async () => {
  savedSqlitePath = process.env.SQLITE_PATH
  sqlitePath = path.join(await mkdtemp(path.join(tmpdir(), 'document-routes-')), 'test.sqlite')
  process.env.SQLITE_PATH = sqlitePath
  savedQuota = process.env.DOCUMENT_MAX_PER_USER
  delete process.env.DOCUMENT_MAX_PER_USER
})

afterEach(async () => {
  await closeDb()
  if (savedSqlitePath === undefined) delete process.env.SQLITE_PATH
  else process.env.SQLITE_PATH = savedSqlitePath
  if (savedQuota === undefined) delete process.env.DOCUMENT_MAX_PER_USER
  else process.env.DOCUMENT_MAX_PER_USER = savedQuota
  await rm(path.dirname(sqlitePath), { recursive: true, force: true })
})

async function newUser(username: string): Promise<LocalsUser> {
  const user = await createUser({ username, email: `${username}@example.com`, password: 'password-123' })
  return { id: user.id, username: user.username, email: user.email }
}

function saveDocument(user: LocalsUser, document: Record<string, unknown>): Promise<Response> {
  return PUT(
    createRouteEvent({
      method: 'PUT',
      path: '/api/documents',
      clientAddress: '203.0.113.60',
      user,
      body: document,
    }).event,
  )
}

describe('/api/documents', () => {
  it('requires a session on every method', async () => {
    const read = await GET(createRouteEvent({ method: 'GET', path: '/api/documents' }).event)
    const write = await PUT(createRouteEvent({ method: 'PUT', path: '/api/documents', body: {} }).event)
    const remove = await DELETE(
      createRouteEvent({ method: 'DELETE', path: '/api/documents?id=x' }).event,
    )

    expect(read.status).toBe(401)
    expect(write.status).toBe(401)
    expect(remove.status).toBe(401)
  })

  it('round-trips a document on the snake_case wire and lists it', async () => {
    const user = await newUser('writer')
    const saved = await saveDocument(user, { id: 'doc1', name: 'Notes', content: 'hello', updated_at: 1000 })

    expect(saved.status).toBe(200)
    expect(await jsonBody<{ document: { id: string; updated_at: number } }>(saved)).toEqual({
      document: { id: 'doc1', name: 'Notes', content: 'hello', updated_at: 1000 },
    })

    const listed = await GET(createRouteEvent({ method: 'GET', path: '/api/documents', user }).event)
    expect((await jsonBody<ListBody>(listed)).documents.map(document => document.id)).toEqual(['doc1'])
  })

  it('rejects an invalid payload with the stable field code', async () => {
    const user = await newUser('validator')
    const response = await saveDocument(user, { id: '', name: 'Notes', content: '', updated_at: 1 })

    expect(response.status).toBe(400)
    expect(await jsonBody<ErrorBody>(response)).toEqual({ error: 'document_id_required' })
  })

  it('returns the quota code once the per-user limit is reached', async () => {
    process.env.DOCUMENT_MAX_PER_USER = '1'
    const user = await newUser('quota')
    expect((await saveDocument(user, { id: 'one', name: 'A', content: '', updated_at: 1 })).status).toBe(200)

    const overQuota = await saveDocument(user, { id: 'two', name: 'B', content: '', updated_at: 2 })

    expect(overQuota.status).toBe(409)
    expect(await jsonBody<ErrorBody>(overQuota)).toEqual({ error: 'document_quota_exceeded' })
    // An update to an existing id never counts against the quota.
    expect((await saveDocument(user, { id: 'one', name: 'A2', content: 'x', updated_at: 3 })).status).toBe(200)
  })

  it('scopes delete to the owner and reports a missing id', async () => {
    const owner = await newUser('owner')
    const other = await newUser('other')
    await saveDocument(owner, { id: 'shared-id', name: 'Mine', content: '', updated_at: 1 })
    await saveDocument(other, { id: 'shared-id', name: 'Theirs', content: '', updated_at: 1 })

    const foreign = await DELETE(
      createRouteEvent({ method: 'DELETE', path: '/api/documents?id=missing', user: other }).event,
    )
    expect(foreign.status).toBe(404)

    const own = await DELETE(
      createRouteEvent({ method: 'DELETE', path: '/api/documents?id=shared-id', user: owner }).event,
    )
    expect(own.status).toBe(200)

    const remaining = await GET(createRouteEvent({ method: 'GET', path: '/api/documents', user: other }).event)
    expect((await jsonBody<ListBody>(remaining)).documents.map(document => document.content)).toEqual([''])
  })
})

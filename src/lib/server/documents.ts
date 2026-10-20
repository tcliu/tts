import { getDocumentMaxPerUser } from './admin-properties'
import { getDb, type Db } from './db'

export interface UserDocument {
  id: string
  name: string
  content: string
  updatedAt: number
}

export const MAX_DOCUMENT_ID_LENGTH = 64
export const MAX_DOCUMENT_NAME_LENGTH = 200
export const MAX_DOCUMENT_CONTENT_LENGTH = 1_000_000
export class DocumentValidationError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'DocumentValidationError'
    this.code = code
  }
}

export class DocumentQuotaError extends Error {
  constructor() {
    super('document quota exceeded')
    this.name = 'DocumentQuotaError'
  }
}

interface UserDocumentRow {
  id: string
  name: string
  content: string
  updated_at: number
}

function toUserDocument(row: UserDocumentRow): UserDocument {
  return { id: row.id, name: row.name, content: row.content, updatedAt: Number(row.updated_at) }
}

export function normalizeDocumentId(value: unknown): string {
  if (typeof value !== 'string') {
    throw new DocumentValidationError('document_id_required', 'document id is required')
  }
  const id = value.trim()
  if (!id) {
    throw new DocumentValidationError('document_id_required', 'document id is required')
  }
  if (id.length > MAX_DOCUMENT_ID_LENGTH) {
    throw new DocumentValidationError(
      'document_id_too_long',
      `document id must not exceed ${MAX_DOCUMENT_ID_LENGTH} characters`,
    )
  }
  return id
}

export function normalizeDocumentName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new DocumentValidationError('document_name_required', 'document name is required')
  }
  const name = value.trim()
  if (!name) {
    throw new DocumentValidationError('document_name_required', 'document name is required')
  }
  if (name.length > MAX_DOCUMENT_NAME_LENGTH) {
    throw new DocumentValidationError(
      'document_name_too_long',
      `document name must not exceed ${MAX_DOCUMENT_NAME_LENGTH} characters`,
    )
  }
  return name
}

export function normalizeDocumentContent(value: unknown): string {
  if (typeof value !== 'string') {
    throw new DocumentValidationError('document_content_invalid', 'document content must be a string')
  }
  if (value.length > MAX_DOCUMENT_CONTENT_LENGTH) {
    throw new DocumentValidationError(
      'document_content_too_long',
      `document content must not exceed ${MAX_DOCUMENT_CONTENT_LENGTH} characters`,
    )
  }
  return value
}

export function normalizeDocumentUpdatedAt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new DocumentValidationError('document_updated_at_invalid', 'document updated_at must be a valid timestamp')
  }
  return Math.floor(value)
}

export async function listUserDocuments(userId: number): Promise<UserDocument[]> {
  const db = await getDb()
  const result = await db.query<UserDocumentRow>(
    'select id, name, content, updated_at from user_documents where user_id = $1 order by updated_at desc limit $2',
    [userId, getDocumentMaxPerUser()],
  )
  return result.rows.map(toUserDocument)
}

type NormalizedDocument = Pick<UserDocument, 'id' | 'name' | 'content' | 'updatedAt'>

// D1 has no interactive transactions, so it relies on one statement that both
// enforces the quota and upserts; D1 serializes writes, which makes the count
// subquery race-free there. The transactional path below serves the backends
// that can interleave writers.
async function upsertAtomically(
  db: Db,
  userId: number,
  document: NormalizedDocument,
  quota: number,
): Promise<UserDocument> {
  const result = await db.query<UserDocumentRow>(
    `insert into user_documents (user_id, id, name, content, updated_at)
     select $1, $2, $3, $4, $5
     where (select count(*) from user_documents where user_id = $1) < $6
        or exists (select 1 from user_documents where user_id = $1 and id = $2)
     on conflict (user_id, id) do update set name = excluded.name, content = excluded.content, updated_at = excluded.updated_at
     returning id, name, content, updated_at`,
    [userId, document.id, document.name, document.content, document.updatedAt, quota],
  )
  const row = result.rows[0]
  if (!row) {
    throw new DocumentQuotaError()
  }
  return toUserDocument(row)
}

export async function upsertUserDocument(
  userId: number,
  input: { id: unknown; name: unknown; content: unknown; updatedAt: unknown },
): Promise<UserDocument> {
  const { id, name, content, updatedAt } = input
  const document: NormalizedDocument = {
    id: normalizeDocumentId(id),
    name: normalizeDocumentName(name),
    content: normalizeDocumentContent(content),
    updatedAt: normalizeDocumentUpdatedAt(updatedAt),
  }
  const db = await getDb()
  if (db.kind === 'd1') {
    return upsertAtomically(db, userId, document, getDocumentMaxPerUser())
  }
  // The quota count and the write must see one snapshot: two concurrent saves of
  // different ids otherwise both pass the count on a READ COMMITTED backend and
  // exceed the quota. Postgres needs the row lock to serialize them; SQLite gets
  // the same guarantee from its single serialized connection and cannot express
  // `for update`.
  return db.transaction(async query => {
    if (db.kind === 'neon') {
      await query('select id from users where id = $1 for update', [userId])
    }
    const existing = await query<{ id: string }>(
      'select id from user_documents where user_id = $1 and id = $2',
      [userId, document.id],
    )
    if (!existing.rows[0]) {
      const counted = await query<{ total: number }>(
        'select count(*) as total from user_documents where user_id = $1',
        [userId],
      )
      if (Number(counted.rows[0]?.total ?? 0) >= getDocumentMaxPerUser()) {
        throw new DocumentQuotaError()
      }
    }
    const result = await query<UserDocumentRow>(
      `insert into user_documents (user_id, id, name, content, updated_at)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id, id) do update set name = excluded.name, content = excluded.content, updated_at = excluded.updated_at
       returning id, name, content, updated_at`,
      [userId, document.id, document.name, document.content, document.updatedAt],
    )
    const row = result.rows[0]
    if (!row) {
      throw new DocumentQuotaError()
    }
    return toUserDocument(row)
  })
}

export async function deleteUserDocument(userId: number, id: unknown): Promise<boolean> {
  const documentId = normalizeDocumentId(id)
  const db = await getDb()
  const result = await db.query('delete from user_documents where user_id = $1 and id = $2', [userId, documentId])
  return (result.rowCount ?? 0) > 0
}

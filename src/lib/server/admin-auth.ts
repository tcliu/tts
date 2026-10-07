import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { RequestEvent } from '@sveltejs/kit'
import { getLoginMaxAttempts, getLoginWindowMs } from './admin-properties'
import { getDb } from './db'
import { isProdRuntime } from './profile'

export const ADMIN_SESSION_COOKIE = 'tts-admin-session'
export const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 24
export const ADMIN_SESSION_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const ADMIN_SESSION_REMEMBER_MAX_AGE = 60 * 60 * 24 * 30

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, (error, derivedKey) => {
      if (error) reject(error)
      else resolve(derivedKey)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scryptAsync(password, salt, 32)
  return `scrypt$${salt.toString('base64')}$${derived.toString('base64')}`
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const parts = hash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const salt = Buffer.from(parts[1], 'base64')
  const expected = Buffer.from(parts[2], 'base64')
  if (salt.length !== 16 || expected.length !== 32) return false
  const actual = await scryptAsync(password, salt, expected.length)
  return timingSafeEqual(actual, expected)
}

function sessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim()
  if (explicit) return explicit
  if (isProdRuntime()) throw new Error('SESSION_SECRET must be set in production')
  return 'dev-session-secret'
}

export function getAdminUsername(): string {
  return (process.env.ADMIN_USERNAME || '').trim() || 'admin'
}

let plainPasswordHash: Promise<string> | null = null

async function readAdminPassword(): Promise<{ hash: string | null; configured: boolean }> {
  const hash = (process.env.ADMIN_PASSWORD_HASH || '').trim()
  if (hash) return { hash, configured: true }
  const plain = (process.env.ADMIN_PASSWORD || '').trim()
  if (plain) {
    plainPasswordHash ??= hashPassword(plain)
    return { hash: await plainPasswordHash, configured: true }
  }
  return { hash: null, configured: false }
}

export async function isAdminConfigured(): Promise<boolean> {
  return (await readAdminPassword()).configured
}

export async function verifyAdminCredentials(username: string, password: string): Promise<boolean> {
  const { hash } = await readAdminPassword()
  if (!hash) return false
  return username === getAdminUsername() && (await verifyPassword(password, hash))
}

export function credentialFingerprint(): string {
  const material = [
    (process.env.ADMIN_USERNAME || '').trim(),
    (process.env.ADMIN_PASSWORD_HASH || '').trim(),
    (process.env.ADMIN_PASSWORD || '').trim(),
  ].join('|')
  return createHash('sha256').update(material, 'utf8').digest('base64url').slice(0, 22)
}

export function createSessionToken(ttlMs = ADMIN_SESSION_TTL_MS): string {
  const payload = JSON.stringify({ exp: Date.now() + ttlMs, cred: credentialFingerprint() })
  const body = Buffer.from(payload, 'utf8').toString('base64url')
  const signature = createHmac('sha256', sessionSecret()).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function verifySessionToken(token: string | null | undefined): boolean {
  if (!token) return false
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const [body, signature] = parts
  if (!body || !signature) return false
  const expected = createHmac('sha256', sessionSecret()).update(body).digest('base64url')
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
    return false
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { exp?: unknown; cred?: unknown }
    return typeof payload.exp === 'number' && payload.exp > Date.now() && payload.cred === credentialFingerprint()
  } catch {
    return false
  }
}

export function isAdminSession(event: Pick<RequestEvent, 'cookies'>): boolean {
  return verifySessionToken(event.cookies.get(ADMIN_SESSION_COOKIE))
}

export async function isLoginRateLimited(ip: string): Promise<boolean> {
  const result = await (
    await getDb()
  ).query<{ count: number; reset_at: number }>('select count, reset_at from login_attempts where ip = $1', [ip])
  const bucket = result.rows[0]
  return !!bucket && Date.now() < Number(bucket.reset_at) && Number(bucket.count) >= getLoginMaxAttempts()
}

export async function recordLoginAttempt(ip: string): Promise<void> {
  const windowMs = getLoginWindowMs()
  const resetAt = Date.now() + windowMs
  const db = await getDb()
  // Single atomic upsert (D1 has no interactive transactions): a first attempt,
  // or one whose window has expired, resets the count to 1; otherwise it
  // increments. `excluded.reset_at - $3` is the current time, so the comparison
  // needs no repeated placeholder.
  await db.query(
    `insert into login_attempts (ip, count, reset_at)
     values ($1, 1, $2)
     on conflict (ip) do update set
       count = case when login_attempts.reset_at <= excluded.reset_at - $3 then 1 else login_attempts.count + 1 end,
       reset_at = case when login_attempts.reset_at <= excluded.reset_at - $3 then excluded.reset_at else login_attempts.reset_at end`,
    [ip, resetAt, windowMs],
  )
}

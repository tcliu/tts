import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export type PropertySource = 'file' | 'environment' | 'default'
export type PropertyKind = 'number' | 'boolean'

export interface PropertyDefinition {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  kind: PropertyKind
  defaultValue: number | boolean
  min?: number
  max?: number
}

export interface AdminProperty extends PropertyDefinition {
  value: number | boolean
  source: PropertySource
}

export const PROPERTY_DEFINITIONS: PropertyDefinition[] = [
  {
    key: 'app_active',
    labelKey: 'admin.propAppActiveLabel',
    descriptionKey: 'admin.propAppActiveDesc',
    envKey: 'APP_ACTIVE',
    kind: 'boolean',
    defaultValue: true,
  },
  {
    key: 'tts_rate_limit_max',
    labelKey: 'admin.propRateLimitMaxLabel',
    descriptionKey: 'admin.propRateLimitMaxDesc',
    envKey: 'TTS_RATE_LIMIT_MAX',
    kind: 'number',
    defaultValue: 60,
    min: 1,
    max: 10000,
  },
  {
    key: 'tts_max_text_length',
    labelKey: 'admin.propMaxTextLengthLabel',
    descriptionKey: 'admin.propMaxTextLengthDesc',
    envKey: 'TTS_MAX_TEXT_LENGTH',
    kind: 'number',
    defaultValue: 2000,
    min: 1,
    max: 10000,
  },
  {
    key: 'tts_cache_ttl_ms',
    labelKey: 'admin.propCacheTtlLabel',
    descriptionKey: 'admin.propCacheTtlDesc',
    envKey: 'TTS_CACHE_TTL_MS',
    kind: 'number',
    defaultValue: 7 * 24 * 60 * 60 * 1000,
    min: 60 * 1000,
    max: 365 * 24 * 60 * 60 * 1000,
  },
  {
    key: 'tts_cache_max_entries',
    labelKey: 'admin.propCacheMaxEntriesLabel',
    descriptionKey: 'admin.propCacheMaxEntriesDesc',
    envKey: 'TTS_CACHE_MAX_ENTRIES',
    kind: 'number',
    defaultValue: 500,
    min: 1,
    max: 100000,
  },
  {
    key: 'tts_cache_max_bytes',
    labelKey: 'admin.propCacheMaxBytesLabel',
    descriptionKey: 'admin.propCacheMaxBytesDesc',
    envKey: 'TTS_CACHE_MAX_BYTES',
    kind: 'number',
    defaultValue: 200 * 1024 * 1024,
    min: 1024 * 1024,
    max: 10 * 1024 * 1024 * 1024,
  },
  {
    key: 'edge_tts_timeout_ms',
    labelKey: 'admin.propEdgeTtsTimeoutLabel',
    descriptionKey: 'admin.propEdgeTtsTimeoutDesc',
    envKey: 'EDGE_TTS_TIMEOUT_MS',
    kind: 'number',
    defaultValue: 30_000,
    min: 1000,
    max: 120_000,
  },
  {
    key: 'auth_password_min_length',
    labelKey: 'admin.propPasswordMinLengthLabel',
    descriptionKey: 'admin.propPasswordMinLengthDesc',
    envKey: 'AUTH_PASSWORD_MIN_LENGTH',
    kind: 'number',
    defaultValue: 8,
    min: 4,
    max: 128,
  },
  {
    key: 'auth_login_max_attempts',
    labelKey: 'admin.propLoginMaxAttemptsLabel',
    descriptionKey: 'admin.propLoginMaxAttemptsDesc',
    envKey: 'AUTH_LOGIN_MAX_ATTEMPTS',
    kind: 'number',
    defaultValue: 5,
    min: 1,
    max: 1000,
  },
  {
    key: 'auth_login_window_ms',
    labelKey: 'admin.propLoginWindowLabel',
    descriptionKey: 'admin.propLoginWindowDesc',
    envKey: 'AUTH_LOGIN_WINDOW_MS',
    kind: 'number',
    defaultValue: 15 * 60 * 1000,
    min: 1000,
    max: 24 * 60 * 60 * 1000,
  },
]

function getDefinition(key: string): PropertyDefinition | undefined {
  return PROPERTY_DEFINITIONS.find(definition => definition.key === key)
}

export function assertKnownPropertyKey(key: string): PropertyDefinition {
  const definition = getDefinition(key)
  if (!definition) {
    throw new Error(`Unknown property: ${key}`)
  }
  return definition
}

function propertiesFile(): string {
  const override = (process.env.TTS_PROPERTIES_FILE || '').trim()
  if (override) return override
  if (process.env.VERCEL === '1') return path.resolve('/tmp', '.data', 'admin-properties.json')
  return path.resolve(process.cwd(), '.data', 'admin-properties.json')
}

// Hot synthesis-path getters (`rate-limit`, `edge-tts`, `tts-cache`) read through
// this cache, so keep the window generous: a sync `readFileSync` happens at
// most once per window per process, and `setPropertyValues` invalidates it.
const FILE_CACHE_TTL_MS = 30_000
let fileCache: { values: Record<string, unknown>; expiresAt: number } | null = null

function readFileValues(): Record<string, unknown> {
  const now = Date.now()
  if (fileCache && now < fileCache.expiresAt) {
    return fileCache.values
  }
  let values: Record<string, unknown> = {}
  try {
    const raw = readFileSync(propertiesFile(), 'utf-8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      values = parsed as Record<string, unknown>
    }
  } catch {
    values = {}
  }
  fileCache = { values, expiresAt: now + FILE_CACHE_TTL_MS }
  return values
}

function readNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function isInRange(definition: PropertyDefinition, value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= (definition.min ?? Number.NEGATIVE_INFINITY) &&
    value <= (definition.max ?? Number.POSITIVE_INFINITY)
  )
}

// Boolean values are stored as JSON booleans in the file; environment values
// use the usual truthy/falsy spellings. Anything unrecognized falls back so a
// typo never silently changes behavior.
const TRUE_VALUES = ['1', 'true', 'yes', 'on']
const FALSE_VALUES = ['0', 'false', 'no', 'off']

function readBoolean(raw: string | undefined): boolean | null {
  if (raw === undefined) {
    return null
  }
  const trimmed = raw.trim().toLowerCase()
  if (TRUE_VALUES.includes(trimmed)) {
    return true
  }
  if (FALSE_VALUES.includes(trimmed)) {
    return false
  }
  return null
}

function effectiveValue(definition: PropertyDefinition): { value: number | boolean; source: PropertySource } {
  const stored = readFileValues()[definition.key]
  if (definition.kind === 'boolean') {
    if (typeof stored === 'boolean') {
      return { value: stored, source: 'file' }
    }
    const envValue = readBoolean(process.env[definition.envKey])
    if (envValue !== null) {
      return { value: envValue, source: 'environment' }
    }
    return { value: definition.defaultValue, source: 'default' }
  }
  if (typeof stored === 'number' && isInRange(definition, stored)) {
    return { value: stored, source: 'file' }
  }
  const envValue = readNumber(process.env[definition.envKey])
  if (envValue !== null && isInRange(definition, envValue)) {
    return { value: envValue, source: 'environment' }
  }
  return { value: definition.defaultValue, source: 'default' }
}

function getNumberValue(key: string): number {
  const value = effectiveValue(assertKnownPropertyKey(key)).value
  if (typeof value !== 'number') {
    throw new Error(`Property ${key} is not a number`)
  }
  return value
}

function getBooleanValue(key: string): boolean {
  const value = effectiveValue(assertKnownPropertyKey(key)).value
  if (typeof value !== 'boolean') {
    throw new Error(`Property ${key} is not a boolean`)
  }
  return value
}

export function listProperties(): AdminProperty[] {
  return PROPERTY_DEFINITIONS.map(definition => ({ ...definition, ...effectiveValue(definition) }))
}

export type PropertyValidationReason = 'unknown' | 'integer' | 'range' | 'invalid'

export class PropertyValidationError extends Error {
  readonly reason: PropertyValidationReason
  readonly propertyKey: string
  constructor(reason: PropertyValidationReason, propertyKey: string) {
    super(reason === 'unknown' ? `Unknown property: ${propertyKey}` : reason)
    this.name = 'PropertyValidationError'
    this.reason = reason
    this.propertyKey = propertyKey
  }
}

export function validatePropertyValue(key: string, value: unknown): number | boolean {
  const definition = getDefinition(key)
  if (!definition) {
    throw new PropertyValidationError('unknown', key)
  }
  if (definition.kind === 'boolean') {
    if (typeof value === 'boolean') {
      return value
    }
    const parsed = typeof value === 'string' ? readBoolean(value) : value === 0 || value === 1 ? value === 1 : null
    if (parsed === null) {
      throw new PropertyValidationError('invalid', key)
    }
    return parsed
  }
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  if (!Number.isInteger(parsed)) {
    throw new PropertyValidationError('integer', key)
  }
  if (parsed < (definition.min ?? Number.NEGATIVE_INFINITY) || parsed > (definition.max ?? Number.POSITIVE_INFINITY)) {
    throw new PropertyValidationError('range', key)
  }
  return parsed
}

export async function setPropertyValues(
  updates: Array<{ key: string; value: number | boolean | null }>,
): Promise<AdminProperty[]> {
  const current = { ...readFileValues() }
  for (const update of updates) {
    assertKnownPropertyKey(update.key)
    if (update.value === null) {
      delete current[update.key]
    } else {
      current[update.key] = update.value
    }
  }
  const file = propertiesFile()
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(current, null, 2), 'utf-8')
  fileCache = null
  return listProperties()
}

export async function deletePropertyValue(key: string): Promise<AdminProperty[]> {
  return setPropertyValues([{ key, value: null }])
}

export function resetPropertiesCache(): void {
  fileCache = null
}

// Opt-out flag served as the `active` field of `GET /api/info`; a catalog scan
// skips this instance entirely when false. Defaults on.
export function getAppActive(): boolean {
  return getBooleanValue('app_active')
}

export function getRateLimitMax(): number {
  return getNumberValue('tts_rate_limit_max')
}

export function getMaxTextLength(): number {
  return getNumberValue('tts_max_text_length')
}

export function getCacheTtlMs(): number {
  return getNumberValue('tts_cache_ttl_ms')
}

export function getCacheMaxEntries(): number {
  return getNumberValue('tts_cache_max_entries')
}

export function getCacheMaxBytes(): number {
  return getNumberValue('tts_cache_max_bytes')
}

export function getEdgeTtsTimeoutMs(): number {
  return getNumberValue('edge_tts_timeout_ms')
}

export function getPasswordMinLength(): number {
  return getNumberValue('auth_password_min_length')
}

export function getLoginMaxAttempts(): number {
  return getNumberValue('auth_login_max_attempts')
}

export function getLoginWindowMs(): number {
  return getNumberValue('auth_login_window_ms')
}

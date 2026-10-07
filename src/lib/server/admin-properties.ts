import { parseCronExpression } from '../cron-expression'
import {
  getDefinition,
  PROPERTY_DEFINITIONS,
  type AdminProperty,
  type BooleanPropertyDefinition,
  type CronPropertyDefinition,
  type NumberPropertyDefinition,
  type PropertyDefinition,
  type PropertyKind,
  type PropertySource,
  type StringPropertyDefinition,
} from './property-definitions'
import { readFileValues, resetFileCache, writeFileValues } from './property-store'

// Re-exported so importers keep one canonical source for the property surface.
export {
  getDefinition,
  PROPERTY_DEFINITIONS,
  type AdminProperty,
  type BooleanPropertyDefinition,
  type CronPropertyDefinition,
  type NumberPropertyDefinition,
  type PropertyDefinition,
  type PropertyKind,
  type PropertySource,
  type StringPropertyDefinition,
} from './property-definitions'

export function assertKnownPropertyKey(key: string): PropertyDefinition {
  const definition = getDefinition(key)
  if (!definition) {
    throw new PropertyValidationError('unknown', key)
  }
  return definition
}

function readNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function isInRange(definition: NumberPropertyDefinition, value: number): boolean {
  return Number.isInteger(value) && value >= definition.min && (definition.max === undefined || value <= definition.max)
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

function effectiveBoolean(
  definition: BooleanPropertyDefinition,
  stored: unknown,
): { value: boolean; source: PropertySource } {
  if (typeof stored === 'boolean') {
    return { value: stored, source: 'file' }
  }
  const envValue = readBoolean(process.env[definition.envKey])
  if (envValue !== null) {
    return { value: envValue, source: 'environment' }
  }
  return { value: definition.defaultValue, source: 'default' }
}

function effectiveString(
  definition: StringPropertyDefinition,
  stored: unknown,
): { value: string; source: PropertySource } {
  if (typeof stored === 'string' && stored) {
    return { value: stored, source: 'file' }
  }
  const envValue = (process.env[definition.envKey] ?? '').trim()
  if (envValue) {
    return { value: envValue, source: 'environment' }
  }
  return { value: definition.defaultValue, source: 'default' }
}

// A cron value only counts when it parses, so an invalid stored/env expression
// degrades to the default instead of stopping a scheduler.
function effectiveCron(definition: CronPropertyDefinition, stored: unknown): { value: string; source: PropertySource } {
  if (typeof stored === 'string' && parseCronExpression(stored)) {
    return { value: stored.trim(), source: 'file' }
  }
  const envValue = (process.env[definition.envKey] ?? '').trim()
  if (envValue && parseCronExpression(envValue)) {
    return { value: envValue, source: 'environment' }
  }
  return { value: definition.defaultValue, source: 'default' }
}

function effectiveNumber(
  definition: NumberPropertyDefinition,
  stored: unknown,
): { value: number; source: PropertySource } {
  if (typeof stored === 'number' && isInRange(definition, stored)) {
    return { value: stored, source: 'file' }
  }
  const envValue = readNumber(process.env[definition.envKey])
  if (envValue !== null && isInRange(definition, envValue)) {
    return { value: envValue, source: 'environment' }
  }
  return { value: definition.defaultValue, source: 'default' }
}

function effectiveValue(
  definition: PropertyDefinition,
  stored: unknown,
): { value: number | string | boolean; source: PropertySource } {
  if (definition.kind === 'boolean') {
    return effectiveBoolean(definition, stored)
  }
  if (definition.kind === 'string') {
    return effectiveString(definition, stored)
  }
  if (definition.kind === 'cron') {
    return effectiveCron(definition, stored)
  }
  return effectiveNumber(definition, stored)
}

export function listProperties(): AdminProperty[] {
  const stored = readFileValues()
  return PROPERTY_DEFINITIONS.map(definition => {
    const { value, source } = effectiveValue(definition, stored[definition.key])
    const base = {
      key: definition.key,
      labelKey: definition.labelKey,
      descriptionKey: definition.descriptionKey,
      envKey: definition.envKey,
      tags: [...definition.tags],
      kind: definition.kind as PropertyKind,
      defaultValue: definition.defaultValue,
      value,
      source,
    }
    if (definition.kind === 'number') {
      return { ...base, min: definition.min, max: definition.max }
    }
    if (definition.kind === 'string') {
      return { ...base, masked: definition.masked }
    }
    return base
  }).sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
}

export type PropertyValidationReason = 'unknown' | 'integer' | 'range' | 'empty' | 'invalid'

export class PropertyValidationError extends Error {
  readonly reason: PropertyValidationReason
  readonly propertyKey: string
  constructor(reason: PropertyValidationReason, propertyKey: string, message?: string) {
    super(message ?? (reason === 'unknown' ? `Unknown property: ${propertyKey}` : reason))
    this.name = 'PropertyValidationError'
    this.reason = reason
    this.propertyKey = propertyKey
  }
}

export function validatePropertyValue(key: string, value: unknown): number | string | boolean {
  const definition = getDefinition(key)
  if (!definition) {
    throw new PropertyValidationError('unknown', key)
  }
  if (definition.kind === 'string') {
    const text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
    if (!text.trim()) {
      throw new PropertyValidationError('empty', key)
    }
    return text
  }
  if (definition.kind === 'boolean') {
    if (typeof value === 'boolean') {
      return value
    }
    const parsed = typeof value === 'string' ? readBoolean(value) : value === 0 || value === 1 ? value === 1 : null
    if (parsed === null) {
      throw new PropertyValidationError('invalid', key, `${key} must be a boolean`)
    }
    return parsed
  }
  if (definition.kind === 'cron') {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!parseCronExpression(text)) {
      throw new PropertyValidationError('invalid', key, `${key} must be a valid cron expression`)
    }
    return text
  }
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  if (!Number.isInteger(parsed)) {
    throw new PropertyValidationError('integer', key, `${key} must be an integer`)
  }
  if (parsed < definition.min || (definition.max !== undefined && parsed > definition.max)) {
    throw new PropertyValidationError('range', key, `${key} must be between ${definition.min} and ${definition.max}`)
  }
  return parsed
}

function getNumberValue(key: string): number {
  const value = effectiveValue(assertKnownPropertyKey(key), readFileValues()[key]).value
  if (typeof value !== 'number') {
    throw new Error(`Property ${key} is not a number`)
  }
  return value
}

function getBooleanValue(key: string): boolean {
  const value = effectiveValue(assertKnownPropertyKey(key), readFileValues()[key]).value
  if (typeof value !== 'boolean') {
    throw new Error(`Property ${key} is not a boolean`)
  }
  return value
}

export async function setPropertyValues(
  updates: Array<{ key: string; value: number | string | boolean | null }>,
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
  await writeFileValues(current)
  return listProperties()
}

export async function deletePropertyValue(key: string): Promise<AdminProperty[]> {
  return setPropertyValues([{ key, value: null }])
}

export function resetPropertiesCache(): void {
  resetFileCache()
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

export function getDocumentMaxPerUser(): number {
  return getNumberValue('document_max_per_user')
}

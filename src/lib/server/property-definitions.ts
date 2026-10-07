export type PropertySource = 'file' | 'environment' | 'default'
export type PropertyKind = 'number' | 'string' | 'boolean' | 'cron'

export interface NumberPropertyDefinition {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  tags: string[]
  kind: 'number'
  defaultValue: number
  min: number
  // No `max` means unbounded above.
  max?: number
}

export interface StringPropertyDefinition {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  tags: string[]
  kind: 'string'
  defaultValue: string
  masked?: boolean
}

export interface BooleanPropertyDefinition {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  tags: string[]
  kind: 'boolean'
  defaultValue: boolean
}

export interface CronPropertyDefinition {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  tags: string[]
  kind: 'cron'
  defaultValue: string
}

export type PropertyDefinition =
  NumberPropertyDefinition | StringPropertyDefinition | BooleanPropertyDefinition | CronPropertyDefinition

export interface AdminProperty {
  key: string
  labelKey: string
  descriptionKey: string
  envKey: string
  tags: string[]
  kind: PropertyKind
  defaultValue: number | string | boolean
  min?: number
  max?: number
  masked?: boolean
  value: number | string | boolean
  source: PropertySource
}

// Tunables: file overrides environment, environment overrides default. Number
// bounds are inclusive and enforced on read (out-of-range file/env values fall
// through) and on write (writes reject them). String values are validated as
// non-empty when present. Cron values must parse.
export const PROPERTY_DEFINITIONS: PropertyDefinition[] = [
  {
    key: 'app_active',
    labelKey: 'admin.propAppActiveLabel',
    descriptionKey: 'admin.propAppActiveDesc',
    envKey: 'APP_ACTIVE',
    tags: ['app'],
    kind: 'boolean',
    defaultValue: true,
  },
  {
    key: 'tts_rate_limit_max',
    labelKey: 'admin.propRateLimitMaxLabel',
    descriptionKey: 'admin.propRateLimitMaxDesc',
    envKey: 'TTS_RATE_LIMIT_MAX',
    tags: ['tts'],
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
    tags: ['tts'],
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
    tags: ['tts'],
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
    tags: ['tts'],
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
    tags: ['tts'],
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
    tags: ['tts'],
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
    tags: ['auth'],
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
    tags: ['auth'],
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
    tags: ['auth'],
    kind: 'number',
    defaultValue: 15 * 60 * 1000,
    min: 1000,
    max: 24 * 60 * 60 * 1000,
  },
  {
    key: 'document_max_per_user',
    labelKey: 'admin.propDocumentMaxPerUserLabel',
    descriptionKey: 'admin.propDocumentMaxPerUserDesc',
    envKey: 'DOCUMENT_MAX_PER_USER',
    tags: ['documents'],
    kind: 'number',
    defaultValue: 500,
    min: 1,
    max: 100000,
  },
]

export function getDefinition(key: string): PropertyDefinition | undefined {
  return PROPERTY_DEFINITIONS.find(definition => definition.key === key)
}

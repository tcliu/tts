import type { RequestHandler } from './$types'
import { isAdminSession } from '#lib/server/admin-auth.js'
import {
  assertKnownPropertyKey,
  listProperties,
  PropertyValidationError,
  setPropertyValues,
  validatePropertyValue,
} from '#lib/server/admin-properties.js'
import { getRequestIp, logEvent } from '#lib/server/logging.js'

function toWire(properties: ReturnType<typeof listProperties>) {
  return {
    properties: properties.map(property => ({
      key: property.key,
      label_key: property.labelKey,
      description_key: property.descriptionKey,
      kind: property.kind,
      default_value: property.defaultValue,
      env_key: property.envKey,
      tags: [...property.tags],
      ...(property.kind === 'number' ? { min: property.min, max: property.max } : {}),
      ...(property.kind === 'string' ? { masked: property.masked } : {}),
      value: property.value,
      source: property.source,
    })),
  }
}

export const GET: RequestHandler = async ({ cookies }) => {
  if (!isAdminSession({ cookies })) {
    return Response.json({ error: 'session_required' }, { status: 401 })
  }
  return Response.json(toWire(listProperties()))
}

export const PUT: RequestHandler = async event => {
  const { cookies, request } = event
  if (!isAdminSession({ cookies })) {
    return Response.json({ error: 'session_required' }, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || !Array.isArray((body as { properties?: unknown }).properties)) {
    return Response.json({ error: 'invalid_request' }, { status: 400 })
  }

  const before = new Map(listProperties().map(property => [property.key, property.value]))
  const updates: Array<{ key: string; value: number | string | boolean | null }> = []
  for (const item of (body as { properties: unknown[] }).properties) {
    if (!item || typeof item !== 'object' || typeof (item as { key?: unknown }).key !== 'string') {
      return Response.json({ error: 'invalid_property', key: null, reason: 'key' }, { status: 400 })
    }
    const record = item as { key: string; value?: unknown }
    if (record.value === null || record.value === undefined) {
      try {
        assertKnownPropertyKey(record.key)
        updates.push({ key: record.key, value: null })
      } catch {
        return Response.json({ error: 'invalid_property', key: record.key, reason: 'unknown' }, { status: 400 })
      }
      continue
    }
    try {
      updates.push({ key: record.key, value: validatePropertyValue(record.key, record.value) })
    } catch (error) {
      const reason = error instanceof PropertyValidationError ? error.reason : 'unknown'
      const key = error instanceof PropertyValidationError ? error.propertyKey : record.key
      return Response.json({ error: 'invalid_property', key, reason }, { status: 400 })
    }
  }

  const startedAt = Date.now()
  const ip = getRequestIp(event)
  const keys = updates.map(update => update.key)
  logEvent({ ip, action: 'admin_properties_update_start', details: { keys } })
  let after: ReturnType<typeof listProperties>
  try {
    after = await setPropertyValues(updates)
  } catch (error) {
    logEvent({
      ip,
      action: 'admin_properties_update_error',
      details: {
        keys,
        level: 'ERROR',
        error: error instanceof Error ? error.message : 'Unknown error',
        elapsed_ms: Date.now() - startedAt,
      },
    })
    return Response.json({ error: 'failed_to_update_properties' }, { status: 500 })
  }
  logEvent({
    ip,
    action: 'admin_properties_update_end',
    details: {
      keys,
      old_values: keys.map(key => before.get(key) ?? null),
      new_values: keys.map(key => after.find(property => property.key === key)?.value ?? null),
      elapsed_ms: Date.now() - startedAt,
    },
  })

  return Response.json(toWire(after))
}

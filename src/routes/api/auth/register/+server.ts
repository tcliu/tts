import type { RequestHandler } from './$types'
import { getAdminUsername, isLoginRateLimited, recordLoginAttempt } from '#lib/server/admin-auth.js'
import { logEvent, getRequestIp } from '#lib/server/logging.js'
import { USER_SESSION_COOKIE, USER_SESSION_MAX_AGE, createUserSessionToken } from '#lib/server/user-auth.js'
import { isProdRuntime } from '#lib/server/profile.js'
import { createUser } from '#lib/server/users.js'
import { getPasswordMinLength } from '#lib/server/admin-properties.js'

function isBodyRecord(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null
}

export const POST: RequestHandler = async event => {
  const { request, cookies } = event
  const ip = getRequestIp(event)
  if (await isLoginRateLimited(ip)) {
    logEvent({ ip, action: 'user_register_rate_limited', details: { level: 'WARN' } })
    return Response.json({ error: 'rate_limited' }, { status: 429 })
  }
  const body = await request.json().catch(() => ({}))
  if (!isBodyRecord(body)) return Response.json({ error: 'invalid_request' }, { status: 400 })

  const username = typeof body.username === 'string' ? body.username : ''
  const email = typeof body.email === 'string' ? body.email : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (username.trim().toLowerCase() === getAdminUsername().toLowerCase()) {
    await recordLoginAttempt(ip)
    logEvent({
      ip,
      action: 'user_register_failed',
      details: { username: username.trim().toLowerCase(), error: 'registration_failed' },
    })
    return Response.json({ error: 'registration_failed' }, { status: 400 })
  }

  let user
  try {
    user = await createUser({ username, email, password })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'failed_to_create_user'
    await recordLoginAttempt(ip)
    logEvent({
      ip,
      action: 'user_register_failed',
      details: { username: username.trim().toLowerCase(), error: message },
    })
    // Short passwords are input validation, safe to surface; duplicates stay
    // generic so account existence cannot be enumerated.
    if (message === 'password_too_short') {
      return Response.json({ error: 'password_too_short', min_length: getPasswordMinLength() }, { status: 400 })
    }
    return Response.json({ error: 'registration_failed' }, { status: 400 })
  }

  cookies.set(USER_SESSION_COOKIE, createUserSessionToken(user.id), {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProdRuntime(),
    path: '/',
    maxAge: USER_SESSION_MAX_AGE,
  })
  logEvent({ ip, action: 'user_register', details: { username: user.username } })
  return Response.json({ user }, { status: 201 })
}

import type { RequestHandler } from './$types'
import { ADMIN_SESSION_COOKIE } from '#lib/server/admin-auth.js'
import { logEvent, getRequestIp } from '#lib/server/logging.js'
import { isProdRuntime } from '#lib/server/profile.js'

export const POST: RequestHandler = async event => {
  const { cookies } = event
  const ip = getRequestIp(event)
  cookies.delete(ADMIN_SESSION_COOKIE, { path: '/', sameSite: 'strict', secure: isProdRuntime() })
  logEvent({ ip, action: 'admin_logout' })
  return Response.json({ ok: true })
}

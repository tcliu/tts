import type { Handle } from '@sveltejs/kit/hooks'
import { setPlatformEnv } from '#lib/server/db/index.js'
import { assertProdEnv } from '#lib/server/env.js'
import { getRequestIp, logEvent } from '#lib/server/logging.js'
import { isCrossSiteApiMutation } from '#lib/server/request-origin.js'
import { getCurrentUserId } from '#lib/server/user-auth.js'
import { findUserById } from '#lib/server/users.js'

assertProdEnv()

export const handle: Handle = async ({ event, resolve }) => {
  // Stash the per-isolate platform env (Cloudflare vars + bindings) before any
  // database access so the selector can resolve the D1 backend.
  setPlatformEnv(event.platform?.env)
  if (isCrossSiteApiMutation(event.request, event.url)) {
    logEvent({
      ip: getRequestIp(event),
      action: 'cross_site_request_blocked',
      details: { level: 'WARN', method: event.request.method, path: event.url.pathname },
    })
    return new Response(JSON.stringify({ error: 'cross_site_request' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  }

  const userId = getCurrentUserId(event.cookies)
  if (userId !== null) {
    const user = await findUserById(userId)
    event.locals.user =
      user && user.status === 'active' ? { id: user.id, username: user.username, email: user.email } : null
  } else {
    event.locals.user = null
  }
  return resolve(event)
}

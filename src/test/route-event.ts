import type { RequestEvent } from '@sveltejs/kit'

// Minimal `RequestEvent` for exercising route handlers directly. Only the fields
// the handlers read are populated; everything else is absent so an accidental
// dependency on it fails loudly in the test instead of silently passing.
export interface RouteEventOptions {
  /** HTTP method; defaults to `GET`. */
  method?: string
  /** Path (and query) of the request URL; defaults to `/api/test`. */
  path?: string
  /** JSON body, serialized when it is not already a string. */
  body?: unknown
  headers?: Record<string, string>
  /** Cookies already on the request. */
  cookies?: Record<string, string>
  /** Resolved `locals.user`; `null`/omitted means unauthenticated. */
  user?: { id: number; username: string; email: string } | null
  /**
   * What `getClientAddress()` reports. `undefined` makes it throw like a runtime
   * without a proxy header; `null` reproduces the adapters returning a missing
   * header.
   */
  clientAddress?: string | null
  platform?: unknown
}

export interface RouteKit {
  event: RequestEvent
  /** Cookies present after the handler ran. */
  cookies: Map<string, string>
  /** Cookies the handler set, in order. */
  setCookies: Array<{ name: string; value: string }>
}

export function createRouteEvent(options: RouteEventOptions = {}): RouteKit {
  const url = new URL(`https://example.test${options.path ?? '/api/test'}`)
  const headers = new Headers(options.headers)
  const body =
    options.body === undefined
      ? undefined
      : typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body)
  if (body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const request = new Request(url, { method: options.method ?? 'GET', headers, body })

  const cookies = new Map(Object.entries(options.cookies ?? {}))
  const setCookies: Array<{ name: string; value: string }> = []

  const event = {
    request,
    url,
    params: {},
    route: { id: null },
    locals: { user: options.user ?? null },
    platform: options.platform,
    fetch: globalThis.fetch,
    isDataRequest: false,
    isSubRequest: false,
    setHeaders: () => {},
    cookies: {
      get: (name: string) => cookies.get(name),
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string) => {
        cookies.set(name, value)
        setCookies.push({ name, value })
      },
      delete: (name: string) => {
        cookies.delete(name)
      },
      serialize: () => '',
    },
    getClientAddress: () => {
      if (options.clientAddress === undefined) {
        throw new Error('Cannot read client address in this runtime')
      }
      return options.clientAddress
    },
  } as unknown as RequestEvent

  return { event, cookies, setCookies }
}

/** Parse a JSON response body with a concrete type. */
export async function jsonBody<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

/**
 * Erase a handler's per-route `RequestEvent` specialization so it can be invoked
 * with the synthetic event above. `RequestHandler` is generic over the route id,
 * and the synthetic event cannot satisfy every route's params at once.
 */
export function routeHandler(handler: (event: never) => unknown): (event: RequestEvent) => Promise<Response> {
  return handler as unknown as (event: RequestEvent) => Promise<Response>
}

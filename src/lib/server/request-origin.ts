const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// SvelteKit's built-in CSRF check covers only form content types, so a JSON API
// mutation relies on the `SameSite=strict` session cookie alone. Reject a
// cross-site signal as defense-in-depth: a present `Origin` that differs from
// the request's own origin, or explicit `Sec-Fetch-Site: cross-site` metadata.
// A missing `Origin` (same-origin programmatic clients, test runners) is
// allowed because the cookie still gates authentication.
export function isCrossSiteApiMutation(request: Request, url: URL): boolean {
  if (SAFE_METHODS.has(request.method) || !url.pathname.startsWith('/api/')) {
    return false
  }
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) {
    return true
  }
  return request.headers.get('sec-fetch-site') === 'cross-site'
}

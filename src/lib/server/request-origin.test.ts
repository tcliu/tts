import { describe, expect, it } from 'vitest'
import { isCrossSiteApiMutation } from './request-origin'

const ORIGIN = 'https://tts.example.com'
const url = new URL(`${ORIGIN}/api/documents`)

function request(method: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { method, headers })
}

describe('isCrossSiteApiMutation', () => {
  it('allows safe methods and non-api paths', () => {
    expect(isCrossSiteApiMutation(request('GET', { origin: 'https://evil.example' }), url)).toBe(false)
    expect(
      isCrossSiteApiMutation(request('POST', { origin: 'https://evil.example' }), new URL(`${ORIGIN}/login`)),
    ).toBe(false)
  })

  it('allows a mutation with a matching or absent origin', () => {
    expect(isCrossSiteApiMutation(request('POST', { origin: ORIGIN }), url)).toBe(false)
    expect(isCrossSiteApiMutation(request('POST'), url)).toBe(false)
  })

  it('rejects a mutation whose origin differs', () => {
    expect(isCrossSiteApiMutation(request('POST', { origin: 'https://evil.example' }), url)).toBe(true)
  })

  it('rejects explicit cross-site fetch metadata without an origin', () => {
    expect(isCrossSiteApiMutation(request('DELETE', { 'sec-fetch-site': 'cross-site' }), url)).toBe(true)
    expect(isCrossSiteApiMutation(request('DELETE', { 'sec-fetch-site': 'same-origin' }), url)).toBe(false)
  })
})

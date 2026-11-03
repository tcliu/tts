import { describe, expect, it } from 'vitest'
import { generateMuid, generateSecMsGecToken } from './edge-drm'

describe('generateSecMsGecToken', () => {
  // Reference values from edge-tts 7.3.1 (Python) for the v2 token format.
  it.each([
    [1700000000, '2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2'],
    [1762090000, '8BC2F8CBE33B081D-23BA9EF2236310B3D595B1245EEB14882F9B0BCA3DDED3013B05CEDB67234C4C'],
    [1762091111, 'E65D7AE9FB9BE855-4AD59CE21402BA690009769271CB5BB2645B9CD1872981B41543D4004A97B606'],
    [1800000000, '99E54519B490BE5C-E162DB0977FBDCB9B86DD8148BF1BCDC3C0303176CE39852A42B415935C20654'],
  ])('matches the reference token for %i', (timestamp, expected) => {
    expect(generateSecMsGecToken(timestamp)).toBe(expected)
  })

  it('keeps the token stable across a five-minute window', () => {
    expect(generateSecMsGecToken(1762090000)).toBe(generateSecMsGecToken(1762090000.9))
  })

  it('formats the token as a CS64 digest plus a SHA-256 digest', () => {
    expect(generateSecMsGecToken(1762090000)).toMatch(/^[0-9A-F]{16}-[0-9A-F]{64}$/)
  })
})

describe('generateMuid', () => {
  it('returns a 32-character uppercase hex cookie value', () => {
    expect(generateMuid()).toMatch(/^[0-9A-F]{32}$/)
  })

  it('returns a different value per call', () => {
    expect(generateMuid()).not.toBe(generateMuid())
  })
})

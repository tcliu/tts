import { afterEach, describe, expect, it } from 'vitest'
import { D1_BINDING_NAME } from '../../d1-binding.mjs'
import type { D1DatabaseLike } from './d1'
import { setPlatformEnv, resolveDbConfig } from './index'

// Minimal D1-shaped binding: the selector only checks `prepare`, and the tests
// never run a query through it.
function fakeD1Binding(): D1DatabaseLike {
  return {
    prepare: () => ({
      bind() {
        return this
      },
      all: async () => ({ results: [] }),
      run: async () => ({ meta: { changes: 0 } }),
    }),
  }
}

afterEach(() => {
  setPlatformEnv(null)
})

describe('resolveDbConfig', () => {
  it('selects local SQLite for a dev runtime', () => {
    expect(resolveDbConfig({ NODE_ENV: 'test' }).kind).toBe('sqlite')
  })

  it('selects Neon for a prod runtime with DATABASE_URL', () => {
    expect(resolveDbConfig({ PROFILE: 'prod', DATABASE_URL: 'postgres://db' }).kind).toBe('neon')
  })

  it('selects D1 for a prod runtime with a binding and no DATABASE_URL', () => {
    const env = { PROFILE: 'prod', [D1_BINDING_NAME]: fakeD1Binding() } as unknown as NodeJS.ProcessEnv
    expect(resolveDbConfig(env).kind).toBe('d1')
  })

  it('prefers Neon when a URL is present even if a binding exists', () => {
    const env = {
      PROFILE: 'prod',
      DATABASE_URL: 'postgres://db',
      [D1_BINDING_NAME]: fakeD1Binding(),
    } as unknown as NodeJS.ProcessEnv
    expect(resolveDbConfig(env).kind).toBe('neon')
  })

  it('reads the binding under the shared name from the platform env', () => {
    setPlatformEnv({ PROFILE: 'prod', [D1_BINDING_NAME]: fakeD1Binding() })
    expect(resolveDbConfig().kind).toBe('d1')
  })
})

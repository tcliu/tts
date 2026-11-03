import { describe, expect, it } from 'vitest'
import { mergeDictionary } from './i18n-merge'

// The app's dictionaries merge over the package's shared ones, so these cases
// guard the two consequences: a group both sides define keeps the shared keys
// the app does not override, and the app's wording still wins on a conflict.
describe('mergeDictionary', () => {
  it('keeps the shared keys inside a group the app also defines', () => {
    const merged = mergeDictionary({ auth: { login: 'Sign in', signOut: 'Sign out' } }, { auth: { login: 'Log in' } })

    expect(merged).toEqual({ auth: { login: 'Log in', signOut: 'Sign out' } })
  })

  it('keeps shared groups the app does not define', () => {
    const merged = mergeDictionary({ common: { close: 'Close' }, table: { noRows: 'No rows' } }, { table: {} })

    expect(merged).toEqual({ common: { close: 'Close' }, table: { noRows: 'No rows' } })
  })

  it('replaces a shared leaf with an app subtree and an app leaf over a shared subtree', () => {
    const merged = mergeDictionary(
      { mixed: 'text', leaf: { nested: 'shared' } },
      { mixed: { nested: 'app' }, leaf: 'text' },
    )

    expect(merged).toEqual({ mixed: { nested: 'app' }, leaf: 'text' })
  })

  it('does not mutate the shared dictionary', () => {
    const shared = { auth: { login: 'Sign in' } }

    mergeDictionary(shared, { auth: { login: 'Log in' } })

    expect(shared).toEqual({ auth: { login: 'Sign in' } })
  })
})

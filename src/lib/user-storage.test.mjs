import test from 'node:test'
import assert from 'node:assert/strict'

const values = new Map()
globalThis.localStorage = {
  get length() { return values.size },
  key(index) { return [...values.keys()][index] ?? null },
  getItem(key) { return values.has(key) ? values.get(key) : null },
  setItem(key, value) { values.set(key, String(value)) },
  removeItem(key) { values.delete(key) },
}

const { userStorageKey } = await import('./user-storage.ts')
const SESSION_KEY = 'go-trade-v2.supabase-session'

test('uses a distinct namespace for each authenticated user', () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: { id: 'user-a' } }))
  const keyA = userStorageKey('trade-history')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: { id: 'user-b' } }))
  const keyB = userStorageKey('trade-history')
  assert.notEqual(keyA, keyB)
  assert.match(keyA, /user-a/)
  assert.match(keyB, /user-b/)
})

test('uses an anonymous namespace when there is no authenticated session', () => {
  localStorage.removeItem(SESSION_KEY)
  assert.equal(userStorageKey('risk-settings'), 'go-trade-v2.anonymous.risk-settings')
})

test('fails closed to anonymous namespace for malformed session data', () => {
  localStorage.setItem(SESSION_KEY, '{invalid-json')
  assert.equal(userStorageKey('strategies'), 'go-trade-v2.anonymous.strategies')
})

test('moves legacy global app data into the first authenticated user namespace', () => {
  localStorage.setItem('go-trade-v2.risk-settings.v1', '{"initial":"0,35"}')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: { id: 'first-user' } }))
  const scopedKey = userStorageKey('go-trade-v2.risk-settings.v1')
  assert.equal(localStorage.getItem(scopedKey), '{"initial":"0,35"}')
  assert.equal(localStorage.getItem('go-trade-v2.risk-settings.v1'), null)

  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: { id: 'second-user' } }))
  const secondUserKey = userStorageKey('go-trade-v2.risk-settings.v1')
  assert.equal(localStorage.getItem(secondUserKey), null)
})

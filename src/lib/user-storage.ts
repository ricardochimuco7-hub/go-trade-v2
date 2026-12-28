const SESSION_KEY = 'go-trade-v2.supabase-session'
const USER_PREFIX = 'go-trade-v2.user.'
const ANONYMOUS_PREFIX = 'go-trade-v2.anonymous.'

/**
 * Keep pre-account browser data anonymous. Never assign legacy data to the
 * first authenticated user on a shared device.
 */
function migrateLegacyBrowserData() {
  if (typeof localStorage === 'undefined') return
  const legacyKeys: string[] = []

  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (
      key &&
      key.startsWith('go-trade-v2.') &&
      key !== SESSION_KEY &&
      !key.startsWith(USER_PREFIX) &&
      !key.startsWith(ANONYMOUS_PREFIX)
    ) legacyKeys.push(key)
  }

  for (const legacyKey of legacyKeys) {
    const targetKey = ANONYMOUS_PREFIX + legacyKey
    try {
      const legacyValue = localStorage.getItem(legacyKey)
      if (legacyValue === null) continue
      if (localStorage.getItem(targetKey) === null) {
        localStorage.setItem(targetKey, legacyValue)
      }
      localStorage.removeItem(legacyKey)
    } catch {
      // Preserve the source value if migration cannot complete.
    }
  }
}

/** Namespace browser-local preferences by authenticated user or anonymous device. */
export function userStorageKey(key: string): string {
  if (typeof localStorage === 'undefined') return key
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const session = JSON.parse(raw) as { user?: { id?: unknown } }
      const userId = session?.user?.id
      if (typeof userId === 'string' && userId) return USER_PREFIX + userId + '.' + key
    }
    migrateLegacyBrowserData()
    return ANONYMOUS_PREFIX + key
  } catch {
    return ANONYMOUS_PREFIX + key
  }
}

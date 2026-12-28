const SESSION_KEY = 'go-trade-v2.supabase-session'
const USER_PREFIX = 'go-trade-v2.user.'
const ANONYMOUS_PREFIX = 'go-trade-v2.anonymous.'

/**
 * Move pre-account browser data into the first authenticated account namespace.
 * Legacy keys are removed only after their values have been copied successfully,
 * preventing a later account on the same device from inheriting them.
 */
function migrateLegacyBrowserData(userId: string) {
  if (typeof localStorage === 'undefined') return
  const targetPrefix = `${USER_PREFIX}${userId}.`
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
    const targetKey = targetPrefix + legacyKey
    try {
      const legacyValue = localStorage.getItem(legacyKey)
      if (legacyValue === null) continue
      // Never overwrite data already created in this user's namespace.
      if (localStorage.getItem(targetKey) === null) {
        localStorage.setItem(targetKey, legacyValue)
      }
      // The legacy global key must not remain visible to a different account.
      localStorage.removeItem(legacyKey)
    } catch {
      // Keep the legacy value if migration cannot be completed safely.
    }
  }
}

/** Namespace browser-local preferences by the authenticated Go Trade user. */
export function userStorageKey(key: string): string {
  if (typeof localStorage === 'undefined') return key
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return `${ANONYMOUS_PREFIX}${key}`
    const session = JSON.parse(raw) as { user?: { id?: unknown } }
    const userId = session?.user?.id
    if (typeof userId !== 'string' || !userId) return `${ANONYMOUS_PREFIX}${key}`
    migrateLegacyBrowserData(userId)
    return `${USER_PREFIX}${userId}.${key}`
  } catch {
    return `${ANONYMOUS_PREFIX}${key}`
  }
}

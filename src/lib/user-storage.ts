const SESSION_KEY = 'go-trade-v2.supabase-session'

/** Namespace browser-only preferences by the authenticated Go Trade user. */
export function userStorageKey(key: string): string {
  if (typeof localStorage === 'undefined') return key
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return `go-trade-v2.anonymous.${key}`
    const session = JSON.parse(raw) as { user?: { id?: unknown } }
    const userId = session?.user?.id
    if (typeof userId !== 'string' || !userId) return `go-trade-v2.anonymous.${key}`
    return `go-trade-v2.user.${userId}.${key}`
  } catch {
    return `go-trade-v2.anonymous.${key}`
  }
}

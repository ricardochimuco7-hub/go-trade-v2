import type { StoredTrade } from './trade-history'

const SUPABASE_URL = 'https://rqcqcdlwudvbjhbtyory.supabase.co'
const SUPABASE_KEY = 'sb_publishable_R_Y4bkboQImatlhtRe6buQ_gOEnAh4F'
const USER_PREFIX = 'go-trade-v2.user.'
const STRATEGIES_KEY = 'go-trade-v2.strategies.v1'
const PERFORMANCE_KEY = 'go-trade-v2.strategy-performance.v1'
const HISTORY_KEY = 'go-trade-v2.trade-history.v1'
const DELETED_STRATEGIES_KEY = 'go-trade-v2.deleted-strategy-ids.v1'
const HISTORY_CLEAR_KEY = 'go-trade-v2.history-cleared.v1'
const CHANGE_EVENT = 'go-trade-user-data-changed'

type SyncSession = { access_token?: string; refresh_token?: string; expires_at?: number; user?: { id?: string } }
const SESSION_KEY = 'go-trade-v2.supabase-session'

async function getFreshSession(fallback: SyncSession): Promise<SyncSession> {
  let current = fallback
  try {
    const saved = localStorage.getItem(SESSION_KEY)
    if (saved) {
      const stored = JSON.parse(saved) as SyncSession
      // A delayed sync from an old login must never adopt a different user's session.
      if (stored.user?.id !== fallback.user?.id) throw new Error('A conta mudou durante a sincronização; operação interrompida.')
      current = stored
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('conta mudou')) throw error
    // Keep the in-memory session if local session storage is unreadable.
  }
  if (!current.access_token || !current.user?.id || current.user.id !== fallback.user?.id) {
    throw new Error('Sessão Go Trade inválida; inicia sessão novamente.')
  }
  if (current.expires_at && current.expires_at <= Math.floor(Date.now() / 1000) + 60) {
    if (!current.refresh_token) throw new Error('Sessão expirada; inicia sessão novamente.')
    const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: current.refresh_token }),
    })
    if (!response.ok) throw new Error(`Não foi possível renovar a sessão Go Trade (${response.status}).`)
    const refreshed = await response.json() as SyncSession
    if (!refreshed.access_token || !refreshed.user?.id || refreshed.user.id !== current.user.id) {
      throw new Error('A renovação devolveu uma sessão diferente; sincronização interrompida por segurança.')
    }
    current = refreshed
    localStorage.setItem(SESSION_KEY, JSON.stringify(current))
  }
  return current
}
type StrategyRow = { strategy_id: string; strategy: Record<string, unknown> }
type SettingRow = { setting_key: string; setting_value: unknown }
type PerformanceRow = { account_type: 'demo' | 'real'; strategy_id: string; wins: number; losses: number; neutral: number }
type HistoryRow = {
  trade_id: number; traded_at_ms: number; contract_type: StoredTrade['type']; stake: number; profit: number
  mode: 'robot' | 'ai' | 'manual'; account_type: 'demo' | 'real'; currency: string; market_symbol: string; strategy_id: string | null
}

function userPrefix(userId: string) { return USER_PREFIX + userId + '.' }
function readJson<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback } catch { return fallback }
}
function readStoredValue(key: string): unknown {
  const value = localStorage.getItem(key)
  if (value === null) return null
  try { return JSON.parse(value) as unknown } catch { return value }
}
function localKeys(prefix: string) {
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key?.startsWith(prefix)) keys.push(key)
  }
  return keys
}
function historyToRow(userId: string, trade: StoredTrade) {
  return {
    user_id: userId, trade_id: trade.id, traded_at_ms: trade.time, contract_type: trade.type,
    stake: trade.stake, profit: trade.profit, mode: trade.mode ?? 'robot',
    account_type: trade.accountType, currency: trade.currency, market_symbol: trade.symbol,
    strategy_id: trade.strategyId ?? null,
  }
}
function historyFromRow(row: HistoryRow): StoredTrade {
  return {
    id: Number(row.trade_id), time: Number(row.traded_at_ms), type: row.contract_type,
    stake: Number(row.stake), profit: Number(row.profit), mode: row.mode,
    accountType: row.account_type, currency: row.currency, symbol: row.market_symbol,
    ...(row.strategy_id ? { strategyId: row.strategy_id } : {}),
  }
}
async function rest<T>(table: string, token: string, query: string): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, Accept: 'application/json' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Supabase read failed: ${table} (${response.status})`)
  return response.json() as Promise<T>
}
async function removeRows(table: string, token: string, query: string) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    method: 'DELETE',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, Prefer: 'return=minimal' },
  })
  if (!response.ok) throw new Error(`Supabase delete failed: ${table} (${response.status})`)
}
async function upsert(table: string, token: string, rows: unknown[]) {
  if (!rows.length) return
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
  })
  if (!response.ok) throw new Error(`Supabase write failed: ${table} (${response.status})`)
}

/** Local values win conflicts; cloud-only values are restored into this user's namespace. */
export async function syncUserData(session: SyncSession) {
  if (typeof window === 'undefined') return
  session = await getFreshSession(session)
  if (!session.access_token || !session.user?.id) return
  const userId = session.user.id
  const prefix = userPrefix(userId)
  const filter = `?user_id=eq.${encodeURIComponent(userId)}`
  const [cloudSettings, cloudStrategies, cloudPerformance, cloudHistory] = await Promise.all([
    rest<SettingRow[]>('go_trade_user_settings', session.access_token, filter + '&select=setting_key,setting_value'),
    rest<StrategyRow[]>('go_trade_strategies', session.access_token, filter + '&select=strategy_id,strategy'),
    rest<PerformanceRow[]>('go_trade_strategy_performance', session.access_token, filter + '&select=account_type,strategy_id,wins,losses,neutral'),
    rest<HistoryRow[]>('go_trade_trade_history', session.access_token, filter + '&select=trade_id,traded_at_ms,contract_type,stake,profit,mode,account_type,currency,market_symbol,strategy_id'),
  ])

  const localSettingRows = localKeys(prefix)
    .filter((key) => ![STRATEGIES_KEY, PERFORMANCE_KEY, HISTORY_KEY, DELETED_STRATEGIES_KEY, HISTORY_CLEAR_KEY].some((suffix) => key === prefix + suffix))
    .map((key) => ({ user_id: userId, setting_key: key.slice(prefix.length), setting_value: readStoredValue(key) }))
    .filter((row) => row.setting_value !== null)
  const localSettingKeys = new Set(localSettingRows.map((row) => row.setting_key))
  for (const row of cloudSettings) {
    if (!localSettingKeys.has(row.setting_key)) localStorage.setItem(prefix + row.setting_key, typeof row.setting_value === 'string' ? row.setting_value : JSON.stringify(row.setting_value))
  }

  const deletedStrategyIds = readJson<string[]>(prefix + DELETED_STRATEGIES_KEY, [])
  const deletedStrategySet = new Set(deletedStrategyIds)
  const strategies = readJson<Array<Record<string, unknown>>>(prefix + STRATEGIES_KEY, [])
  const localStrategyIds = new Set(strategies.filter((item) => typeof item.id === 'string').map((item) => String(item.id)))
  const strategyRows = strategies.filter((item) => typeof item.id === 'string').map((item) => ({
    user_id: userId, strategy_id: String(item.id), strategy: item,
  }))
  const mergedStrategies = [...strategies]
  for (const row of cloudStrategies) {
    if (!localStrategyIds.has(row.strategy_id) && !deletedStrategySet.has(row.strategy_id)) {
      mergedStrategies.push(row.strategy)
      strategyRows.push({ user_id: userId, strategy_id: row.strategy_id, strategy: row.strategy })
    }
  }
  if (mergedStrategies.length) localStorage.setItem(prefix + STRATEGIES_KEY, JSON.stringify(mergedStrategies))

  const localPerformance = readJson<Record<string, Record<string, { wins: number; losses: number; neutral?: number }>>>(prefix + PERFORMANCE_KEY, {})
  for (const row of cloudPerformance) {
    localPerformance[row.account_type] ??= {}
    if (!localPerformance[row.account_type][row.strategy_id]) {
      localPerformance[row.account_type][row.strategy_id] = { wins: row.wins, losses: row.losses, neutral: row.neutral }
    }
  }
  if (Object.keys(localPerformance).length) localStorage.setItem(prefix + PERFORMANCE_KEY, JSON.stringify(localPerformance))
  const performanceRows = Object.entries(localPerformance).flatMap(([account, items]) =>
    account === 'demo' || account === 'real'
      ? Object.entries(items).map(([strategyId, value]) => ({
        user_id: userId, account_type: account, strategy_id: strategyId,
        wins: Math.max(0, Number(value.wins) || 0), losses: Math.max(0, Number(value.losses) || 0),
        neutral: Math.max(0, Number(value.neutral) || 0),
      }))
      : [],
  )

  const clearHistory = localStorage.getItem(prefix + HISTORY_CLEAR_KEY) === 'true'
  const localHistory = readJson<StoredTrade[]>(prefix + HISTORY_KEY, [])
  const historyMap = new Map<string, StoredTrade>()
  for (const item of (clearHistory ? [] : cloudHistory.map(historyFromRow))) {
    const key = [item.id, item.accountType, item.mode ?? 'robot'].join(':')
    historyMap.set(key, item)
  }
  for (const item of localHistory) historyMap.set([item.id, item.accountType, item.mode ?? 'robot'].join(':'), item)
  const mergedHistory = [...historyMap.values()].sort((a, b) => b.time - a.time).slice(0, 500)
  if (mergedHistory.length) localStorage.setItem(prefix + HISTORY_KEY, JSON.stringify(mergedHistory))
  const historyRows = mergedHistory.map((item) => historyToRow(userId, item))

  const strategyDeleteParams = new URLSearchParams({ user_id: `eq.${userId}` })
  if (deletedStrategyIds.length) {
    const inFilter = `in.(${deletedStrategyIds.map((id) => `"${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`
    strategyDeleteParams.set('strategy_id', inFilter)
  }
  const strategyDeleteQuery = deletedStrategyIds.length ? `?${strategyDeleteParams.toString()}` : ''
  const historyDeleteQuery = `?user_id=eq.${encodeURIComponent(userId)}`
  await Promise.all([
    deletedStrategyIds.length ? removeRows('go_trade_strategies', session.access_token, strategyDeleteQuery) : Promise.resolve(),
    clearHistory ? removeRows('go_trade_trade_history', session.access_token, historyDeleteQuery) : Promise.resolve(),
    upsert('go_trade_user_settings', session.access_token, localSettingRows),
    upsert('go_trade_strategies', session.access_token, strategyRows),
    upsert('go_trade_strategy_performance', session.access_token, performanceRows),
    upsert('go_trade_trade_history', session.access_token, historyRows),
  ])
  if (deletedStrategyIds.length) localStorage.removeItem(prefix + DELETED_STRATEGIES_KEY)
  if (clearHistory) localStorage.removeItem(prefix + HISTORY_CLEAR_KEY)
  if (mergedHistory.length !== localHistory.length || cloudHistory.length || clearHistory) window.dispatchEvent(new Event('go-trade-history-updated'))
}

/** Best-effort sync; network failures never block the trading interface. */
export function startUserDataSync(session: SyncSession) {
  if (typeof window === 'undefined') return () => {}
  let stopped = false
  let inFlight = false
  let rerun = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const changed = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(run, 700)
  }
  const run = () => {
    if (inFlight) { rerun = true; return }
    inFlight = true
    void syncUserData(session).catch((error) => {
      if (!stopped) console.warn('[Go Trade] Sincronização Supabase adiada:', error)
    }).finally(() => {
      inFlight = false
      if (rerun && !stopped) { rerun = false; changed() }
    })
  }
  run()
  window.addEventListener(CHANGE_EVENT, changed)
  window.addEventListener('online', changed)
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    window.removeEventListener(CHANGE_EVENT, changed)
    window.removeEventListener('online', changed)
  }
}

export function notifyUserDataChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_EVENT))
}

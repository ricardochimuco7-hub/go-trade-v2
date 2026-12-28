import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
import type { ContractType } from './deriv'

export type StoredTrade = {
  id: number
  time: number
  type: ContractType
  stake: number
  profit: number
  mode?: 'robot' | 'ai' | 'manual'
  accountType: 'demo' | 'real'
  currency: string
  symbol: string
  strategyId?: string
}

const STORAGE_KEY = 'go-trade-v2.trade-history.v1'
const HISTORY_CLEAR_KEY = 'go-trade-v2.history-cleared.v1'
const MAX_HISTORY = 500
export const TRADE_HISTORY_UPDATED_EVENT = 'go-trade-history-updated'

export function readTradeHistory(): StoredTrade[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(userStorageKey(STORAGE_KEY)) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is StoredTrade =>
      item && typeof item === 'object' &&
      Number.isFinite(item.id) && Number.isFinite(item.time) &&
      ['CALL', 'PUT', 'DIGITEVEN', 'DIGITODD', 'DIGITMATCH', 'DIGITDIFF'].includes(item.type) &&
      Number.isFinite(item.stake) && Number.isFinite(item.profit) &&
      (item.accountType === 'demo' || item.accountType === 'real') &&
      typeof item.currency === 'string' && typeof item.symbol === 'string',
    ).slice(0, MAX_HISTORY)
  } catch {
    return []
  }
}

export function recordTradeHistory(trade: StoredTrade) {
  if (typeof localStorage === 'undefined') return
  try {
    const history = readTradeHistory()
    if (history.some((item) => item.id === trade.id && item.accountType === trade.accountType && (item.mode ?? 'robot') === (trade.mode ?? 'robot'))) return
    localStorage.setItem(userStorageKey(STORAGE_KEY), JSON.stringify([trade, ...history].slice(0, MAX_HISTORY)))
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRADE_HISTORY_UPDATED_EVENT)); notifyUserDataChanged()
  } catch { /* Keep the live trading session independent from browser storage. */ }
}

export function clearTradeHistory() {
  if (typeof localStorage === 'undefined') return
  try { localStorage.removeItem(userStorageKey(STORAGE_KEY)); localStorage.setItem(userStorageKey(HISTORY_CLEAR_KEY), 'true'); notifyUserDataChanged() } catch { /* Ignore storage restrictions. */ }
}

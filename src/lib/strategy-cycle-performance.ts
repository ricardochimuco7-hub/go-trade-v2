import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
import type { StrategyPerformance } from './strategy-config.ts'
import { readTradeHistory } from './trade-history.ts'

type StoredCyclePerformance = {
  wins: number
  losses: number
  neutral: number
  cycleIds: string[]
}
type StoredCycleData = Record<string, Record<string, StoredCyclePerformance>>

const STORAGE_KEY = 'go-trade-v2.strategy-cycle-performance.v1'
const MAX_CYCLE_IDS = 2000

function readAll(): StoredCycleData {
  if (typeof localStorage === 'undefined') return {}
  try {
    const parsed = JSON.parse(localStorage.getItem(userStorageKey(STORAGE_KEY)) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed as StoredCycleData : {}
  } catch {
    return {}
  }
}

export function recordStrategyCycleResult(
  accountType: 'demo' | 'real',
  strategyId: string,
  cycleId: string,
  profit: number,
) {
  if (typeof localStorage === 'undefined' || !cycleId || !Number.isFinite(profit)) return
  const all = readAll()
  const account = all[accountType] ?? (all[accountType] = {})
  const result = account[strategyId] ?? (account[strategyId] = { wins: 0, losses: 0, neutral: 0, cycleIds: [] })
  if (result.cycleIds.includes(cycleId)) return
  if (profit > 0) result.wins += 1
  else if (profit < 0) result.losses += 1
  else result.neutral += 1
  result.cycleIds = [...result.cycleIds, cycleId].slice(-MAX_CYCLE_IDS)
  try { localStorage.setItem(userStorageKey(STORAGE_KEY), JSON.stringify(all)); notifyUserDataChanged() } catch { /* Statistics must never interrupt trading. */ }
}

export function readStrategyContractPerformance(
  accountType: 'demo' | 'real',
  strategyId: string,
): StrategyPerformance {
  const trades = readTradeHistory().filter((trade) => trade.accountType === accountType && trade.strategyId === strategyId)
  const wins = trades.filter((trade) => trade.profit > 0).length
  const losses = trades.filter((trade) => trade.profit < 0).length
  const neutral = trades.length - wins - losses
  const decisive = wins + losses
  return { wins, losses, neutral, completed: trades.length, accuracy: decisive ? (wins / decisive) * 100 : null }
}

export function readStrategyCyclePerformance(
  accountType: 'demo' | 'real',
  strategyId: string,
): StrategyPerformance {
  const result = readAll()[accountType]?.[strategyId]
  const wins = result?.wins ?? 0
  const losses = result?.losses ?? 0
  const neutral = result?.neutral ?? 0
  const completed = wins + losses + neutral
  const decisive = wins + losses
  return { wins, losses, neutral, completed, accuracy: decisive ? (wins / decisive) * 100 : null }
}

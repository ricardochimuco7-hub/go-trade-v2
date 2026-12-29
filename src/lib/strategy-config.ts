import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
export type StrategyParity = 'even' | 'odd'
export type StrategyContract = 'DIGITEVEN' | 'DIGITODD'

export type ParityStrategy = {
  id: string
  name: string
  triggerParity: StrategyParity
  sequenceLength: number
  contract: StrategyContract
  enabled: boolean
  builtIn?: boolean
  kind?: 'parity' | 'confluence'
}

export type StrategyPerformance = {
  wins: number
  losses: number
  neutral: number
  completed: number
  accuracy: number | null
}

export const DEFAULT_STRATEGIES: ParityStrategy[] = [
  { id: 'even-3', name: '3 pares → Ímpar', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITODD', enabled: true, builtIn: true },
  { id: 'odd-3', name: '3 ímpares → Par', triggerParity: 'odd', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, builtIn: true },
  { id: 'even-4', name: '4 pares → Ímpar', triggerParity: 'even', sequenceLength: 4, contract: 'DIGITODD', enabled: true, builtIn: true },
  { id: 'odd-4', name: '4 ímpares → Par', triggerParity: 'odd', sequenceLength: 4, contract: 'DIGITEVEN', enabled: true, builtIn: true },
  { id: 'confluence-2h-8h', name: 'Confluência 2h-8h', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, builtIn: true, kind: 'confluence' },
]

const CONFIG_KEY = 'go-trade-v2.strategies.v1'
const DELETED_STRATEGIES_KEY = 'go-trade-v2.deleted-strategy-ids.v1'
const PERFORMANCE_KEY = 'go-trade-v2.strategy-performance.v1'
const CONFLUENCE_ENABLE_MIGRATION_KEY = 'go-trade-v2.confluence-enable-migration.v1'

// Operation model: one-shot normal mode or automatic Martingale recovery.
export type RecoveryMode = 'normal' | 'recovery'
const RECOVERY_MODE_KEY = 'go-trade-v2.recovery-mode.v1'
const CONFLUENCE_RECOVERY_MODES_KEY = 'go-trade-v2.confluence-recovery-modes.v1'

export type ConfluenceRecoveryModes = { legacy: RecoveryMode; ticks: RecoveryMode }
const DEFAULT_CONFLUENCE_RECOVERY_MODES: ConfluenceRecoveryModes = { legacy: 'recovery', ticks: 'recovery' }

export function readConfluenceRecoveryModes(): ConfluenceRecoveryModes {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_CONFLUENCE_RECOVERY_MODES }
  try {
    const value = JSON.parse(localStorage.getItem(userStorageKey(CONFLUENCE_RECOVERY_MODES_KEY)) ?? 'null')
    return {
      legacy: value?.legacy === 'normal' ? 'normal' : 'recovery',
      ticks: value?.ticks === 'normal' ? 'normal' : 'recovery',
    }
  } catch { return { ...DEFAULT_CONFLUENCE_RECOVERY_MODES } }
}

export function saveConfluenceRecoveryModes(modes: ConfluenceRecoveryModes) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(userStorageKey(CONFLUENCE_RECOVERY_MODES_KEY), JSON.stringify(modes))
    notifyUserDataChanged()
  } catch { /* Keep current selections if local storage is unavailable. */ }
}

export function readRecoveryMode(): RecoveryMode {
  if (typeof localStorage === 'undefined') return 'recovery'
  try {
    return localStorage.getItem(userStorageKey(RECOVERY_MODE_KEY)) === 'normal' ? 'normal' : 'recovery'
  } catch {
    return 'recovery'
  }
}

export function saveRecoveryMode(mode: RecoveryMode) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(userStorageKey(RECOVERY_MODE_KEY), mode); notifyUserDataChanged() } catch { /* Keep the current selection if storage is unavailable. */ }
}

type StoredPerformance = Record<string, Record<string, { wins: number; losses: number; neutral?: number }>>

export function validateStrategy(strategy: ParityStrategy, existing: ParityStrategy[] = []) {
  const name = strategy.name.trim()
  if (!name) return 'Dê um nome à estratégia.'
  if (!Number.isInteger(strategy.sequenceLength) || strategy.sequenceLength < 2 || strategy.sequenceLength > 10)
    return 'A sequência deve ter entre 2 e 10 dígitos.'
  if (existing.some((item) => item.id !== strategy.id && item.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase()))
    return 'Já existe uma estratégia com esse nome.'
  if (existing.some((item) => item.id !== strategy.id && item.triggerParity === strategy.triggerParity && item.sequenceLength === strategy.sequenceLength))
    return 'Já existe uma regra para essa sequência.'
  const expected = strategy.triggerParity === 'even' ? 'DIGITODD' : 'DIGITEVEN'
  if (strategy.contract !== expected) return 'A entrada deve ser na paridade oposta à sequência.'
  return ''
}

export function getStrategySignals(
  parity: StrategyParity,
  streak: number,
  strategies: ParityStrategy[],
) {
  return strategies
    .filter((strategy) => strategy.kind !== 'confluence' && strategy.id !== 'confluence-2h-8h' && strategy.enabled && strategy.triggerParity === parity && strategy.sequenceLength === streak)
    .map((strategy) => ({ strategyId: strategy.id, type: strategy.contract }))
}

export function calculatePerformance(wins: number, losses: number, neutral = 0): StrategyPerformance {
  const completed = wins + losses + neutral
  const decisive = wins + losses
  // Neutral/void outcomes are completed trades, but are not wins or losses.
  return { wins, losses, neutral, completed, accuracy: decisive ? (wins / decisive) * 100 : null }
}

export function ensureAtLeastOneParityStrategy(strategies: ParityStrategy[]): ParityStrategy[] {
  const hasParity = (items: ParityStrategy[]) => items.some((item) =>
    item.kind !== 'confluence' && item.id !== 'confluence-2h-8h',
  )
  let next = [...strategies]
  if (!hasParity(next)) {
    const fallback = DEFAULT_STRATEGIES.find((item) => item.id === 'even-3')!
    next = [{ ...fallback }, ...next]
  }
  if (!next.some((item) => item.enabled && item.kind !== 'confluence' && item.id !== 'confluence-2h-8h')) {
    const fallback = next.find((item) => item.kind !== 'confluence' && item.id !== 'confluence-2h-8h')!
    next = next.map((item) => item.id === fallback.id ? { ...item, enabled: true } : item)
  }
  return next
}

function enableConfluenceForThisRelease(strategies: ParityStrategy[]): ParityStrategy[] {
  if (typeof localStorage === 'undefined') return strategies
  try {
    if (localStorage.getItem(userStorageKey(CONFLUENCE_ENABLE_MIGRATION_KEY)) === 'done') return strategies
    const enabled = strategies.map((item) =>
      item.id === 'confluence-2h-8h' || item.kind === 'confluence'
        ? { ...item, enabled: true }
        : item,
    )
    // Persist the explicit activation once, then respect the user's future
    // checkbox choice instead of re-enabling it on every page load.
    localStorage.setItem(userStorageKey(CONFIG_KEY), JSON.stringify(enabled))
    localStorage.setItem(userStorageKey(CONFLUENCE_ENABLE_MIGRATION_KEY), 'done')
    return enabled
  } catch {
    return strategies.map((item) =>
      item.id === 'confluence-2h-8h' || item.kind === 'confluence'
        ? { ...item, enabled: true }
        : item,
    )
  }
}

export function readStrategies(): ParityStrategy[] {
  if (typeof localStorage === 'undefined') return DEFAULT_STRATEGIES
  try {
    const raw = localStorage.getItem(userStorageKey(CONFIG_KEY))
    if (!raw) return enableConfluenceForThisRelease(DEFAULT_STRATEGIES)
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return enableConfluenceForThisRelease(DEFAULT_STRATEGIES)
    const valid = parsed.filter((item): item is ParityStrategy =>
      item && typeof item.id === 'string' && typeof item.name === 'string' &&
      (item.triggerParity === 'even' || item.triggerParity === 'odd') &&
      Number.isInteger(item.sequenceLength) && item.sequenceLength >= 2 && item.sequenceLength <= 10 &&
      (item.contract === 'DIGITEVEN' || item.contract === 'DIGITODD') &&
      typeof item.enabled === 'boolean' &&
      (item.kind === undefined || item.kind === 'parity' || item.kind === 'confluence'),
    )
    if (!valid.length) return enableConfluenceForThisRelease(DEFAULT_STRATEGIES)
    if (!valid.some((item) => item.id === 'confluence-2h-8h')) {
      valid.push(DEFAULT_STRATEGIES.find((item) => item.id === 'confluence-2h-8h')!)
    }
    const migrated = enableConfluenceForThisRelease(valid)
    const safe = ensureAtLeastOneParityStrategy(migrated)
    if (JSON.stringify(safe) !== JSON.stringify(valid)) saveStrategies(safe)
    return safe
  } catch {
    return enableConfluenceForThisRelease(DEFAULT_STRATEGIES)
  }
}

export function saveStrategies(strategies: ParityStrategy[]) {
  if (typeof localStorage === 'undefined') return
  try {
    const configKey = userStorageKey(CONFIG_KEY)
    const deletedKey = userStorageKey(DELETED_STRATEGIES_KEY)
    const previous = JSON.parse(localStorage.getItem(configKey) ?? '[]') as ParityStrategy[]
    const nextIds = new Set(strategies.map((item) => item.id))
    const deleted = new Set<string>(JSON.parse(localStorage.getItem(deletedKey) ?? '[]') as string[])
    for (const item of previous) if (!nextIds.has(item.id)) deleted.add(item.id)
    for (const item of strategies) deleted.delete(item.id)
    localStorage.setItem(deletedKey, JSON.stringify([...deleted]))
    localStorage.setItem(configKey, JSON.stringify(strategies))
    notifyUserDataChanged()
  } catch { /* Strategy changes remain in the current view if storage is unavailable. */ }
}

export function recordStrategyResult(accountType: 'demo' | 'real', strategyId: string, profit: number) {
  if (typeof localStorage === 'undefined') return
  const all: StoredPerformance = (() => {
    try { return JSON.parse(localStorage.getItem(userStorageKey(PERFORMANCE_KEY)) ?? '{}') as StoredPerformance }
    catch { return {} }
  })()
  const account = all[accountType] ?? (all[accountType] = {})
  const result = account[strategyId] ?? (account[strategyId] = { wins: 0, losses: 0, neutral: 0 })
  if (profit > 0) result.wins += 1
  else if (profit < 0) result.losses += 1
  else result.neutral = (result.neutral ?? 0) + 1
  try { localStorage.setItem(userStorageKey(PERFORMANCE_KEY), JSON.stringify(all)); notifyUserDataChanged() } catch { /* Keep trading independent from browser storage availability. */ }
}

export function readStrategyPerformance(accountType: 'demo' | 'real', strategyId: string): StrategyPerformance {
  if (typeof localStorage === 'undefined') return calculatePerformance(0, 0)
  try {
    const all = JSON.parse(localStorage.getItem(userStorageKey(PERFORMANCE_KEY)) ?? '{}') as StoredPerformance
    const result = all[accountType]?.[strategyId]
    return calculatePerformance(result?.wins ?? 0, result?.losses ?? 0, result?.neutral ?? 0)
  } catch {
    return calculatePerformance(0, 0)
  }
}

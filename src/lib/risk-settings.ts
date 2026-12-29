import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
export type RiskSettings = {
  initial: string; multiplier: string; maxSteps: string; maxStake: string; maxLosses: string; target: string; limit: string
}
export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  initial: '0,35', multiplier: '2,2', maxSteps: '2', maxStake: '5,00', maxLosses: '3', target: '2,00', limit: '4,00',
}
const STORAGE_KEY = 'go-trade-v2.risk-settings.v1'
const fields = Object.keys(DEFAULT_RISK_SETTINGS) as (keyof RiskSettings)[]
function isPreviousBuiltInDefault(v: Record<string, unknown>) { return v.initial === '0,35' && v.multiplier === '2,2' && v.maxSteps === '7' && v.maxStake === '5,00' && v.maxLosses === '3' && v.target === '2,00' && v.limit === '4,00' }
function isPreviousThreeGaleDefault(v: Record<string, unknown>) { return v.initial === '0,35' && v.multiplier === '2,2' && v.maxSteps === '4' && v.maxStake === '5,00' && v.maxLosses === '3' && v.target === '2,00' && v.limit === '4,00' }
function isPreviousIncompleteDefault(v: Record<string, unknown>) { return v.initial === '0,35' && v.multiplier === '2,2' && v.maxSteps === '5' && v.maxStake === '5,00' && v.maxLosses === '3' && v.target === '' && v.limit === '' }
export function readRiskSettings(): RiskSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_RISK_SETTINGS }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(userStorageKey(STORAGE_KEY)) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_RISK_SETTINGS }
    const values = parsed as Record<string, unknown>
    if (isPreviousBuiltInDefault(values) || isPreviousThreeGaleDefault(values) || isPreviousIncompleteDefault(values)) { saveRiskSettings(DEFAULT_RISK_SETTINGS); return { ...DEFAULT_RISK_SETTINGS } }
    const settings = Object.fromEntries(fields.map((field) => [field, typeof values[field] === 'string' ? values[field] : DEFAULT_RISK_SETTINGS[field]])) as RiskSettings
    if (!/^\\d+$/.test(settings.maxSteps) || Number(settings.maxSteps) > 2 || Number(settings.maxSteps) < 1) settings.maxSteps = '2'
    return settings
  } catch { return { ...DEFAULT_RISK_SETTINGS } }
}
export function saveRiskSettings(settings: RiskSettings) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(userStorageKey(STORAGE_KEY), JSON.stringify(settings)); notifyUserDataChanged() } catch { /* Trading remains available if browser storage is full. */ }
}
export function resetRiskSettings() { saveRiskSettings(DEFAULT_RISK_SETTINGS); return { ...DEFAULT_RISK_SETTINGS } }

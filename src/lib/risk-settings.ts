export type RiskSettings = {
  initial: string
  multiplier: string
  maxSteps: string
  maxStake: string
  maxLosses: string
  target: string
  limit: string
  tickWindow: string
  stakePercent: string
  takeProfitPercent: string
  stopLossPercent: string
  recoveryEnabled: string
}

export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  initial: '0,35',
  multiplier: '2,2',
  maxSteps: '7',
  maxStake: '5,00',
  maxLosses: '3',
  target: '2,00',
  limit: '4,00',
  tickWindow: '8',
  stakePercent: '0,5',
  takeProfitPercent: '3',
  stopLossPercent: '3',
  recoveryEnabled: 'false',
}

const STORAGE_KEY = 'go-trade-v2.risk-settings.v1'
const fields = Object.keys(DEFAULT_RISK_SETTINGS) as (keyof RiskSettings)[]

function isPreviousIncompleteDefault(values: Record<string, unknown>) {
  return values.initial === '0,35' &&
    values.multiplier === '2,2' &&
    values.maxSteps === '5' &&
    values.maxStake === '5,00' &&
    values.maxLosses === '3' &&
    values.target === '' &&
    values.limit === ''
}

export function readRiskSettings(): RiskSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_RISK_SETTINGS }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_RISK_SETTINGS }
    const values = parsed as Record<string, unknown>
    // Upgrade the previous built-in defaults without overwriting user-defined limits.
    if (isPreviousIncompleteDefault(values)) {
      saveRiskSettings(DEFAULT_RISK_SETTINGS)
      return { ...DEFAULT_RISK_SETTINGS }
    }
    return Object.fromEntries(fields.map((field) => [
      field,
      typeof values[field] === 'string' ? values[field] : DEFAULT_RISK_SETTINGS[field],
    ])) as RiskSettings
  } catch {
    return { ...DEFAULT_RISK_SETTINGS }
  }
}

export function saveRiskSettings(settings: RiskSettings) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)) } catch { /* Trading remains available if browser storage is full. */ }
}

export function resetRiskSettings() {
  saveRiskSettings(DEFAULT_RISK_SETTINGS)
  return { ...DEFAULT_RISK_SETTINGS }
}

import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'

export type ParityConfluenceSettings = {
  enabled: boolean
}

const SETTINGS_KEY = 'go-trade-v2.parity-confluence.v1'

export function readParityConfluenceSettings(): ParityConfluenceSettings {
  if (typeof localStorage === 'undefined') return { enabled: false }
  try {
    const value = JSON.parse(localStorage.getItem(userStorageKey(SETTINGS_KEY)) ?? 'null')
    return { enabled: value?.enabled === true }
  } catch {
    return { enabled: false }
  }
}

export function saveParityConfluenceSettings(settings: ParityConfluenceSettings) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(userStorageKey(SETTINGS_KEY), JSON.stringify({ enabled: settings.enabled }))
    notifyUserDataChanged()
  } catch { /* Keep the active view usable when storage is unavailable. */ }
}

export type ParityConfluenceAnalysis = {
  checks: {
    last1000: boolean
    last500: boolean
    last100: boolean
    last20: boolean
    alternating6: boolean
    opposingRunUnder6: boolean
  }
  strength: number
  availableTicks: number
  latestParity: 'even' | 'odd' | null
}

function lastDigit(quote: number, pipSize: number) {
  return Math.round(Math.abs(quote) * 10 ** pipSize) % 10
}

function majorityMatches(digits: number[], target: 'even' | 'odd') {
  if (!digits.length) return false
  const matches = digits.filter(digit => digit % 2 === 0 ? target === 'even' : target === 'odd').length
  return matches > digits.length / 2
}

export function analyzeParityConfluence(
  quotes: number[],
  pipSize: number,
  target: 'DIGITEVEN' | 'DIGITODD',
): ParityConfluenceAnalysis {
  const digits = quotes.filter(Number.isFinite).map(quote => lastDigit(quote, pipSize)).slice(-1000)
  const parities = digits.map(digit => digit % 2 === 0 ? 'even' as const : 'odd' as const)
  const targetParity = target === 'DIGITEVEN' ? 'even' : 'odd'
  const latestParity = parities.at(-1) ?? null
  const last = (count: number) => digits.length >= count ? digits.slice(-count) : []
  const lastSix = parities.slice(-6)
  const alternating6 = lastSix.length === 6 &&
    lastSix.every((parity, index) => index === 0 || parity !== lastSix[index - 1]) &&
    latestParity !== null && (latestParity === 'even' ? 'odd' : 'even') === targetParity
  let opposingRun = 0
  for (let index = parities.length - 1; index >= 0 && parities[index] !== targetParity; index--) opposingRun++
  const checks = {
    last1000: majorityMatches(last(1000), targetParity),
    last500: majorityMatches(last(500), targetParity),
    last100: majorityMatches(last(100), targetParity),
    last20: majorityMatches(last(20), targetParity),
    alternating6,
    opposingRunUnder6: parities.length > 0 && opposingRun < 6,
  }
  return {
    checks,
    strength: Object.values(checks).filter(Boolean).length,
    availableTicks: digits.length,
    latestParity,
  }
}

export function requiredParityConfluence(sequenceLength: number) {
  return sequenceLength >= 4 ? 5 : 4
}

export function passesParityConfluence(
  analysis: ParityConfluenceAnalysis,
  sequenceLength: number,
) {
  return analysis.strength >= requiredParityConfluence(sequenceLength)
}

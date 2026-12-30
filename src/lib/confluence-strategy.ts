import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
import type { Tick } from './deriv'

export const CONFLUENCE_WINDOWS = [2, 3, 4, 5, 6, 8] as const
export type ConfluenceMode = 'matches' | 'differs' | 'parity'
export type ConfluenceParity = 'even' | 'odd'
export type ConfluenceMinimumStrength = 4 | 5 | 6

const MINIMUM_STRENGTH_KEY = 'go-trade-v2.confluence-minimum'
export function readConfluenceMinimumStrength(): ConfluenceMinimumStrength {
  if (typeof localStorage === 'undefined') return 4
  try {
    const value = Number(localStorage.getItem(userStorageKey(MINIMUM_STRENGTH_KEY)) ?? 4)
    return value === 5 || value === 6 ? value : 4
  } catch { return 4 }
}
export function saveConfluenceMinimumStrength(value: ConfluenceMinimumStrength) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(userStorageKey(MINIMUM_STRENGTH_KEY), String(value)); notifyUserDataChanged() } catch { /* Keep the in-memory selection if storage is unavailable. */ }
}

export type ConfluenceWindow = {
  hours: number
  ticks: number
  mostFrequent: string
  mostPercent: number
  leastFrequent: string
  leastPercent: number
  evenPercent: number
  oddPercent: number
  digitPercentages: number[]
  dominantDigit: number | null
  dominantParity: ConfluenceParity | null
}

export type ConfluenceAnalysis = {
  windows: ConfluenceWindow[]
  dominantDigit: number | null
  digitAgreement: number
  dominantParity: ConfluenceParity | null
  parityAgreement: number
  latestEpoch: number
}

function lastDigit(tick: Tick) {
  const fixed = Math.abs(tick.quote).toFixed(tick.pip_size)
  return Number(fixed.slice(-1))
}

function percent(count: number, total: number) {
  return total ? Math.round((count / total) * 1000) / 10 : 0
}

export function analyzeConfluence(ticks: Tick[], nowEpoch = Math.floor(Date.now() / 1000)): ConfluenceAnalysis {
  // useMarket already supplies unique, ascending ticks. Keep that fast path so
  // live updates do not allocate a Map and sort thousands of samples each time.
  let ordered = ticks
  let sortedUnique = true
  for (let index = 1; index < ticks.length; index += 1) {
    if (ticks[index].epoch <= ticks[index - 1].epoch) {
      sortedUnique = false
      break
    }
  }
  if (!sortedUnique) {
    const unique = new Map<number, Tick>()
    for (const tick of ticks) {
      if (Number.isFinite(tick.epoch) && Number.isFinite(tick.quote)) unique.set(tick.epoch, tick)
    }
    ordered = [...unique.values()].sort((a, b) => a.epoch - b.epoch)
  } else if (ticks.some((tick) => !Number.isFinite(tick.epoch) || !Number.isFinite(tick.quote))) {
    ordered = ticks.filter((tick) => Number.isFinite(tick.epoch) && Number.isFinite(tick.quote))
  }

  const referenceEpoch = ordered.at(-1)?.epoch ?? nowEpoch
  const countsByWindow = CONFLUENCE_WINDOWS.map(() => Array.from({ length: 10 }, () => 0))
  const evenByWindow = CONFLUENCE_WINDOWS.map(() => 0)
  const oddByWindow = CONFLUENCE_WINDOWS.map(() => 0)
  const totals = CONFLUENCE_WINDOWS.map(() => 0)
  const earliest = referenceEpoch - 8 * 3600

  // One pass over the eight-hour series, accumulating all six windows.
  for (const tick of ordered) {
    if (tick.epoch < earliest || tick.epoch > referenceEpoch) continue
    const digit = lastDigit(tick)
    const age = referenceEpoch - tick.epoch
    for (let index = 0; index < CONFLUENCE_WINDOWS.length; index += 1) {
      if (age > CONFLUENCE_WINDOWS[index] * 3600) continue
      countsByWindow[index][digit] += 1
      totals[index] += 1
      if (digit % 2 === 0) evenByWindow[index] += 1
      else oddByWindow[index] += 1
    }
  }

  const windows = CONFLUENCE_WINDOWS.map((hours, index): ConfluenceWindow => {
    const counts = countsByWindow[index]
    const total = totals[index]
    const max = Math.max(0, ...counts)
    const min = total ? Math.min(...counts) : 0
    const most = total ? counts.map((count, digit) => count === max ? digit : -1).filter((digit) => digit >= 0) : []
    const least = total ? counts.map((count, digit) => count === min ? digit : -1).filter((digit) => digit >= 0) : []
    const even = evenByWindow[index]
    const odd = oddByWindow[index]
    return {
      hours, ticks: total,
      mostFrequent: most.length ? most.join('/') : '—',
      mostPercent: percent(max, total),
      leastFrequent: least.length ? least.join('/') : '—',
      leastPercent: percent(min, total),
      evenPercent: percent(even, total),
      oddPercent: percent(odd, total),
      digitPercentages: counts.map((count) => percent(count, total)),
      dominantDigit: most.length === 1 ? most[0] : null,
      dominantParity: even === odd || !total ? null : even > odd ? 'even' : 'odd',
    }
  })

  const digitVotes = Array.from({ length: 10 }, (_, digit) => ({
    digit,
    votes: windows.filter((window) => window.dominantDigit === digit).length,
  }))
  const maxDigitVotes = Math.max(0, ...digitVotes.map((item) => item.votes))
  const digitWinners = digitVotes.filter((item) => item.votes === maxDigitVotes && item.votes > 0)
  const parityVotes = (['even', 'odd'] as const).map((parity) => ({
    parity,
    votes: windows.filter((window) => window.dominantParity === parity).length,
  }))
  const maxParityVotes = Math.max(0, ...parityVotes.map((item) => item.votes))
  const parityWinners = parityVotes.filter((item) => item.votes === maxParityVotes && item.votes > 0)
  const digitAgreement = digitWinners.length === 1 ? maxDigitVotes : 0
  const parityAgreement = parityWinners.length === 1 ? maxParityVotes : 0
  return {
    windows,
    dominantDigit: digitAgreement > 0 ? digitWinners[0].digit : null,
    digitAgreement,
    dominantParity: parityAgreement > 0 ? parityWinners[0].parity : null,
    parityAgreement,
    latestEpoch: referenceEpoch,
  }
}

// A confluence confirmation validates market strength and freshness. The
// active parity sequence remains responsible for choosing PAR or ÍMPAR;
// coupling this filter to its historical majority would suppress the opposite
// sequence direction on markets with a persistent parity bias.
export function hasFreshConfluenceConfirmation(
  signal: { type: string; epoch: number } | null,
  lastConsumedEpoch: number,
) {
  return Boolean(signal && Number.isFinite(signal.epoch) && signal.epoch > lastConsumedEpoch)
}

export function getConfluenceTradeSignal(
  analysis: ConfluenceAnalysis,
  mode: ConfluenceMode,
  minimumStrength: 4 | 5 | 6 = 4,
): { type: 'DIGITMATCH' | 'DIGITDIFF' | 'DIGITEVEN' | 'DIGITODD'; barrier?: number; epoch: number } | null {
  if (!analysis.latestEpoch) return null
  if (mode === 'matches' && analysis.dominantDigit !== null && analysis.digitAgreement >= minimumStrength) {
    return { type: 'DIGITMATCH', barrier: analysis.dominantDigit, epoch: analysis.latestEpoch }
  }
  if (mode === 'differs' && analysis.dominantDigit !== null && analysis.digitAgreement >= minimumStrength) {
    return { type: 'DIGITDIFF', barrier: analysis.dominantDigit, epoch: analysis.latestEpoch }
  }
  // The parity robot follows the parity of the same digit that dominates
  // the selected number of 2h–8h windows (4/6, 5/6 or 6/6).
  if (mode === 'parity' && analysis.dominantDigit !== null && analysis.digitAgreement >= minimumStrength) {
    return { type: analysis.dominantDigit % 2 === 0 ? 'DIGITEVEN' : 'DIGITODD', epoch: analysis.latestEpoch }
  }
  return null
}

const MODE_KEY = 'go-trade-v2.confluence-mode.v1'
export function readConfluenceMode(): ConfluenceMode {
  // The Go Trade robot only opens PAR/ÍMPAR contracts, so the confluence
  // filter must also produce a parity signal. Ignore legacy Matches/Differs
  // preferences that could never be executed by this robot.
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(userStorageKey(MODE_KEY), 'parity'); notifyUserDataChanged() } catch { /* Preference migration is best-effort. */ }
  }
  return 'parity'
}
export function saveConfluenceMode(mode: ConfluenceMode) {
  if (typeof localStorage !== 'undefined') localStorage.setItem(userStorageKey(MODE_KEY), mode); notifyUserDataChanged()
}

export type AiSignal = { type: 'DIGITEVEN' | 'DIGITODD'; epoch: number; symbol: string } | null

export function selectFreshAiContract(
  signal: AiSignal,
  lastConsumedEpoch: number,
): { type: 'DIGITEVEN' | 'DIGITODD'; epoch: number } | null {
  if (!signal || !Number.isFinite(signal.epoch) || signal.epoch <= lastConsumedEpoch) return null
  if (signal.type !== 'DIGITEVEN' && signal.type !== 'DIGITODD') return null
  return { type: signal.type, epoch: signal.epoch }
}

const LAST_CONSUMED_PREFIX = 'go-trade-v2.ai-hybrid-last-consumed.v2.'

export function readLastConsumedAiEpoch(symbol: string): number {
  if (typeof localStorage === 'undefined') return 0
  try {
    const value = Number(localStorage.getItem(LAST_CONSUMED_PREFIX + symbol))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

export function saveLastConsumedAiEpoch(symbol: string, epoch: number) {
  if (!Number.isFinite(epoch) || epoch <= 0 || typeof localStorage === 'undefined') return
  try { localStorage.setItem(LAST_CONSUMED_PREFIX + symbol, String(epoch)) } catch { /* Optional guard against replay. */ }
}

export function getAiEpochForEntry(signal: { epoch: number } | null, recovering: boolean): number | undefined {
  return !recovering && signal ? signal.epoch : undefined
}

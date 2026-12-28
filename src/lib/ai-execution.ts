export type AiSignal = { type: 'DIGITMATCH'; barrier: number; epoch: number; symbol: string } | null

export function selectFreshAiContract(
  signal: AiSignal,
  lastConsumedEpoch: number,
): { type: 'DIGITMATCH'; barrier: number; epoch: number } | null {
  if (!signal || !Number.isFinite(signal.epoch) || signal.epoch <= lastConsumedEpoch) return null
  if (!Number.isInteger(signal.barrier) || signal.barrier < 0 || signal.barrier > 9) return null
  return { type: 'DIGITMATCH', barrier: signal.barrier, epoch: signal.epoch }
}

const LAST_CONSUMED_PREFIX = 'go-trade-v2.ai-hybrid-last-consumed.v1.'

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

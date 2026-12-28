export type AiSignal = { type: 'DIGITMATCH'; barrier: number; epoch: number; symbol: string } | null

export function selectFreshAiContract(
  signal: AiSignal,
  lastConsumedEpoch: number,
): { type: 'DIGITMATCH'; barrier: number; epoch: number } | null {
  if (!signal || !Number.isFinite(signal.epoch) || signal.epoch <= lastConsumedEpoch) return null
  if (!Number.isInteger(signal.barrier) || signal.barrier < 0 || signal.barrier > 9) return null
  return { type: 'DIGITMATCH', barrier: signal.barrier, epoch: signal.epoch }
}

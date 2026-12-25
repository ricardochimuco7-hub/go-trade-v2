export type AiBias = 'CALL' | 'PUT' | 'AGUARDAR'

export function selectFreshAiContract(
  bias: AiBias,
  epoch: number,
  lastConsumedEpoch: number,
): { type: 'CALL' | 'PUT'; epoch: number } | null {
  if (bias === 'AGUARDAR' || !Number.isFinite(epoch) || epoch <= lastConsumedEpoch) return null
  return { type: bias, epoch }
}

export type ParityContract = 'DIGITEVEN' | 'DIGITODD'

export function isParityRunChange(
  previous: 'even' | 'odd' | null,
  next: 'even' | 'odd',
) {
  return previous !== null && previous !== next
}

export function getSequenceSignal(
  parity: 'even' | 'odd',
  streak: number,
): ParityContract | null {
  if (streak !== 3 && streak !== 4) return null
  return parity === 'even' ? 'DIGITODD' : 'DIGITEVEN'
}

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

export function getEvenOddSignal(digits: number[], triggerLength = 6): ParityContract | null {
  if (!Number.isInteger(triggerLength) || triggerLength < 1 || digits.length < triggerLength) return null
  const recent = digits.slice(-triggerLength)
  if (recent.some((digit) => !Number.isInteger(digit) || digit < 0 || digit > 9)) return null
  if (recent.every((digit) => digit % 2 === 1)) return 'DIGITEVEN'
  if (recent.every((digit) => digit % 2 === 0)) return 'DIGITODD'
  return null
}

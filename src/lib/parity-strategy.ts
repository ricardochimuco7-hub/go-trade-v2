export type ParityContract = 'DIGITEVEN' | 'DIGITODD'

export function getLastDigit(quote: number, pipSize: number): number | null {
  if (
    !Number.isFinite(quote) ||
    !Number.isInteger(pipSize) ||
    pipSize < 0 ||
    pipSize > 12
  ) return null
  return Number(quote.toFixed(pipSize).slice(-1))
}

export function getParityStreak(digits: number[]): number {
  const last = digits.at(-1)
  if (last === undefined || !Number.isInteger(last) || last < 0 || last > 9) return 0
  let count = 0
  for (let index = digits.length - 1; index >= 0; index--) {
    const digit = digits[index]
    if (!Number.isInteger(digit) || digit < 0 || digit > 9 || digit % 2 !== last % 2) break
    count++
  }
  return count
}

/** Three or four equal-parity results signal the opposite parity. */
export function getSequenceSignal(digits: number[]): ParityContract | null {
  const streak = getParityStreak(digits)
  if (streak !== 3 && streak !== 4) return null
  return digits.at(-1)! % 2 === 0 ? 'DIGITODD' : 'DIGITEVEN'
}

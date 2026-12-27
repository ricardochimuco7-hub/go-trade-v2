import type { Tick } from './deriv'
import type { ParityStrategy } from './strategy-config'

export type BacktestResult = {
  strategyId: string
  wins: number
  losses: number
  operations: number
  cycles: number
  accuracy: number | null
}

function parityOf(tick: Tick): 'even' | 'odd' {
  const digit = Number(tick.quote.toFixed(tick.pip_size).slice(-1))
  return digit % 2 === 0 ? 'even' : 'odd'
}

/**
 * Simulate strategy signals using the operator's Martingale cycle length.
 * A cycle is successful if at least one of its attempts wins; it is a loss
 * only when every attempt in that cycle loses. Incomplete trailing cycles
 * are excluded so the percentage is based on completed cycles only.
 */
export function backtestStrategies(
  ticks: Tick[],
  strategies: ParityStrategy[],
  martingaleLevels = 3,
): BacktestResult[] {
  const levels = Number.isInteger(martingaleLevels) && martingaleLevels > 0
    ? martingaleLevels
    : 3

  return strategies.map((strategy) => {
    if (strategy.kind === 'confluence') {
      return { strategyId: strategy.id, wins: 0, losses: 0, operations: 0, cycles: 0, accuracy: null }
    }
    let streak = 0
    let previous: 'even' | 'odd' | null = null
    const outcomes: boolean[] = []
    for (let index = 0; index < ticks.length - 1; index += 1) {
      const current = parityOf(ticks[index])
      streak = current === previous ? streak + 1 : 1
      previous = current
      if (current !== strategy.triggerParity || streak !== strategy.sequenceLength) continue
      const next = parityOf(ticks[index + 1])
      const expected = strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
      outcomes.push(next === expected)
    }

    const recent = outcomes.slice(-100)
    let wins = 0
    let losses = 0
    for (let index = 0; index + levels <= recent.length; index += levels) {
      const cycle = recent.slice(index, index + levels)
      if (cycle.some(Boolean)) wins += 1
      else losses += 1
    }
    const cycles = wins + losses
    return {
      strategyId: strategy.id,
      wins,
      losses,
      operations: recent.length,
      cycles,
      accuracy: cycles ? (wins / cycles) * 100 : null,
    }
  })
}

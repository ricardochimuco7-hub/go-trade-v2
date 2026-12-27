import type { Tick } from './deriv'
import type { ParityStrategy } from './strategy-config'

export type BacktestResult = {
  strategyId: string
  wins: number
  losses: number
  operations: number
  accuracy: number | null
}

function parityOf(tick: Tick): 'even' | 'odd' {
  const digit = Number(tick.quote.toFixed(tick.pip_size).slice(-1))
  return digit % 2 === 0 ? 'even' : 'odd'
}

/** Evaluate the most recent 100 hypothetical signals found in available history. */
export function backtestStrategies(ticks: Tick[], strategies: ParityStrategy[]): BacktestResult[] {
  return strategies.map((strategy) => {
    let streak = 0
    let previous: 'even' | 'odd' | null = null
    const outcomes: boolean[] = []
    for (let index = 0; index < ticks.length - 1; index += 1) {
      const current = parityOf(ticks[index])
      streak = current === previous ? streak + 1 : 1
      previous = current
      if ((current !== strategy.triggerParity && strategy.triggerParity !== 'both') || streak !== strategy.sequenceLength) continue
      const next = parityOf(ticks[index + 1])
      const expected = strategy.contract === 'OPPOSITE' ? (current === 'even' ? 'odd' : 'even') : strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
      outcomes.push(next === expected)
    }
    const recent = outcomes.slice(-100)
    const wins = recent.filter(Boolean).length
    const losses = recent.length - wins
    const operations = recent.length
    return { strategyId: strategy.id, wins, losses, operations, accuracy: operations ? wins / operations * 100 : null }
  })
}

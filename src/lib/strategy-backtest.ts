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

/**
 * Replays each enabled rule against the latest 100 market ticks.
 * A signal is evaluated against the immediately following tick.
 * This is a historical simulation, not a live trade or profit estimate.
 */
export function backtestStrategies(ticks: Tick[], strategies: ParityStrategy[]): BacktestResult[] {
  const window = ticks.slice(-100)
  return strategies.map((strategy) => {
    let wins = 0
    let losses = 0
    let streak = 0
    let previous: 'even' | 'odd' | null = null
    for (let index = 0; index < window.length - 1; index += 1) {
      const current = parityOf(window[index])
      streak = current === previous ? streak + 1 : 1
      previous = current
      if (current !== strategy.triggerParity || streak !== strategy.sequenceLength) continue
      const next = parityOf(window[index + 1])
      const expected = strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
      if (next === expected) wins += 1
      else losses += 1
    }
    const operations = wins + losses
    return { strategyId: strategy.id, wins, losses, operations, accuracy: operations ? wins / operations * 100 : null }
  })
}

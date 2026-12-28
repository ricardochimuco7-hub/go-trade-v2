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
 * Replays each strategy's real entry cycle: the signal tick is followed by
 * the initial contract on the next tick, then any configured gales use each
 * subsequent tick in the same direction. Signals observed during an open
 * cycle are consumed but never start overlapping cycles. Incomplete final
 * cycles are excluded from the accuracy calculation.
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
    if (strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h') {
      return { strategyId: strategy.id, wins: 0, losses: 0, operations: 0, cycles: 0, accuracy: null }
    }

    let streak = 0
    let previous: 'even' | 'odd' | null = null
    let runConsumed = false
    let cycleActive = false
    let cycleAttempts = 0
    let expected: 'even' | 'odd' = strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
    let attemptsInCycle = 0
    const completedCycles: { won: boolean; operations: number }[] = []

    for (const tick of ticks) {
      const current = parityOf(tick)
      if (current !== previous) {
        streak = 1
        previous = current
        runConsumed = false
      } else {
        streak += 1
      }

      const signal = !runConsumed &&
        current === strategy.triggerParity &&
        streak === strategy.sequenceLength

      if (signal) runConsumed = true

      if (cycleActive) {
        cycleAttempts += 1
        attemptsInCycle += 1
        if (current === expected) {
          completedCycles.push({ won: true, operations: attemptsInCycle })
          cycleActive = false
          cycleAttempts = 0
          attemptsInCycle = 0
        } else if (cycleAttempts >= levels) {
          completedCycles.push({ won: false, operations: attemptsInCycle })
          cycleActive = false
          cycleAttempts = 0
          attemptsInCycle = 0
        }
        continue
      }

      if (signal) {
        cycleActive = true
        cycleAttempts = 0
        attemptsInCycle = 0
        expected = strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
      }
    }

    const recent = completedCycles.slice(-100)
    const wins = recent.filter((cycle) => cycle.won).length
    const losses = recent.length - wins
    const operations = recent.reduce((total, cycle) => total + cycle.operations, 0)
    const cycles = recent.length
    return {
      strategyId: strategy.id,
      wins,
      losses,
      operations,
      cycles,
      accuracy: cycles ? (wins / cycles) * 100 : null,
    }
  })
}

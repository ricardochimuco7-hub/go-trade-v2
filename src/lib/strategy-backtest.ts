import type { Tick } from './deriv'
import { getRobotStrategySignal, type RobotStrategyId } from './strategy-signals'
import { lastDigit } from './use-market'

export type BacktestLevel = {
  wins: number
  samples: number
  rate: number | null
}

export type HistoricalStrategyResult = {
  ticks: number
  signals: number
  wins: number
  rate: number | null
  cycles: number
  cycleWins: number
  cycleRate: number | null
  levels: BacktestLevel[]
  recentCycles: number
  recentCycleWins: number
  recentCycleRate: number | null
  recentLevels: BacktestLevel[]
}

/**
 * Offline walk-forward evaluator. It behaves like a paper-trading robot:
 * every strategy sees only ticks available at that moment, enters on its
 * signal, advances one Gale after a loss, and closes the virtual cycle on
 * the first win or after G6. It never reads account settings or places trades.
 */
export function backtestStrategy(
  strategyId: RobotStrategyId,
  ticks: Tick[],
  tickWindow = 100,
): HistoricalStrategyResult {
  const emptyLevels = () => Array.from({ length: 7 }, () => ({
    wins: 0,
    samples: 0,
    rate: null,
  } as BacktestLevel))
  if (strategyId === 'hybrid-ai') {
    return {
      ticks: 0, signals: 0, wins: 0, rate: null,
      cycles: 0, cycleWins: 0, cycleRate: null,
      levels: emptyLevels(), recentCycles: 0, recentCycleWins: 0,
      recentCycleRate: null, recentLevels: emptyLevels(),
    }
  }

  const history = ticks.slice().sort((a, b) => a.epoch - b.epoch).slice(-Math.max(5, tickWindow))
  let signals = 0
  let wins = 0
  const completed: { wonLevel: number | null; reached: number[] }[] = []
  let index = 4

  while (index < history.length - 1) {
    const reached: number[] = [0]
    let wonLevel: number | null = null
    let gale = 0
    let cycleStarted = false
    let cycleCompleted = false

    while (gale <= 6 && index < history.length - 1) {
      const prefix = history.slice(0, index + 1)
      let contract: 'DIGITEVEN' | 'DIGITODD' | null = null
      try {
        contract = getRobotStrategySignal(strategyId, prefix).contract
      } catch {
        contract = null
      }
      if (!contract) {
        index += 1
        continue
      }

      cycleStarted = true
      signals += 1
      const outcomeDigit = lastDigit(history[index + 1])
      const won = (outcomeDigit % 2 === 0) === (contract === 'DIGITEVEN')
      if (won) {
        wins += 1
        wonLevel = gale
        cycleCompleted = true
        break
      }
      if (gale < 6) reached.push(gale + 1)
      gale += 1
      if (gale > 6) cycleCompleted = true
      index += 1
    }

    if (cycleStarted && cycleCompleted) {
      completed.push({ wonLevel, reached })
      // The next cycle begins after the outcome tick of this completed cycle.
      index += 1
    } else if (!cycleStarted) {
      index += 1
    } else {
      // Do not count a cycle still waiting for its next signal at the end of the window.
      break
    }
  }

  const summarize = (cycles: { wonLevel: number | null; reached: number[] }[]): BacktestLevel[] =>
    Array.from({ length: 7 }, (_, level) => {
      const eligible = level === 0 ? cycles : cycles.filter(cycle => cycle.reached.includes(level))
      const levelWins = eligible.filter(cycle => cycle.wonLevel === level).length
      return { wins: levelWins, samples: eligible.length, rate: eligible.length ? levelWins / eligible.length * 100 : null }
    })

  const recent = completed.slice(-100)
  const cycleWins = completed.filter(cycle => cycle.wonLevel !== null).length
  const recentCycleWins = recent.filter(cycle => cycle.wonLevel !== null).length
  return {
    ticks: history.length,
    signals,
    wins,
    rate: signals ? wins / signals * 100 : null,
    cycles: completed.length,
    cycleWins,
    cycleRate: completed.length ? cycleWins / completed.length * 100 : null,
    levels: summarize(completed),
    recentCycles: recent.length,
    recentCycleWins,
    recentCycleRate: recent.length ? recentCycleWins / recent.length * 100 : null,
    recentLevels: summarize(recent),
  }
}

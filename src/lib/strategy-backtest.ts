import type { Tick } from './deriv'
import { getRobotStrategySignal, type RobotStrategyId } from './strategy-signals'
import { lastDigit } from './use-market'

export type HistoricalStrategyResult = {
  signals: number
  wins: number
  rate: number | null
}

/**
 * Walk-forward replay: each signal sees only ticks that existed before the
 * next tick. The next tick is used solely as the outcome, never as input.
 */
export function backtestStrategy(
  strategyId: RobotStrategyId,
  ticks: Tick[],
): HistoricalStrategyResult {
  if (strategyId === 'hybrid-ai' || ticks.length < 5) {
    return { signals: 0, wins: 0, rate: null }
  }

  const history = ticks.slice().sort((a, b) => a.epoch - b.epoch).slice(-100)
  let signals = 0
  let wins = 0

  for (let index = 4; index < history.length; index += 1) {
    const prefix = history.slice(0, index)
    try {
      const signal = getRobotStrategySignal(strategyId, prefix)
      if (!signal.contract) continue
      signals += 1
      const nextDigit = lastDigit(history[index])
      const predictedEven = signal.contract === 'DIGITEVEN'
      if ((nextDigit % 2 === 0) === predictedEven) wins += 1
    } catch {
      // A strategy that cannot evaluate a historical window contributes no sample.
    }
  }

  return {
    signals,
    wins,
    rate: signals ? (wins / signals) * 100 : null,
  }
}

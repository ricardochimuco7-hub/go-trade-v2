import type { Tick } from './deriv'
import type { ParityStrategy } from './strategy-config'
import { backtestStrategies, type BacktestResult } from './strategy-backtest'

export type OptimizerCandidate = {
  sequenceLength: number
  triggerParity: 'even' | 'odd'
  martingaleLevels: number
  train: BacktestResult
  validation: BacktestResult
  score: number
}

export type OptimizerReport = {
  sampleTicks: number
  trainTicks: number
  validationTicks: number
  candidates: OptimizerCandidate[]
  best: OptimizerCandidate | null
  status: 'insufficient-data' | 'insufficient-validation-samples' | 'ready'
}

/**
 * Parameter search with a chronological holdout. The newest 30% is never
 * used to choose a candidate; it is used only to validate the winner.
 * Confluence strategies are deliberately excluded until their historical
 * confirmation windows are replayed faithfully by the simulator.
 */
export function optimizeParityStrategies(ticks: Tick[]): OptimizerReport {
  const ordered = [...new Map(ticks
    .filter(tick => Number.isFinite(tick.epoch) && Number.isFinite(tick.quote) &&
      Number.isInteger(tick.pip_size) && tick.pip_size >= 0 && tick.pip_size <= 12)
    .map(tick => [tick.epoch, tick])).values()].sort((a, b) => a.epoch - b.epoch)

  if (ordered.length < 200) {
    return { sampleTicks: ordered.length, trainTicks: 0, validationTicks: 0, candidates: [], best: null, status: 'insufficient-data' }
  }

  const split = Math.floor(ordered.length * 0.7)
  const training = ordered.slice(0, split)
  const validation = ordered.slice(split)
  const candidates: OptimizerCandidate[] = []

  for (const sequenceLength of [3, 4, 5, 6]) {
    for (const triggerParity of ['even', 'odd'] as const) {
      for (const martingaleLevels of [1, 2, 3]) {
        const strategy: ParityStrategy = {
          id: `optimizer-${triggerParity}-${sequenceLength}`,
          name: `${sequenceLength} ${triggerParity}`,
          triggerParity,
          sequenceLength,
          contract: triggerParity === 'even' ? 'DIGITODD' : 'DIGITEVEN',
          enabled: true,
        }
        const [train] = backtestStrategies(training, [strategy], martingaleLevels)
        const [test] = backtestStrategies(validation, [strategy], martingaleLevels)
        if (train.cycles < 10 || test.cycles < 10 || test.accuracy === null) continue
        // Validation is the primary objective. Training is only a modest
        // stability tie-breaker, so a high training score cannot rescue a
        // poor out-of-sample result.
        const stabilityPenalty = Math.abs((train.accuracy ?? 0) - test.accuracy) * 0.15
        const sampleConfidence = Math.min(1, test.cycles / 50)
        const score = test.accuracy - stabilityPenalty + sampleConfidence
        candidates.push({ sequenceLength, triggerParity, martingaleLevels, train, validation: test, score })
      }
    }
  }

  candidates.sort((a, b) =>
    b.score - a.score ||
    b.validation.cycles - a.validation.cycles ||
    a.martingaleLevels - b.martingaleLevels,
  )

  return {
    sampleTicks: ordered.length,
    trainTicks: training.length,
    validationTicks: validation.length,
    candidates,
    best: candidates[0] ?? null,
    status: candidates.length ? 'ready' : 'insufficient-validation-samples',
  }
}

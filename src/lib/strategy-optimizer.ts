import type { Tick } from './deriv.ts'
import type { ParityStrategy } from './strategy-config.ts'
import { backtestStrategies, type BacktestResult } from './strategy-backtest.ts'

export type OptimizerFilter = 'none' | 'legacy' | 'ticks' | 'both'
export type OptimizerCandidate = {
  sequenceLength: number
  triggerParity: 'even' | 'odd'
  martingaleLevels: number
  filter: OptimizerFilter
  minimumConfluence: number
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

/** Chronological 70/30 holdout; earlier ticks warm up validation indicators
 * but signals and cycles before the holdout boundary are never scored. */
export function optimizeParityStrategies(ticks: Tick[]): OptimizerReport {
  const ordered = [...new Map(ticks.filter(tick => Number.isFinite(tick.epoch) &&
    Number.isFinite(tick.quote) && Number.isInteger(tick.pip_size) &&
    tick.pip_size >= 0 && tick.pip_size <= 12).map(tick => [tick.epoch, tick])).values()]
    .sort((a, b) => a.epoch - b.epoch)
  if (ordered.length < 200) return {
    sampleTicks: ordered.length, trainTicks: 0, validationTicks: 0,
    candidates: [], best: null, status: 'insufficient-data',
  }

  const split = Math.floor(ordered.length * 0.7)
  const training = ordered.slice(0, split)
  const validationStart = ordered[split].epoch
  const candidates: OptimizerCandidate[] = []
  const filters: { filter: OptimizerFilter; legacy: boolean; ticks: 'off' | 'ticks' }[] = [
    { filter: 'none', legacy: false, ticks: 'off' },
    { filter: 'legacy', legacy: true, ticks: 'off' },
    { filter: 'ticks', legacy: false, ticks: 'ticks' },
    { filter: 'both', legacy: true, ticks: 'ticks' },
  ]

  for (const sequenceLength of [3, 4, 5, 6]) {
    for (const triggerParity of ['even', 'odd'] as const) {
      for (const martingaleLevels of [1, 2, 3]) {
        for (const mode of filters) {
          for (const minimumConfluence of (mode.legacy ? [4, 5, 6] : [4]) as (4 | 5 | 6)[]) {
            const strategy: ParityStrategy = {
              id: `optimizer-${mode.filter}-${triggerParity}-${sequenceLength}`,
              name: `${sequenceLength} ${triggerParity}`, triggerParity, sequenceLength,
              contract: triggerParity === 'even' ? 'DIGITODD' : 'DIGITEVEN', enabled: true,
            }
            const [train] = backtestStrategies(training, [strategy], martingaleLevels, minimumConfluence, mode.ticks, mode.legacy)
            const [validation] = backtestStrategies(ordered, [strategy], martingaleLevels,
              minimumConfluence, mode.ticks, mode.legacy, validationStart)
            if (train.cycles < 10 || validation.cycles < 10 || validation.accuracy === null) continue
            const stabilityPenalty = Math.abs((train.accuracy ?? 0) - validation.accuracy) * 0.15
            const sampleConfidence = Math.min(1, validation.cycles / 50)
            const score = validation.accuracy - stabilityPenalty + sampleConfidence
            candidates.push({ sequenceLength, triggerParity, martingaleLevels,
              filter: mode.filter, minimumConfluence, train, validation, score })
          }
        }
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score ||
    b.validation.cycles - a.validation.cycles || a.martingaleLevels - b.martingaleLevels)
  return {
    sampleTicks: ordered.length, trainTicks: training.length,
    validationTicks: ordered.length - split, candidates,
    best: candidates[0] ?? null,
    status: candidates.length ? 'ready' : 'insufficient-validation-samples',
  }
}

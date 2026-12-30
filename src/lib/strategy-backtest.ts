import type { Tick } from './deriv.ts'
import type { ParityStrategy } from './strategy-config.ts'
import { analyzeConfluence, getConfluenceTradeSignal } from './confluence-strategy.ts'
import { analyzeParityConfluence, passesParityConfluence } from './parity-confluence.ts'

export type BacktestResult = {
  strategyId: string
  wins: number
  losses: number
  operations: number
  cycles: number
  accuracy: number | null
}

function parityOf(tick: Tick): 'even' | 'odd' {
  const digit = Number(Math.abs(tick.quote).toFixed(tick.pip_size).slice(-1))
  return digit % 2 === 0 ? 'even' : 'odd'
}

/** Replays sequence signals and optional filters. Holdout ticks before
 * evaluationStartEpoch are used only to warm up historical indicators. */
export function backtestStrategies(
  ticks: Tick[],
  strategies: ParityStrategy[],
  martingaleLevels = 3,
  minimumConfluence: 4 | 5 | 6 = 4,
  parityFilter: 'off' | 'ticks' = 'off',
  legacyConfluence = false,
  evaluationStartEpoch = Number.NEGATIVE_INFINITY,
): BacktestResult[] {
  const levels = Number.isInteger(martingaleLevels) && martingaleLevels > 0 ? martingaleLevels : 3
  const ordered = [...new Map(ticks.filter(tick => Number.isFinite(tick.epoch) && Number.isFinite(tick.quote))
    .map(tick => [tick.epoch, tick])).values()].sort((a, b) => a.epoch - b.epoch)

  return strategies.map(strategy => {
    let streak = 0
    let previous: 'even' | 'odd' | null = null
    let runConsumed = false
    let cycleActive = false
    let cycleAttempts = 0
    let attemptsInCycle = 0
    const expected: 'even' | 'odd' = strategy.contract === 'DIGITEVEN' ? 'even' : 'odd'
    let lastConfluenceEpoch = -1
    const completed: { won: boolean; operations: number }[] = []

    for (let index = 0; index < ordered.length; index++) {
      const tick = ordered[index]
      const current = parityOf(tick)
      if (current !== previous) { streak = 1; previous = current; runConsumed = false }
      else streak += 1
      const sequenceSignal = !runConsumed && current === strategy.triggerParity && streak === strategy.sequenceLength
      if (sequenceSignal) runConsumed = true

      if (cycleActive) {
        cycleAttempts++
        attemptsInCycle++
        if (current === expected) {
          completed.push({ won: true, operations: attemptsInCycle })
          cycleActive = false; cycleAttempts = 0; attemptsInCycle = 0
        } else if (cycleAttempts >= levels) {
          completed.push({ won: false, operations: attemptsInCycle })
          cycleActive = false; cycleAttempts = 0; attemptsInCycle = 0
        }
        continue
      }
      if (!sequenceSignal || tick.epoch < evaluationStartEpoch) continue

      const useLegacy = legacyConfluence || strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h'
      if (useLegacy) {
        const analysis = analyzeConfluence(ordered.slice(0, index + 1), tick.epoch)
        const confirmation = getConfluenceTradeSignal(analysis, 'parity', minimumConfluence)
        if (!confirmation || confirmation.epoch <= lastConfluenceEpoch || confirmation.type !== strategy.contract) continue
        lastConfluenceEpoch = confirmation.epoch
      }
      if (parityFilter === 'ticks') {
        const quotes = ordered.slice(Math.max(0, index - 999), index + 1).map(sample => sample.quote)
        const analysis = analyzeParityConfluence(quotes, tick.pip_size, strategy.contract)
        if (!passesParityConfluence(analysis, strategy.sequenceLength)) continue
      }
      cycleActive = true
      cycleAttempts = 0
      attemptsInCycle = 0
    }

    const recent = completed.slice(-100)
    const wins = recent.filter(cycle => cycle.won).length
    const losses = recent.length - wins
    const operations = recent.reduce((total, cycle) => total + cycle.operations, 0)
    const cycles = recent.length
    return { strategyId: strategy.id, wins, losses, operations, cycles, accuracy: cycles ? wins / cycles * 100 : null }
  })
}

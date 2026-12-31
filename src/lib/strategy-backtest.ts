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

type SavedVirtualCycle = { wonLevel: number | null; reached: number[]; time: number }
type SavedVirtualState = {
  lastProcessedEpoch: number
  pendingContract: 'DIGITEVEN' | 'DIGITODD' | null
  currentCycle: { gale: number; reached: number[] } | null
  attempts: number
  attemptWins: number
  cycles: SavedVirtualCycle[]
}
const VIRTUAL_PREFIX = 'go-trade-virtual-evaluator-v1'

function emptyVirtualState(): SavedVirtualState {
  return { lastProcessedEpoch: 0, pendingContract: null, currentCycle: null, attempts: 0, attemptWins: 0, cycles: [] }
}

/**
 * Incremental paper-trading evaluator. It persists its own virtual history per
 * market and strategy, independently from account performance and real trades.
 * Each new public tick settles the previous virtual signal, then asks the
 * strategy for the next signal using only ticks available up to that moment.
 */
export function updateVirtualStrategyPerformance(
  strategyId: RobotStrategyId,
  symbol: string,
  ticks: Tick[],
  tickWindow = 200,
): HistoricalStrategyResult {
  const emptyLevels = () => Array.from({ length: 7 }, () => ({ wins: 0, samples: 0, rate: null } as BacktestLevel))
  if (strategyId === 'hybrid-ai') {
    return { ticks: ticks.length, signals: 0, wins: 0, rate: null, cycles: 0, cycleWins: 0, cycleRate: null, levels: emptyLevels(), recentCycles: 0, recentCycleWins: 0, recentCycleRate: null, recentLevels: emptyLevels() }
  }

  const key = `${VIRTUAL_PREFIX}:${symbol}:${tickWindow}:${strategyId}`
  let state = emptyVirtualState()
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as SavedVirtualState).cycles)) {
        const candidate = parsed as SavedVirtualState
        if (typeof candidate.lastProcessedEpoch === 'number' && Array.isArray(candidate.cycles)) {
          state = { ...emptyVirtualState(), ...candidate }
        }
      }
    }
  } catch {
    state = emptyVirtualState()
  }

  const ordered = ticks.slice().sort((a, b) => a.epoch - b.epoch)
  for (let index = 0; index < ordered.length; index += 1) {
    const tick = ordered[index]
    if (tick.epoch <= state.lastProcessedEpoch) continue

    if (state.pendingContract && state.currentCycle) {
      const won = (lastDigit(tick) % 2 === 0) === (state.pendingContract === 'DIGITEVEN')
      state.attempts += 1
      if (won) state.attemptWins += 1
      if (won || state.currentCycle.gale === 6) {
        state.cycles.push({
          time: tick.epoch * 1000,
          wonLevel: won ? state.currentCycle.gale : null,
          reached: [...state.currentCycle.reached],
        })
        if (state.cycles.length > 1000) state.cycles = state.cycles.slice(-1000)
        state.currentCycle = null
      } else {
        state.currentCycle.gale += 1
        state.currentCycle.reached.push(state.currentCycle.gale)
      }
      state.pendingContract = null
    }

    const prefix = ordered.slice(Math.max(0, index - Math.max(5, tickWindow) + 1), index + 1)
    if (prefix.length >= 5 && !state.pendingContract) {
      try {
        const signal = getRobotStrategySignal(strategyId, prefix)
        if (signal.contract) {
          state.currentCycle ??= { gale: 0, reached: [0] }
          state.pendingContract = signal.contract
        }
      } catch {
        // Keep monitoring; a strategy error must not affect real trading.
      }
    }
    state.lastProcessedEpoch = tick.epoch
  }

  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // Virtual history is best-effort and never blocks the real dashboard.
  }

  const summarize = (cycles: SavedVirtualCycle[]): BacktestLevel[] =>
    Array.from({ length: 7 }, (_, level) => {
      const eligible = level === 0 ? cycles : cycles.filter(cycle => cycle.reached.includes(level))
      const levelWins = eligible.filter(cycle => cycle.wonLevel === level).length
      return { wins: levelWins, samples: eligible.length, rate: eligible.length ? levelWins / eligible.length * 100 : null }
    })
  const recent = state.cycles.slice(-100)
  const cycleWins = state.cycles.filter(cycle => cycle.wonLevel !== null).length
  const recentCycleWins = recent.filter(cycle => cycle.wonLevel !== null).length
  return {
    ticks: Math.min(ordered.length, Math.max(5, tickWindow)),
    signals: state.attempts,
    wins: state.attemptWins,
    rate: state.attempts ? state.attemptWins / state.attempts * 100 : null,
    cycles: state.cycles.length,
    cycleWins,
    cycleRate: state.cycles.length ? cycleWins / state.cycles.length * 100 : null,
    levels: summarize(state.cycles),
    recentCycles: recent.length,
    recentCycleWins,
    recentCycleRate: recent.length ? recentCycleWins / recent.length * 100 : null,
    recentLevels: summarize(recent),
  }
}

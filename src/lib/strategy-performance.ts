import type { RobotStrategyId } from './strategy-signals'

export type StrategyCycle = {
  time: number
  wonLevel: number | null
  reached: number[]
}

export type LevelPerformance = {
  wins: number
  samples: number
  rate: number | null
}

export type StrategyPerformance = {
  cycles: number
  recentCycles: number
  cycleWinRate: number | null
  recentCycleWinRate: number | null
  lifetime: LevelPerformance[]
  recent: LevelPerformance[]
}

const STORAGE_PREFIX = 'go-trade-performance-v1'

export const ROBOT_STRATEGIES: { id: RobotStrategyId; label: string }[] = [
  { id: 'hybrid-ai', label: 'Análise IA Híbrida' },
  { id: 'original', label: 'Estratégia Original' },
  { id: 'technical-pro', label: 'Análise Técnica PRO' },
  { id: 'transition-parity', label: 'Transição Par/Ímpar' },
  { id: 'total-confluence', label: 'Confluência Total' },
  { id: 'digit-pattern', label: 'Padrão de Dígitos' },
]

function storageKey(accountId: string, strategyId: RobotStrategyId) {
  return `${STORAGE_PREFIX}:${accountId}:${strategyId}`
}

export function recordStrategyCycle(
  accountId: string,
  strategyId: RobotStrategyId,
  cycle: StrategyCycle,
) {
  try {
    const key = storageKey(accountId, strategyId)
    const raw = localStorage.getItem(key)
    const saved: unknown = raw ? JSON.parse(raw) : []
    const cycles = Array.isArray(saved) ? saved as StrategyCycle[] : []
    cycles.push(cycle)
    localStorage.setItem(key, JSON.stringify(cycles))
  } catch {
    // Statistics must never interrupt a real trading settlement.
  }
}

function summarize(cycles: StrategyCycle[]): LevelPerformance[] {
  return Array.from({ length: 7 }, (_, level) => {
    const eligible = level === 0
      ? cycles
      : cycles.filter(cycle => cycle.reached.includes(level))
    const wins = eligible.filter(cycle => cycle.wonLevel === level).length
    return {
      wins,
      samples: eligible.length,
      rate: eligible.length ? (wins / eligible.length) * 100 : null,
    }
  })
}

export function getStrategyPerformance(
  accountId: string,
  strategyId: RobotStrategyId,
): StrategyPerformance {
  let cycles: StrategyCycle[] = []
  try {
    const raw = localStorage.getItem(storageKey(accountId, strategyId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) {
      cycles = parsed.filter((item): item is StrategyCycle =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as StrategyCycle).time === 'number' &&
        Array.isArray((item as StrategyCycle).reached) &&
        ((item as StrategyCycle).wonLevel === null ||
          Number.isInteger((item as StrategyCycle).wonLevel)),
      )
    }
  } catch {
    cycles = []
  }
  const recentCycles = cycles.slice(-100)
  return {
    cycles: cycles.length,
    recentCycles: recentCycles.length,
    cycleWinRate: cycles.length ? (cycles.filter(cycle => cycle.wonLevel !== null).length / cycles.length) * 100 : null,
    recentCycleWinRate: recentCycles.length ? (recentCycles.filter(cycle => cycle.wonLevel !== null).length / recentCycles.length) * 100 : null,
    lifetime: summarize(cycles),
    recent: summarize(recentCycles),
  }
}

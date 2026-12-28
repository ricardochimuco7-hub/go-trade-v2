import type { Tick } from './deriv'

export const AI_MIN_EXECUTION_SCORE = 60

export const AI_SCORE_WINDOWS = [
  { hours: 2, weight: 25 },
  { hours: 3, weight: 20 },
  { hours: 4, weight: 18 },
  { hours: 5, weight: 15 },
  { hours: 6, weight: 12 },
  { hours: 8, weight: 10 },
] as const

export type DigitScore = {
  digit: number
  score: number
  windowsPresent: number
  weightedFrequency: number
  reason: string
}
export type AiScoreAnalysis = {
  digits: DigitScore[]
  evenPercent: number
  oddPercent: number
  parityProjection: 'PAR' | 'ÍMPAR' | 'EQUILIBRADO'
  overPercent: number
  underPercent: number
  overUnderProjection: 'OVER' | 'UNDER' | 'EQUILIBRADO'
  windowSummary: { hours: number; ticks: number; dominantDigit: number | null }[]
  latestEpoch: number
  sufficient: boolean
}

export function aiLastDigit(tick: Tick) {
  return Number(Math.abs(tick.quote).toFixed(tick.pip_size).slice(-1))
}
const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value))
const pct = (part: number, total: number) => total ? part / total * 100 : 0

export function analyzeAiScore(ticks: Tick[], nowEpoch = Math.floor(Date.now() / 1000)): AiScoreAnalysis {
  const unique = new Map<number, Tick>()
  for (const tick of ticks) if (Number.isFinite(tick.epoch) && Number.isFinite(tick.quote)) unique.set(tick.epoch, tick)
  const all = [...unique.values()].sort((a, b) => a.epoch - b.epoch)
  const latestEpoch = all.at(-1)?.epoch ?? nowEpoch
  const recent8h = all.filter(t => t.epoch >= latestEpoch - 8 * 3600)
  const windows = AI_SCORE_WINDOWS.map(({ hours, weight }) => {
    const sample = recent8h.filter(t => t.epoch >= latestEpoch - hours * 3600)
    const counts = Array.from({ length: 10 }, () => 0)
    sample.forEach(t => counts[aiLastDigit(t)]++)
    const max = Math.max(...counts)
    const winners = counts.map((n, digit) => n === max && sample.length ? digit : -1).filter(n => n >= 0)
    return { hours, weight, sample, counts, total: sample.length, dominantDigit: winners.length === 1 ? winners[0] : null }
  })
  const parityTicks = recent8h.map(aiLastDigit)
  const evenCount = parityTicks.filter(d => d % 2 === 0).length
  const oddCount = parityTicks.length - evenCount
  const overCount = parityTicks.filter(d => d >= 5).length
  const underCount = parityTicks.length - overCount
  const parityProjection = evenCount === oddCount ? 'EQUILIBRADO' : evenCount > oddCount ? 'PAR' : 'ÍMPAR'
  const overUnderProjection = overCount === underCount ? 'EQUILIBRADO' : overCount > underCount ? 'OVER' : 'UNDER'
  const short20 = all.slice(-20).map(aiLastDigit)
  const short50 = all.slice(-50).map(aiLastDigit)
  const short100 = all.slice(-100).map(aiLastDigit)
  const shortCounts = (samples: number[], digit: number) => samples.length ? samples.filter(d => d === digit).length / samples.length * 100 : 10
  const totalWeight = AI_SCORE_WINDOWS.reduce((sum, w) => sum + w.weight, 0)
  const digits = Array.from({ length: 10 }, (_, digit): DigitScore => {
    const windowPercents = windows.map(w => pct(w.counts[digit], w.total))
    const weightedFrequency = windows.reduce((sum, w, i) => sum + windowPercents[i] * w.weight, 0) / totalWeight
    const windowsPresent = windows.filter(w => w.dominantDigit === digit).length
    const confluence = windowsPresent / 6 * 100
    const deviation = clamp((weightedFrequency - 10) * 8)
    const parityMatch = parityProjection !== 'EQUILIBRADO' && (digit % 2 === 0 ? 'PAR' : 'ÍMPAR') === parityProjection
    const parityScore = parityMatch ? 100 : parityProjection === 'EQUILIBRADO' ? 50 : 0
    const zoneMatch = overUnderProjection !== 'EQUILIBRADO' && (digit >= 5 ? 'OVER' : 'UNDER') === overUnderProjection
    const zoneScore = zoneMatch ? 100 : overUnderProjection === 'EQUILIBRADO' ? 50 : 0
    const shortScore = (shortCounts(short20, digit) + shortCounts(short50, digit) + shortCounts(short100, digit)) / 3
    const recentScore = clamp((shortScore / 10) * 50)
    const mean = windowPercents.reduce((a, b) => a + b, 0) / 6
    const variance = windowPercents.reduce((sum, p) => sum + (p - mean) ** 2, 0) / 6
    const stability = clamp(100 - Math.sqrt(variance) * 5)
    const score = Math.round(clamp(
      confluence * .25 + deviation * .20 + parityScore * .10 +
      zoneScore * .10 + recentScore * .20 + stability * .15
    ))
    const reasonParts = [
      `${windowsPresent}/6 janelas acima dos 10%`,
      parityMatch ? 'paridade dominante' : '',
      zoneMatch ? 'zona dominante' : '',
      weightedFrequency > 10 ? `desvio +${(weightedFrequency - 10).toFixed(1)}%` : 'frequência sem desvio positivo',
    ].filter(Boolean)
    return { digit, score, windowsPresent, weightedFrequency, reason: reasonParts.join(' · ') }
  }).sort((a, b) => b.score - a.score || b.weightedFrequency - a.weightedFrequency || a.digit - b.digit)
  return {
    digits,
    evenPercent: pct(evenCount, parityTicks.length),
    oddPercent: pct(oddCount, parityTicks.length),
    parityProjection,
    overPercent: pct(overCount, parityTicks.length),
    underPercent: pct(underCount, parityTicks.length),
    overUnderProjection,
    windowSummary: windows.map(w => ({ hours: w.hours, ticks: w.total, dominantDigit: w.dominantDigit })),
    latestEpoch,
    sufficient: windows.every(w => w.total > 0) && all.length >= 100 && latestEpoch >= nowEpoch - 120,
  }
}

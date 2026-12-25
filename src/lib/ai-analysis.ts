import type { Tick } from './deriv'

export type MarketAnalysis = {
  regime: 'alta' | 'baixa' | 'lateral' | 'dados-insuficientes'
  bias: 'CALL' | 'PUT' | 'AGUARDAR'
  rsi: number | null
  emaFast: number | null
  emaSlow: number | null
  movement: number | null
  volatility: 'baixa' | 'moderada' | 'elevada' | 'indisponível'
  confluence: number
  reasons: string[]
  strategies: { name: string; reading: string; aligned: boolean | null }[]
}

function ema(values: number[], period: number) {
  if (values.length < period) return null
  const alpha = 2 / (period + 1)
  let result = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period
  for (const value of values.slice(period)) result = value * alpha + result * (1 - alpha)
  return result
}

function rsi(values: number[], period = 14) {
  if (values.length <= period) return null
  const changes = values.slice(1).map((value, index) => value - values[index])
  const recent = changes.slice(-period)
  const gains = recent.reduce((sum, value) => sum + Math.max(value, 0), 0) / period
  const losses = recent.reduce((sum, value) => sum + Math.max(-value, 0), 0) / period
  if (losses === 0) return gains === 0 ? 50 : 100
  return 100 - 100 / (1 + gains / losses)
}

export function analyzeMarket(ticks: Tick[]): MarketAnalysis {
  const values = ticks.map((tick) => tick.quote).filter(Number.isFinite)
  if (values.length < 30) {
    return {
      regime: 'dados-insuficientes',
      bias: 'AGUARDAR',
      rsi: null,
      emaFast: null,
      emaSlow: null,
      movement: null,
      volatility: 'indisponível',
      confluence: 0,
      reasons: ['Aguardar pelo menos 30 cotações válidas para uma leitura inicial.'],
      strategies: [
        { name: 'Tendência EMA 9/21', reading: 'A recolher dados', aligned: null },
        { name: 'Momentum RSI 14', reading: 'A recolher dados', aligned: null },
        { name: 'Amplitude recente', reading: 'A recolher dados', aligned: null },
      ],
    }
  }

  const fast = ema(values.slice(-60), 9)
  const slow = ema(values.slice(-60), 21)
  const momentum = rsi(values, 14)
  const recent = values.slice(-15)
  const deltas = recent.slice(1).map((value, index) => Math.abs(value - recent[index]))
  const averageMove = deltas.reduce((sum, value) => sum + value, 0) / Math.max(deltas.length, 1)
  const movement = values.at(-1) ? (averageMove / values.at(-1)!) * 10_000 : 0
  const volatility = movement < 0.8 ? 'baixa' : movement < 2.5 ? 'moderada' : 'elevada'
  const trend = fast !== null && slow !== null ? (fast > slow ? 'CALL' : fast < slow ? 'PUT' : 'AGUARDAR') : 'AGUARDAR'
  const momentumBias = momentum !== null && momentum >= 55 && momentum < 75 ? 'CALL' : momentum !== null && momentum <= 45 && momentum > 25 ? 'PUT' : 'AGUARDAR'
  const netMove = recent.at(-1)! - recent[0]
  const slopeBias = netMove > 0 ? 'CALL' : netMove < 0 ? 'PUT' : 'AGUARDAR'
  const votes = [trend, momentumBias, slopeBias].filter((item) => item !== 'AGUARDAR')
  const callVotes = votes.filter((item) => item === 'CALL').length
  const putVotes = votes.filter((item) => item === 'PUT').length
  const confluence = Math.max(callVotes, putVotes)
  const bias = confluence >= 2 && callVotes !== putVotes ? (callVotes > putVotes ? 'CALL' : 'PUT') : 'AGUARDAR'
  const regime = trend === 'CALL' ? 'alta' : trend === 'PUT' ? 'baixa' : 'lateral'
  const reasons = [
    `EMA 9 ${fast! > slow! ? 'acima' : fast! < slow! ? 'abaixo' : 'junto'} da EMA 21.`,
    `RSI 14 em ${momentum!.toFixed(1)}; leitura de momentum, não de probabilidade.`,
    `Amplitude média recente: ${movement.toFixed(2)} pontos normalizados por 10.000.`,
  ]
  if (bias === 'AGUARDAR') reasons.push('Os critérios não apresentam alinhamento suficiente; não há recomendação de entrada.')
  else reasons.push(`${confluence} de 3 leituras técnicas alinham-se com ${bias}; isto não confirma uma vantagem estatística.`)

  return {
    regime,
    bias,
    rsi: momentum,
    emaFast: fast,
    emaSlow: slow,
    movement,
    volatility,
    confluence,
    reasons,
    strategies: [
      { name: 'Tendência EMA 9/21', reading: trend === 'AGUARDAR' ? 'Sem direção definida' : trend, aligned: trend !== 'AGUARDAR' && trend === bias },
      { name: 'Momentum RSI 14', reading: momentumBias === 'AGUARDAR' ? 'Neutro / extremo' : momentumBias, aligned: momentumBias !== 'AGUARDAR' && momentumBias === bias },
      { name: 'Inclinação dos últimos 15 ticks', reading: slopeBias === 'AGUARDAR' ? 'Sem variação' : slopeBias, aligned: slopeBias !== 'AGUARDAR' && slopeBias === bias },
    ],
  }
}

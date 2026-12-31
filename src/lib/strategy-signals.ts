import type { Tick } from './deriv'
import { lastDigit } from './use-market'
import { getTotalConfluenceSignal } from '../routes/confluencia-total'
import { getDigitPatternSignal } from '../routes/padrao-digitos'
import { getTechnicalProSignal } from '../routes/analise-tecnica-pro'
import { getOriginalStrategyVote } from '../routes/estrategia-original'
import { getTransitionParityVote } from '../routes/transicao-par-impar'

export type RobotStrategyId =
  | 'hybrid-ai'
  | 'original'
  | 'technical-pro'
  | 'transition-parity'
  | 'total-confluence'
  | 'digit-pattern'

export type RobotSignal = {
  contract: 'DIGITEVEN' | 'DIGITODD' | null
  strategy: RobotStrategyId
  reason: string
  confidence: number
}

const contractFor = (side: string | null | undefined) =>
  side === 'PAR' ? 'DIGITEVEN' : side === 'ÍMPAR' ? 'DIGITODD' : null

/**
 * Pure strategy adapter: reads market history and returns a contract signal.
 * It never opens a WebSocket, requests a proposal, or buys a contract.
 */
export function getRobotStrategySignal(
  strategy: RobotStrategyId,
  ticks: Tick[],
): RobotSignal {
  const history = ticks.slice().sort((a, b) => a.epoch - b.epoch)
  const digits = history.map(lastDigit)
  const latest = history.at(-1)
  const noSignal = (reason: string): RobotSignal => ({
    contract: null,
    strategy,
    reason,
    confidence: 0,
  })

  if (strategy === 'hybrid-ai') {
    // Mirror the IA panel: retain the latest tick in each 20-second round,
    // then use the majority of the latest 20 rounds (no future data).
    const rounds = new Map<number, Tick>()
    for (const tick of history) rounds.set(Math.floor(tick.epoch / 20) * 20, tick)
    const observed = [...rounds.values()].sort((a, b) => a.epoch - b.epoch).slice(-20)
    if (!observed.length) return noSignal('Aguardando amostras da IA.')
    const even = observed.filter(tick => lastDigit(tick) % 2 === 0).length
    if (even * 2 === observed.length) return noSignal('IA sem maioria Par/Ímpar.')
    const side = even * 2 > observed.length ? 'DIGITEVEN' : 'DIGITODD'
    return {
      contract: side,
      strategy,
      reason: `Maioria da janela IA: ${Math.max(even, observed.length - even)}/${observed.length} rodadas.`,
      confidence: Math.max(even, observed.length - even) / observed.length * 100,
    }
  }
  if (!latest || digits.length < 4) return noSignal('Aguardando histórico suficiente.')

  if (strategy === 'technical-pro') {
    const signal = getTechnicalProSignal(digits)
    return signal.state === 'LIBERADO' && signal.side
      ? { contract: contractFor(signal.side), strategy, reason: signal.reason, confidence: signal.confidence }
      : noSignal(signal.reason || 'Análise PRO sem sinal liberado.')
  }

  if (strategy === 'transition-parity') {
    const vote = getTransitionParityVote(digits)
    return vote.side
      ? { contract: contractFor(vote.side), strategy, reason: `Transição do dígito ${vote.digit}; ${vote.samples} amostras.`, confidence: vote.strength }
      : noSignal('Transição Par/Ímpar sem amostras ou força suficientes.')
  }

  if (strategy === 'total-confluence') {
    const nextSlot = Math.floor(latest.epoch / 20) * 20 + 20
    const signal = getTotalConfluenceSignal(history, nextSlot)
    return signal.ativo && signal.lado
      ? { contract: contractFor(signal.lado), strategy, reason: `Confluência total ${signal.concordancia}.`, confidence: signal.confianca }
      : noSignal(signal.estado)
  }

  if (strategy === 'digit-pattern') {
    const samples = history.map(tick => ({ epoch: tick.epoch, digit: lastDigit(tick) }))
    const signal = getDigitPatternSignal(samples, {
      size: 3,
      mode: 'both',
      minutes: 30,
      barrier: 'auto',
      minSamples: 8,
      confidence: 60,
      gale: 2,
      track: 'parity',
      guard: true,
      alert: 3,
      block: 5,
      auto: true,
      pull: false,
      hours: 6,
    }, 'A')
    return signal.state === 'SINAL' && signal.kind === 'PAR/ÍMPAR'
      ? { contract: contractFor(signal.side), strategy, reason: signal.reason, confidence: signal.confidence }
      : noSignal(signal.reason || 'Padrão de Dígitos sem sinal de paridade.')
  }

  const samples = history.map(tick => ({ epoch: tick.epoch, digit: lastDigit(tick) }))
  const result = getOriginalStrategyVote(samples, [], latest.epoch + 1)
  return result.ativo && result.lado
    ? { contract: contractFor(result.lado), strategy, reason: result.estado, confidence: result.confianca }
    : noSignal('Estratégia Original sem sinal confirmado.')
}

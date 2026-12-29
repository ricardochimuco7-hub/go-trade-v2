import { isParityRunChange } from './parity-strategy.ts'
import { getConfluenceTradeSignal, hasFreshConfluenceConfirmation, type ConfluenceAnalysis, type ConfluenceMode } from './confluence-strategy.ts'
import { DEFAULT_STRATEGIES, getStrategySignals, readStrategies, type ConfluenceRecoveryModes, type ParityStrategy, type RecoveryMode } from './strategy-config.ts'
import { recordStrategyCycleResult } from './strategy-cycle-performance.ts'
import { canProposeNextTrade, nextMartingaleStep } from './trading-guards.ts'
import { shouldWatchConfirmedBuy, stopDisposition } from './trading-lifecycle.ts'
import { recordTradeHistory } from './trade-history.ts'
import { getAiEpochForEntry, readLastConsumedAiEpoch, saveLastConsumedAiEpoch, selectFreshAiContract, type AiSignal } from './ai-execution.ts'
import { analyzeParityConfluence, passesParityConfluence, readParityConfluenceSettings } from './parity-confluence.ts'

import {
  SYMBOL,
  DerivHttpError,
  getTradingUrl,
  readMessage,
  send,
  type Account,
  type ContractType,
  type DerivMessage,
} from './deriv.ts'

// Legacy persisted values remain accepted while the UI exposes the two current models.
export type Settings = {
  initial: number
  multiplier: number
  maxSteps: number
  maxStake: number
  maxLosses: number
  target: number
  limit: number
  type: ContractType | 'AUTO'
  strategies?: ParityStrategy[]
  recoveryMode?: RecoveryMode | 'confirmed' | 'automatic'
  confluenceRecoveryModes?: ConfluenceRecoveryModes
}

export type Trade = {
  id: number
  time: number
  type: ContractType
  stake: number
  profit: number
  strategyId?: string
  step: number,
}

export type TradingState = {
  connection: 'connecting' | 'ready' | 'retrying' | 'unavailable'
  mode: 'idle' | 'running' | 'stopping' | 'review'
  balance: number
  stake: number | null
  step: number
  lossStreak: number
  profit: number
  trades: Trade[]
  error: string
  notice: string
}

type Order =
  | { kind: 'proposal' | 'buy'; req: number; type: ContractType; strategyId?: string; aiEpoch?: number }
  | { kind: 'contract'; req: number; id: number; price: number; type: ContractType; strategyId?: string }

const NETWORK_STOP =
  'A conexão caiu. O bot foi pausado e precisa ser iniciado novamente.'
const BUY_UNKNOWN =
  'A compra não foi confirmada. Confira suas operações na Deriv antes de iniciar outra sessão.'
const BALANCE_ERROR = 'A Deriv não conseguiu atualizar o saldo da conta.'

export function currencyDecimals(currency: string) {
  if (Intl.supportedValuesOf('currency').includes(currency)) {
    return (
      new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    )
  }
  return 8
}

function amount(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim()))
    return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function rejection(code: string) {
  if (['InsufficientBalance', 'InsufficientFunds'].includes(code))
    return 'Saldo insuficiente para a stake atual.'
  if (
    [
      'InvalidAmount',
      'StakeLimit',
      'ContractCreationFailure',
      'InputValidationFailed',
    ].includes(code)
  )
    return 'A Deriv recusou os parâmetros do contrato. Confira a stake e os limites da conta.'
  if (
    [
      'MarketIsClosed',
      'MarketIsSuspended',
      'PriceMoved',
      'InvalidToken',
    ].includes(code)
  )
    return 'A cotação ficou indisponível. Confira o mercado antes de reiniciar.'
  return 'A Deriv recusou a operação. Confira a conta e os parâmetros do bot.'
}

export class TradingSession {
  private state: TradingState
  private readonly scale: number
  private readonly abort = new AbortController()
  private socket?: WebSocket
  private retry?: ReturnType<typeof setTimeout>
  private timeout?: ReturnType<typeof setTimeout>
  private heartbeat?: ReturnType<typeof setInterval>
  private recovery?: ReturnType<typeof setTimeout>
  private attempts = 0
  private sequence = 0
  private balanceRequest = 0
  private order?: Order
  private settings?: Settings
  private prices: number[] = []
  private pipSize: number | null = null
  private lastParity: 'even' | 'odd' | null = null
  private parityStreak = 0
  private pendingParitySignals: { strategyId: string; type: ContractType }[] = []
  private parityConfluenceEnabled = false
  private confluenceSignal: { type: ContractType; barrier?: number; epoch: number } | null = null
  private lastConfluenceEpoch = 0
  private activeStrategies: ParityStrategy[] = []
  private activeStrategyId?: string
  private cycleStrategyId?: string
  private cycleId?: string
  private cycleNumber = 0
  private cycleLosses = 0
  private cycleProfit = 0
  private sequenceInitialized = false
  private activeType?: ContractType
  private manualType?: ContractType
  private manualSessionActive = false
  private aiMode = false
  private aiSignal: AiSignal = null
  private lastAiEpoch = 0
  private stopRequested = false
  private readonly account: Account
  private readonly token: string
  private readonly update: (state: TradingState) => void
  private readonly symbol: string

  constructor(
    account: Account,
    token: string,
    update: (state: TradingState) => void,
    symbol: string = SYMBOL,
  ) {
    this.account = account
    this.token = token
    this.update = update
    this.symbol = symbol
    this.lastAiEpoch = readLastConsumedAiEpoch(symbol)
    this.scale = 10 ** currencyDecimals(account.currency)
    this.state = {
      connection: 'connecting',
      mode: 'idle',
      balance: account.balance,
      stake: null,
      step: 1,
      lossStreak: 0,
      profit: 0,
      trades: [],
      error: '',
      notice: '',
    }
    this.update(this.state)
    void this.connect()
  }

  start(settings: Settings) {
    if (
      this.state.mode !== 'idle' ||
      this.state.connection !== 'ready' ||
      this.socket?.readyState !== WebSocket.OPEN
    )
      return
    this.aiMode = false
    this.cycleStrategyId = undefined
    this.cycleId = undefined
    this.cycleLosses = 0
    this.cycleProfit = 0
    const selectedStrategies = (settings.strategies ?? readStrategies()).filter((strategy) => strategy.enabled)
    if (!selectedStrategies.some((strategy) => strategy.kind !== 'confluence' && strategy.id !== 'confluence-2h-8h')) {
      this.set({ error: 'Ative pelo menos uma estratégia de sequência PAR/ÍMPAR. A confluência funciona como filtro adicional.', notice: '' })
      return
    }
    if (!this.hasValidRiskSettings(settings)) {
      this.set({ error: 'Confira a stake inicial, stake máxima, multiplicador, níveis, limite de perdas, take profit e stop loss antes de iniciar.', notice: '' })
      return
    }
    this.settings = settings
    this.activeStrategies = selectedStrategies
    this.parityConfluenceEnabled = readParityConfluenceSettings().enabled
    this.resetParitySequence()
    this.manualSessionActive = false
    this.stopRequested = false
    this.set({
      mode: 'running',
      stake: settings.initial,
      step: 1,
      lossStreak: 0,
      profit: 0,
      trades: [],
      error: '',
      notice: '',
    })
    this.propose()
  }

  startManual(settings: Settings, type: 'DIGITEVEN' | 'DIGITODD') {
    if (
      this.state.mode !== 'idle' ||
      this.state.connection !== 'ready' ||
      this.socket?.readyState !== WebSocket.OPEN
    )
      return
    if (!this.hasValidRiskSettings(settings)) {
      this.set({ error: 'Confira os parâmetros de risco antes de iniciar a entrada manual.', notice: '' })
      return
    }
    this.aiMode = false
    this.settings = settings
    this.activeStrategies = []
    this.activeStrategyId = undefined
    this.manualType = type
    this.stopRequested = false
    const firstManualEntry = !this.manualSessionActive
    this.manualSessionActive = true
    this.set({
      mode: 'running',
      stake: settings.initial,
      step: 1,
      ...(firstManualEntry ? { lossStreak: 0, profit: 0, trades: [] } : {}),
      error: '',
      notice: `Entrada manual de ${type === 'DIGITEVEN' ? 'PAR' : 'ÍMPAR'} preparada.`,
    })
    this.propose()
  }

  startAI(settings: Settings) {
    if (
      this.state.mode !== 'idle' ||
      this.state.connection !== 'ready' ||
      this.socket?.readyState !== WebSocket.OPEN
    ) return
    if (
      this.account.currency !== 'USD' ||
      !this.hasValidRiskSettings(settings) ||
      settings.initial !== 0.35 || settings.multiplier !== 2.2 ||
      settings.maxSteps !== 2 || settings.maxStake !== 1.69 || settings.maxLosses !== 3 ||
      (settings.type !== 'DIGITEVEN' && settings.type !== 'DIGITODD')
    ) {
      this.set({ error: 'A IA exige conta USD, contrato PAR/ÍMPAR e exatamente três operações: 0,35 / 0,77 / 1,69 USD.', notice: '' })
      return
    }
    this.settings = settings
    // IA Híbrida uses the same four sequence triggers as Robô Camila,
    // but owns its independent session and requires confluence validation.
    this.activeStrategies = DEFAULT_STRATEGIES.map((strategy) => ({ ...strategy, enabled: true }))
    this.activeStrategyId = undefined
    this.manualType = undefined
    this.manualSessionActive = false
    this.aiMode = true
    this.parityConfluenceEnabled = readParityConfluenceSettings().enabled
    this.resetParitySequence()
    // Keep the last consumed epoch across restarts; on the first run the
    // current validated signal can be used immediately after authorization.
    this.stopRequested = false
    this.set({
      mode: 'running',
      stake: settings.initial,
      step: 1,
      lossStreak: 0,
      profit: 0,
      trades: [],
      error: '',
      notice: 'Execução IA autorizada. A aguardar uma nova cotação e um sinal confirmado.',
    })
    this.propose()
  }

  updateConfluenceSignal(analysis: ConfluenceAnalysis, mode: ConfluenceMode, minimumStrength: 4 | 5 | 6 = 4) {
    // Confluence is an optional additional filter, applied only when selected.
    this.confluenceSignal = getConfluenceTradeSignal(analysis, mode, minimumStrength)
    if (this.state.mode === 'running' && !this.order) this.propose()
  }

  updateAiSignal(signal: AiSignal) {
    if (signal && (signal.symbol !== this.symbol || !Number.isFinite(signal.epoch) || signal.epoch <= 0 || (signal.type !== 'DIGITEVEN' && signal.type !== 'DIGITODD'))) return
    this.aiSignal = signal
    if (this.aiMode && this.state.mode === 'running' && !this.order) this.propose()
  }

  stop() {
    if (this.state.mode !== 'running') return
    this.stopRequested = true
    if (stopDisposition(this.order?.kind) === 'stop-now') {
      this.discardStrategyCycle()
      this.finish({ notice: 'Bot parado manualmente.' })
      return
    }
    this.set({
      mode: 'stopping',
      notice: 'Aguardando o encerramento do contrato atual.',
    })
  }

  acknowledgeReview() {
    if (this.state.mode === 'review')
      this.finish({ error: '', notice: 'Revisão da operação confirmada.' })
  }

  dispose() {
    this.abort.abort()
    clearTimeout(this.retry)
    clearTimeout(this.timeout)
    clearTimeout(this.recovery)
    clearInterval(this.heartbeat)
    this.socket?.close()
  }

  private getRecoveryMode(): RecoveryMode {
    const oldEnabled = this.activeStrategies.some((item) => item.kind === 'confluence' || item.id === 'confluence-2h-8h')
    const ticksEnabled = this.parityConfluenceEnabled
    if (oldEnabled || ticksEnabled) {
      const modes = this.settings?.confluenceRecoveryModes
      const activeModes = [oldEnabled ? modes?.legacy : undefined, ticksEnabled ? modes?.ticks : undefined].filter(Boolean)
      // When both filters are active, the safer normal model wins if either requires confirmation.
      return activeModes.includes('normal') ? 'normal' : 'recovery'
    }
    return this.settings?.recoveryMode === 'normal' || this.settings?.recoveryMode === 'confirmed' ? 'normal' : 'recovery'
  }

  private set(next: Partial<TradingState>) {
    this.state = { ...this.state, ...next }
    this.update(this.state)
  }

  private finish(next: Partial<TradingState>) {
    clearTimeout(this.timeout)
    clearTimeout(this.recovery)
    this.recovery = undefined
    this.order = undefined
    this.settings = undefined
    this.stopRequested = false
    this.activeType = undefined
    this.activeStrategyId = undefined
    this.activeStrategies = []
    this.cycleStrategyId = undefined
    this.cycleId = undefined
    this.cycleLosses = 0
    this.cycleProfit = 0
    this.manualType = undefined
    this.aiMode = false
    this.set({ mode: 'idle', ...next })
  }

  private completeStrategyCycle() {
    if (this.cycleStrategyId && this.cycleId) {
      recordStrategyCycleResult(this.account.account_type, this.cycleStrategyId, this.cycleId, this.cycleProfit)
    }
    this.discardStrategyCycle()
  }

  private discardStrategyCycle() {
    this.cycleStrategyId = undefined
    this.cycleId = undefined
    this.cycleLosses = 0
    this.cycleProfit = 0
  }

  private review(error: string) {
    this.finish({ mode: 'review', notice: '', error })
  }

  private round(value: number) {
    const units = Math.round((Math.abs(value) + Number.EPSILON) * this.scale)
    return (Math.sign(value) * units) / this.scale
  }

  private hasValidRiskSettings(settings: Settings) {
    const money = (value: number) => {
      const units = Math.round(value * this.scale)
      return Number.isFinite(value) && value > 0 && Number.isSafeInteger(units) && units / this.scale === value
    }
    return money(settings.initial) &&
      money(settings.maxStake) &&
      settings.maxStake >= settings.initial &&
      Number.isFinite(settings.multiplier) && settings.multiplier >= 1 && settings.multiplier <= 10 &&
      Number.isInteger(settings.maxSteps) && settings.maxSteps >= 1 && settings.maxSteps <= 2 &&
      Number.isInteger(settings.maxLosses) && settings.maxLosses >= 1 && settings.maxLosses <= 100 &&
      money(settings.target) &&
      money(settings.limit)
  }

  private async connect() {
    try {
      const url = await getTradingUrl(
        this.account,
        this.token,
        this.abort.signal,
      )
      if (this.abort.signal.aborted) return
      const socket = new WebSocket(url)
      this.socket = socket
      let lastMessage = Date.now()
      const handshake = setTimeout(() => socket.close(), 12_000)

      socket.onopen = () => {
        clearTimeout(handshake)
        if (this.abort.signal.aborted) return
        lastMessage = Date.now()
        this.attempts = 0
        this.set({ connection: 'ready' })
        this.balanceRequest = ++this.sequence
        send(socket, { balance: 1, subscribe: 1, req_id: this.balanceRequest })
        send(socket, {
          ticks_history: this.symbol,
          count: 1000,
          end: 'latest',
          style: 'ticks',
          subscribe: 1,
        })
        if (this.order?.kind === 'contract') {
          // Keep the original recovery deadline across reconnects. Clearing it
          // on every successful handshake could leave STOP waiting forever.
          this.watch(this.order.id, this.order.price, this.order.type, this.order.strategyId)
        }
        this.heartbeat = setInterval(() => {
          if (Date.now() - lastMessage > 40_000) socket.close()
          else if (socket.readyState === WebSocket.OPEN)
            send(socket, { ping: 1 })
        }, 18_000)
      }
      socket.onmessage = ({ data }) => {
        if (this.abort.signal.aborted) return
        lastMessage = Date.now()
        const message = readMessage(data)
        if (message) this.receive(message)
      }
      socket.onerror = () => socket.close()
      socket.onclose = () => {
        clearTimeout(handshake)
        clearInterval(this.heartbeat)
        clearTimeout(this.timeout)
        if (this.abort.signal.aborted) return
        this.set({ connection: 'retrying' })
        if (this.order?.kind === 'buy') this.review(BUY_UNKNOWN)
        else if (this.order?.kind === 'contract') {
          const contractId = this.order.id
          this.recovery ??= setTimeout(() => {
            this.review(
              `A Deriv não confirmou o resultado. Confira o contrato ${contractId} antes de iniciar outra sessão.`,
            )
            this.socket?.close()
          }, 60_000)
          this.set({
            mode: this.stopRequested ? 'stopping' : this.state.mode,
            notice: this.stopRequested
              ? 'Conexão interrompida. A reconectar para concluir o contrato e parar o robô.'
              : 'Conexão interrompida. A reconectar para acompanhar o contrato; o robô continuará depois da confirmação.',
          })
        } else {
          // A proposal is not a purchased contract and can safely be requested again.
          // Discard its request and wait for fresh market history after reconnecting.
          if (this.order?.kind === 'proposal') this.order = undefined
          if (this.state.mode === 'running') {
            this.sequenceInitialized = false
            this.pendingParitySignals = []
            this.set({
              notice: 'Conexão interrompida. A reconectar; novas entradas ficam suspensas até recuperar os dados do mercado.',
            })
          }
        }
        this.reconnect()
      }
    } catch (error) {
      if (this.abort.signal.aborted) return
      if (
        error instanceof DerivHttpError &&
        [401, 403, 404, 422].includes(error.status)
      ) {
        const message = error.message
        this.set({ connection: 'unavailable' })
        if (this.order?.kind === 'contract') {
          this.review(
            `${message} Confira o contrato ${this.order.id} na Deriv.`,
          )
        } else this.set({ error: message })
        return
      }
      this.set({ connection: 'retrying' })
      this.reconnect()
    }
  }

  private reconnect() {
    this.retry = setTimeout(
      () => void this.connect(),
      Math.min(20_000, 1000 * 2 ** this.attempts++),
    )
  }

  private propose() {
    if (
      !canProposeNextTrade(
        this.state,
        this.stopRequested,
        Boolean(this.order),
        Boolean(this.settings),
      )
    )
      return
    const aiSelection = this.aiMode
      ? selectFreshAiContract(this.aiSignal, this.lastAiEpoch)
      : null
    const recovering = !this.manualType && this.getRecoveryMode() !== 'normal' && this.state.step > 1 &&
      (this.activeType === 'DIGITEVEN' || this.activeType === 'DIGITODD')
    const aiStrategySelection = this.aiMode && !recovering && aiSelection &&
      this.pendingParitySignals[0]?.type === aiSelection.type
      ? this.selectSignal()
      : null
    const selected: { type: ContractType; strategyId?: string; barrier?: number } | null = this.manualType
      ? { type: this.manualType }
      : this.aiMode
        ? recovering ? { type: this.activeType! } : aiStrategySelection
        : recovering
          ? { type: this.activeType!, strategyId: this.activeStrategyId }
          : this.selectSignal()
    if (!selected) {
      const thresholds = this.activeStrategies
        .filter((strategy) => strategy.kind !== 'confluence' && strategy.id !== 'confluence-2h-8h')
        .map((strategy) => strategy.sequenceLength)
      const nextThreshold = thresholds.filter((length) => length > this.parityStreak).sort((a, b) => a - b)[0]
      const parityLabel = this.lastParity === 'even' ? 'PAR' : this.lastParity === 'odd' ? 'ÍMPAR' : 'ainda não identificada'
      const sequenceNotice = !this.sequenceInitialized || this.pipSize === null
        ? 'A aguardar a primeira cotação válida do mercado para identificar o último dígito.'
        : nextThreshold
          ? `A aguardar sinal: ${parityLabel} ${this.parityStreak}/${nextThreshold} ticks consecutivos.`
          : `Sequência atual: ${parityLabel}, ${this.parityStreak} tick(s). A aguardar uma nova sequência válida.`
      this.set({
        notice: this.aiMode
          ? 'IA a observar o mercado. Aguarda uma nova projeção validada com score mínimo de 65; nenhuma ordem foi enviada.'
          : this.activeStrategies.some((strategy) => strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h')
            ? `${sequenceNotice} A confluência também precisa de atingir a força mínima selecionada.`
            : sequenceNotice,
      })
      return
    }
    if (!this.manualType && !this.aiMode && selected.type !== 'DIGITEVEN' && selected.type !== 'DIGITODD') {
      this.finish({ error: 'O robô Par/Ímpar bloqueou um contrato incompatível. Nenhuma ordem foi enviada.', notice: '' })
      return
    }
    this.activeType = selected.type
    this.activeStrategyId = selected.strategyId
    if (!this.manualType && !this.aiMode && selected.strategyId && !this.cycleStrategyId) {
      this.cycleStrategyId = selected.strategyId
      this.cycleId = `${this.account.account_type}:${this.symbol}:${Date.now()}:${++this.cycleNumber}`
      this.cycleLosses = 0
      this.cycleProfit = 0
    }
    const req = ++this.sequence
    const aiEpoch = this.aiMode ? getAiEpochForEntry(aiSelection, recovering) : undefined
    this.order = {
      kind: 'proposal', req, type: selected.type, strategyId: selected.strategyId,
      ...(aiEpoch !== undefined ? { aiEpoch } : {}),
    }
    this.set({ notice: `Sinal confirmado: ${this.contractLabel(selected.type)}. A solicitar proposta.` })
    this.request(req, {
      proposal: 1,
      amount: this.state.stake,
      basis: 'stake',
      contract_type: selected.type,
      currency: this.account.currency,
      duration: 1,
      duration_unit: 't',
      underlying_symbol: this.symbol,
      ...(selected.barrier !== undefined ? { barrier: String(selected.barrier) } : {}),
    })
  }

  private contractLabel(type: ContractType) {
    return ({ CALL: 'CALL', PUT: 'PUT', DIGITEVEN: 'PAR', DIGITODD: 'ÍMPAR', DIGITMATCH: 'MATCHES', DIGITDIFF: 'DIFFERS' })[type]
  }

  private digitParity(quote: number): 'even' | 'odd' | null {
    if (this.pipSize === null || this.pipSize < 0 || this.pipSize > 8) return null
    const scaled = Math.round(Math.abs(quote) * 10 ** this.pipSize)
    if (!Number.isSafeInteger(scaled)) return null
    return scaled % 10 % 2 === 0 ? 'even' : 'odd'
  }

  private observeParity(quote: number) {
    const parity = this.digitParity(quote)
    if (!parity) return
    // Signals are tick-scoped: ticks arriving while an order is active are discarded.
    this.pendingParitySignals = []
    if (parity === this.lastParity) this.parityStreak += 1
    else {
      if (isParityRunChange(this.lastParity, parity)) this.pendingParitySignals = []
      this.lastParity = parity
      this.parityStreak = 1
    }
    if (this.order) return
    this.pendingParitySignals = getStrategySignals(parity, this.parityStreak, this.activeStrategies)
  }

  private resetParityAfterLossLimit() {
    const latestQuote = this.prices.at(-1)
    const parity = latestQuote === undefined ? null : this.digitParity(latestQuote)
    this.lastParity = parity
    this.parityStreak = parity ? 1 : 0
    this.pendingParitySignals = []
    this.sequenceInitialized = this.pipSize !== null
    // Require a new confluence analysis; never reuse the signal that preceded
    // the completed recovery cycle.
    this.lastConfluenceEpoch = Math.max(this.lastConfluenceEpoch, this.confluenceSignal?.epoch ?? 0)
  }

  private resetParityAfterConfirmedLoss() {
    // In normal mode, each Gale must be authorized by a fresh sequence and
    // a newer confluence confirmation. Discard signals queued during the
    // previous contract so a stale trigger cannot start the next Gale.
    const latestQuote = this.prices.at(-1)
    const parity = latestQuote === undefined ? null : this.digitParity(latestQuote)
    this.lastParity = parity
    this.parityStreak = parity ? 1 : 0
    this.pendingParitySignals = []
    this.sequenceInitialized = this.pipSize !== null
    this.lastConfluenceEpoch = Math.max(this.lastConfluenceEpoch, this.confluenceSignal?.epoch ?? 0)
  }

  private resetParitySequence() {
    this.lastParity = null
    this.parityStreak = 0
    this.pendingParitySignals = []
    this.sequenceInitialized = this.pipSize !== null
    if (!this.sequenceInitialized) return
    const maxSequence = Math.max(2, ...this.activeStrategies.map((strategy) => strategy.sequenceLength))
    for (const quote of this.prices.slice(-maxSequence + 1)) this.observeParity(quote)
  }

  private selectSignal(): { strategyId: string; type: ContractType } | null {
    const candidate = this.pendingParitySignals[0]
    if (!candidate) return null
    const strategy = this.activeStrategies.find((item) => item.id === candidate.strategyId)
    const sequenceLength = strategy?.sequenceLength ?? this.parityStreak
    const oldConfluenceEnabled = this.activeStrategies.some((item) => item.kind === 'confluence' || item.id === 'confluence-2h-8h')
    if (oldConfluenceEnabled && (!hasFreshConfluenceConfirmation(this.confluenceSignal, this.lastConfluenceEpoch) || (this.aiMode && this.confluenceSignal?.type !== candidate.type))) {
      this.pendingParitySignals = []
      return null
    }
    if (this.parityConfluenceEnabled) {
      if (this.pipSize === null) {
        this.pendingParitySignals = []
        return null
      }
      // Confluence is a market-quality filter, not a direction selector.
      // Accept a strong parity structure on either side, then let the active
      // 3/4-tick sequence choose the actual contract direction.
      const evenAnalysis = analyzeParityConfluence(this.prices, this.pipSize, 'DIGITEVEN')
      const oddAnalysis = analyzeParityConfluence(this.prices, this.pipSize, 'DIGITODD')
      const hasStrongConfluence = passesParityConfluence(evenAnalysis, sequenceLength) ||
        passesParityConfluence(oddAnalysis, sequenceLength)
      if (!hasStrongConfluence) {
        this.pendingParitySignals = []
        return null
      }
    }
    if (oldConfluenceEnabled && this.confluenceSignal) this.lastConfluenceEpoch = this.confluenceSignal.epoch
    // One accepted sequence produces one order, even when multiple rules match.
    this.pendingParitySignals = []
    return candidate
  }

  private watch(id: number, price: number, type: ContractType = this.activeType ?? 'CALL', strategyId = this.activeStrategyId) {
    const req = ++this.sequence
    this.order = { kind: 'contract', id, req, price, type, strategyId }
    // Digit contracts normally settle on the next tick. Keep a finite watchdog
    // even though this is a subscription: if Deriv stops sending contract
    // updates while the socket stays open, force a reconnect so STOP cannot
    // remain stuck forever without rechecking the live contract.
    this.request(req, {
      proposal_open_contract: 1,
      contract_id: id,
      subscribe: 1,
    }, 25_000)
  }

  private request(req: number, message: Record<string, unknown>, timeoutMs = 20_000) {
    clearTimeout(this.timeout)
    this.timeout = undefined
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      if (this.order?.kind !== 'contract') this.finish({ notice: NETWORK_STOP })
      return
    }
    send(socket, { ...message, req_id: req })
    // A contract subscription is a stream, not a one-shot response. Do not
    // close a healthy socket just because the contract has not settled yet.
    if (timeoutMs > 0) this.timeout = setTimeout(() => socket.close(), timeoutMs)
  }

  private receive(message: DerivMessage) {
    if (Number.isInteger(message.pip_size) && message.pip_size! >= 0 && message.pip_size! <= 8) {
      this.pipSize = message.pip_size!
    }
    if (message.history?.prices?.length) {
      this.prices = message.history.prices.map(Number).filter(Number.isFinite).slice(-1000)
      if (!this.sequenceInitialized && this.pipSize !== null) this.resetParitySequence()
      if (this.state.mode === 'running' && !this.order) this.propose()
    }
    if (message.tick && Number.isFinite(message.tick.quote)) {
      const quote = Number(message.tick.quote)
      if (Number.isInteger(message.tick.pip_size) && message.tick.pip_size >= 0 && message.tick.pip_size <= 8) {
        this.pipSize = message.tick.pip_size
      }
      if (!this.sequenceInitialized && this.pipSize !== null) this.resetParitySequence()
      this.prices = [...this.prices, quote].slice(-1000)
      this.observeParity(quote)
      if (this.state.mode === 'running' && !this.order) this.propose()
    }
    const balance = amount(
      message.balance?.balance ?? message.buy?.balance_after,
    )
    if (balance !== null) {
      this.set({
        balance,
        error: this.state.error === BALANCE_ERROR ? '' : this.state.error,
      })
    }
    if (message.error && message.req_id === this.balanceRequest) {
      if (!this.state.error) this.set({ error: BALANCE_ERROR })
    }

    const order = this.order
    if (!order) return
    if (message.error && message.req_id === order.req) {
      if (order.kind === 'contract') {
        this.review(
          `A Deriv não informou o resultado. Confira o contrato ${order.id} antes de iniciar outra sessão.`,
        )
      } else if (
        order.kind === 'buy' &&
        [
          'InternalServerError',
          'UnknownError',
          'ServiceUnavailable',
          'Timeout',
        ].includes(message.error.code)
      ) {
        this.review(BUY_UNKNOWN)
      } else this.finish({ error: rejection(message.error.code), notice: '' })
      return
    }

    if (
      order.kind === 'proposal' &&
      message.req_id === order.req &&
      message.proposal?.id &&
      this.state.mode === 'running'
    ) {
      const req = ++this.sequence
      this.order = { kind: 'buy', req, type: order.type, strategyId: order.strategyId, aiEpoch: order.aiEpoch }
      this.request(req, { buy: message.proposal.id, price: this.state.stake })
    } else if (
      order.kind === 'buy' &&
      message.req_id === order.req &&
      shouldWatchConfirmedBuy(this.state.mode) &&
      message.buy?.contract_id
    ) {
      if (this.aiMode && order.aiEpoch && order.aiEpoch > this.lastAiEpoch) {
        this.lastAiEpoch = order.aiEpoch
        saveLastConsumedAiEpoch(this.symbol, this.lastAiEpoch)
      }
      this.watch(
        message.buy.contract_id,
        amount(message.buy.buy_price) ?? this.state.stake!,
        order.type,
        order.strategyId,
      )
    } else if (
      order.kind === 'contract' &&
      message.proposal_open_contract?.contract_id === order.id
    ) {
      clearTimeout(this.recovery)
      this.recovery = undefined
      if (!message.proposal_open_contract.is_sold) return
      if (
        message.subscription?.id &&
        this.socket?.readyState === WebSocket.OPEN
      ) {
        send(this.socket, { forget: message.subscription.id })
      }
      const profit = amount(message.proposal_open_contract.profit)
      if (profit === null)
        this.review(
          `A Deriv não informou o lucro ou prejuízo do contrato ${order.id}. Confira o resultado na plataforma.`,
        )
      else
        this.settle(
          order.id,
          order.price,
          order.type,
          profit,
          message.proposal_open_contract.sell_time,
          order.strategyId,
        )
    }
  }

  private settle(id: number, price: number, type: ContractType, result: number, sellTime?: number, strategyId?: string) {
    const settings = this.settings
    if (!settings || this.state.stake === null) return
    this.order = undefined
    clearTimeout(this.timeout)
    const profit = this.round(this.state.profit + result)
    const trades = [
      {
        id,
        time: sellTime ? sellTime * 1000 : Date.now(),
        type,
        stake: price,
        profit: result,
        step: this.state.step,
        ...(strategyId ? { strategyId } : {}),
      },
      ...this.state.trades,
    ]
    recordTradeHistory({
      id,
      time: sellTime ? sellTime * 1000 : Date.now(),
      type,
      stake: price,
      profit: result,
      mode: this.aiMode ? 'ai' : this.manualType ? 'manual' : 'robot',
      accountType: this.account.account_type,
      currency: this.account.currency,
      symbol: this.symbol,
      ...(strategyId ? { strategyId } : {}),
    })
    const lossStreak = result < 0 ? this.state.lossStreak + 1 : 0
    if (this.cycleStrategyId) {
      this.cycleProfit = this.round(this.cycleProfit + result)
      if (result < 0) this.cycleLosses += 1
    }
    // Martingale advances only after a loss. A win or the final configured
    // loss resets the next entry to the operator's initial stake.
    const nextStep = nextMartingaleStep(this.state.step, settings.maxSteps, result)
    // The same configured three-loss recovery limit applies to both confluence
    // filters and IA: reset to the initial stake, never pause for this reason.
    const recoveryCycleLimitReached = result < 0 && lossStreak >= settings.maxLosses
    const confluenceEnabled = this.activeStrategies.some((strategy) => strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h') || this.parityConfluenceEnabled
    const step = recoveryCycleLimitReached ? 1 : nextStep
    const stake = this.round(settings.initial * Math.pow(settings.multiplier, step - 1))
    const confirmationMode = this.getRecoveryMode() === 'normal'
    const sequenceFinished = result >= 0 || step === 1 ||
      (confirmationMode && result < 0) || recoveryCycleLimitReached
    // Confirmation mode refreshes after every loss. Automatic mode refreshes
    // only after Gale 2 is lost and the cycle returns to the initial stake.
    if (result < 0 && (confirmationMode || step === 1)) {
      this.resetParityAfterConfirmedLoss()
    }
    const cycleFinished = sequenceFinished || this.stopRequested || this.state.mode === 'stopping' ||
      (!this.aiMode && !confluenceEnabled && result < 0 && lossStreak >= settings.maxLosses) ||
      profit >= settings.target || profit <= -settings.limit ||
      !Number.isSafeInteger(Math.round(stake * this.scale)) || stake > settings.maxStake || stake > this.state.balance
    if (cycleFinished && this.cycleStrategyId) this.completeStrategyCycle()
    if (sequenceFinished) {
      // Do not discard a later threshold (for example, the 4th tick) that
      // arrived while this contract/recovery cycle was active. A parity-run
      // change invalidates it in observeParity(); otherwise it remains valid.
      this.activeType = undefined
      this.activeStrategyId = undefined
    }
    this.set({
      profit,
      trades,
      stake,
      step,
      lossStreak: recoveryCycleLimitReached ? 0 : lossStreak,
    })

    if (this.stopRequested) {
      this.finish({ notice: 'Bot parado após o encerramento do contrato.' })
      return
    }

    if (this.manualType) {
      if (profit >= settings.target)
        this.finish({ notice: 'Meta de lucro manual atingida. Sessão pausada.' })
      else if (profit <= -settings.limit)
        this.finish({ notice: 'Limite de perda manual atingido. Sessão pausada.' })
      else
        this.finish({ notice: 'Entrada manual concluída. Escolha PAR ou ÍMPAR para a próxima entrada.' })
    } else if (profit >= settings.target)
      this.finish({ notice: 'Meta de lucro atingida.' })
    else if (profit <= -settings.limit)
      this.finish({ notice: 'Limite de perda atingido.' })
    else if (!this.aiMode && !confluenceEnabled && result < 0 && lossStreak >= settings.maxLosses)
      this.finish({ notice: `Limite de ${settings.maxLosses} perdas consecutivas atingido. Sessão pausada.` })
    else if (recoveryCycleLimitReached) {
      this.resetParityAfterLossLimit()
      this.set({
        notice: `Ciclo de recuperação concluído após ${settings.maxLosses} perdas. Stake reposta ao valor inicial; a aguardar novo sinal.`,
      })
    } else if (this.state.mode === 'stopping')
      this.finish({ notice: 'Bot parado após o encerramento do contrato.' })
    else if (!Number.isSafeInteger(Math.round(stake * this.scale)))
      this.finish({
        error: 'A stake calculada excede o valor aceito pelo painel.',
      })
    else if (stake > settings.maxStake)
      this.finish({ notice: 'A próxima stake ultrapassa a stake máxima definida. O bot foi parado para proteger a conta.' })
    else if (stake > this.state.balance)
      this.finish({
        notice: 'A próxima stake ultrapassa o saldo disponível. O bot foi parado para proteger a conta.',
      })
    else this.propose()
  }
}

import { getStrategySignals, type ParityStrategy } from './strategy-config.ts'
import { recordStrategyResult } from './strategy-config.ts'
import { canProposeNextTrade } from './trading-guards.ts'
import { shouldWatchConfirmedBuy, stopDisposition } from './trading-lifecycle.ts'
import { recordTradeHistory } from './trade-history.ts'
import { selectFreshAiContract, type AiBias } from './ai-execution.ts'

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
  tickWindow?: number
  stakePercent?: number
  takeProfitPercent?: number
  stopLossPercent?: number
  recoveryEnabled?: boolean
}

type Trade = {
  id: number
  time: number
  type: ContractType
  stake: number
  profit: number
  strategyId?: string
}

export type TradingState = {
  connection: 'connecting' | 'ready' | 'retrying' | 'unavailable'
  mode: 'idle' | 'running' | 'stopping' | 'review'
  balance: number
  stake: number | null
  step: number
  payout: number | null
  lossStreak: number
  profit: number
  trades: Trade[]
  error: string
  notice: string
}

type Order =
  | { kind: 'proposal' | 'buy'; req: number; type: ContractType; strategyId?: string }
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
  private tickDigits: number[] = []
  private tickWindow = 8
  private activeStrategies: ParityStrategy[] = []
  private lastParity: 'even' | 'odd' | null = null
  private parityStreak = 0
  private pipSize: number | null = null
  private pendingParitySignal: ContractType | null = null
  private activeStrategyId?: string
  private offeredPayout: number | null = null
  private activeType?: ContractType
  private manualType?: ContractType
  private manualSessionActive = false
  private aiMode = false
  private aiSignal: { bias: AiBias; epoch: number } = { bias: 'AGUARDAR', epoch: 0 }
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
    this.scale = 10 ** currencyDecimals(account.currency)
    this.state = {
      connection: 'connecting',
      mode: 'idle',
      balance: account.balance,
      stake: null,
      step: 1,
      payout: null,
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
    if (this.account.account_type !== 'demo') {
      this.set({ error: 'Esta estratégia só pode executar numa conta DEMO. Selecione a conta de demonstração para continuar.' })
      return
    }
    const stakePercent = 0.5
    const takeProfitPercent = 1
    const stopLossPercent = 1.5
    const initial = this.round(this.account.balance * stakePercent / 100)
    if (!(initial > 0)) return
    const configuredWindow = Number.isInteger(settings.tickWindow) ? settings.tickWindow! : 8
    this.tickWindow = Math.max(5, Math.min(15, configuredWindow))
    this.activeStrategies = (settings.strategies ?? []).filter((strategy) => strategy.enabled)
    this.tickDigits = []
    this.lastParity = null
    this.parityStreak = 0
    this.pendingParitySignal = null
    this.offeredPayout = null
    this.settings = {
      ...settings,
      initial,
      multiplier: 1,
      maxSteps: 1,
      maxStake: initial,
      maxLosses: 3,
      target: this.round(this.account.balance * takeProfitPercent / 100),
      limit: this.round(this.account.balance * stopLossPercent / 100),
    }
    this.manualSessionActive = false
    this.stopRequested = false
    this.set({
      mode: 'running',
      stake: this.settings.initial,
      step: 1,
      lossStreak: 0,
      profit: 0,
      trades: [],
      error: '',
      notice: '',
      payout: null,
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
    this.aiMode = false
    this.settings = settings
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
    this.settings = settings
    this.activeStrategyId = undefined
    this.manualType = undefined
    this.manualSessionActive = false
    this.aiMode = true
    this.lastAiEpoch = this.aiSignal.epoch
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

  updateAiSignal(bias: AiBias, epoch: number) {
    if (!Number.isFinite(epoch) || epoch <= 0) return
    this.aiSignal = { bias, epoch }
    if (this.aiMode && this.state.mode === 'running' && !this.order) this.propose()
  }

  stop() {
    if (this.state.mode !== 'running') return
    this.stopRequested = true
    if (stopDisposition(this.order?.kind) === 'stop-now') {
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

  private set(next: Partial<TradingState>) {
    this.state = { ...this.state, ...next }
    this.update(this.state)
  }

  private finish(next: Partial<TradingState>) {
    const resetStake = this.settings?.initial ?? this.state.stake
    clearTimeout(this.timeout)
    clearTimeout(this.recovery)
    this.recovery = undefined
    this.order = undefined
    this.settings = undefined
    this.stopRequested = false
    this.activeType = undefined
    this.activeStrategyId = undefined
    this.manualType = undefined
    this.aiMode = false
    this.activeStrategies = []
    this.set({ mode: 'idle', stake: resetStake, step: 1, ...next })
  }

  private review(error: string) {
    this.finish({ mode: 'review', notice: '', error })
  }

  private round(value: number) {
    const units = Math.round((Math.abs(value) + Number.EPSILON) * this.scale)
    return (Math.sign(value) * units) / this.scale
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
        send(socket, { ticks: this.symbol, subscribe: 1 })
        if (this.order?.kind === 'contract') {
          clearTimeout(this.recovery)
          this.recovery = undefined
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
            mode: 'stopping',
            notice:
              'Conexão interrompida. Aguardando a confirmação do contrato na Deriv.',
          })
        } else if (this.state.mode === 'running')
          this.finish({ notice: NETWORK_STOP })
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
      ? selectFreshAiContract(this.aiSignal.bias, this.aiSignal.epoch, this.lastAiEpoch)
      : null
    const selected: { type: ContractType; strategyId?: string } | null = this.manualType
      ? { type: this.manualType }
      : this.aiMode
        ? aiSelection
        : this.pendingParitySignal ? { type: this.pendingParitySignal, strategyId: this.activeStrategyId } : null
    if (!this.manualType && !this.aiMode && selected) this.pendingParitySignal = null
    if (!selected) {
      this.set({
        notice: this.aiMode
          ? 'IA a observar o mercado. Aguarda novo tick e alinhamento dos indicadores; nenhuma ordem foi enviada.'
          : `A aguardar uma sequência ativa de paridade (janela de ${this.tickWindow} ticks).`,
      })
      return
    }
    if (this.aiMode && aiSelection) this.lastAiEpoch = aiSelection.epoch
    this.activeType = selected.type
    this.activeStrategyId = selected.strategyId
    const req = ++this.sequence
    this.order = { kind: 'proposal', req, type: selected.type, strategyId: selected.strategyId }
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
    })
  }

  private contractLabel(type: ContractType) {
    return ({ CALL: 'CALL', PUT: 'PUT', DIGITEVEN: 'PAR', DIGITODD: 'ÍMPAR' })[type]
  }


  private watch(id: number, price: number, type: ContractType = this.activeType ?? 'CALL', strategyId = this.activeStrategyId) {
    const req = ++this.sequence
    this.order = { kind: 'contract', id, req, price, type, strategyId }
    this.request(req, {
      proposal_open_contract: 1,
      contract_id: id,
      subscribe: 1,
    })
  }

  private request(req: number, message: Record<string, unknown>) {
    clearTimeout(this.timeout)
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      if (this.order?.kind !== 'contract') this.finish({ notice: NETWORK_STOP })
      return
    }
    send(socket, { ...message, req_id: req })
    this.timeout = setTimeout(() => socket.close(), 20_000)
  }

  private receive(message: DerivMessage) {
    if (Number.isInteger(message.pip_size) && message.pip_size! >= 0 && message.pip_size! <= 8) {
      this.pipSize = message.pip_size!
    }
    if (message.tick && Number.isFinite(message.tick.quote)) {
      const quote = Number(message.tick.quote)
      if (Number.isInteger(message.tick.pip_size) && message.tick.pip_size >= 0 && message.tick.pip_size <= 8) {
        this.pipSize = message.tick.pip_size
      }
      if (this.pipSize !== null && this.pipSize >= 0 && this.pipSize <= 8) {
        const digit = Math.round(Math.abs(quote) * 10 ** this.pipSize) % 10
        if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
          const parity = digit % 2 === 0 ? 'even' : 'odd'
          this.parityStreak = parity === this.lastParity ? this.parityStreak + 1 : 1
          this.lastParity = parity
          this.tickDigits = [...this.tickDigits, digit].slice(-this.tickWindow)
          const signal = getStrategySignals(parity, this.parityStreak, this.activeStrategies)[0]
          this.pendingParitySignal = signal?.type ?? null
          this.activeStrategyId = signal?.strategyId
        }
      }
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
      this.offeredPayout = amount(message.proposal.payout)
      this.set({ payout: this.offeredPayout })
      const req = ++this.sequence
      this.order = { kind: 'buy', req, type: order.type, strategyId: order.strategyId }
      this.request(req, { buy: message.proposal.id, price: this.state.stake })
    } else if (
      order.kind === 'buy' &&
      message.req_id === order.req &&
      shouldWatchConfirmedBuy(this.state.mode) &&
      message.buy?.contract_id
    ) {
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
        ...(strategyId ? { strategyId } : {}),
      },
      ...this.state.trades,
    ]
    if (strategyId) recordStrategyResult(this.account.account_type, strategyId, result)
    const lossStreak = result < 0 ? this.state.lossStreak + 1 : 0
    const timestamp = sellTime ? sellTime * 1000 : Date.now()
    recordTradeHistory({
      id,
      time: timestamp,
      timestamp,
      type,
      contract: type,
      stake: price,
      profit: result,
      accountType: this.account.account_type,
      currency: this.account.currency,
      symbol: this.symbol,
      index: this.symbol,
      payoutOffered: this.offeredPayout,
      result: result > 0 ? 'WIN' : result < 0 ? 'LOSS' : 'BREAKEVEN',
      lossStreak,
      lossesConsecutive: lossStreak,
      sessionProfit: profit,
      ...(strategyId ? { strategyId } : {}),
    })
    this.offeredPayout = null
    const step = 1
    const stake = settings.initial
    this.set({ profit, trades, stake, step, lossStreak })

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
    else if (this.state.mode === 'stopping')
      this.finish({ notice: 'Bot parado após o encerramento do contrato.' })
    else if (lossStreak >= settings.maxLosses)
      this.finish({
        notice: `Limite de ${settings.maxLosses} perdas consecutivas atingido. O bot foi parado.`,
      })
    else if (stake > settings.maxStake)
      this.finish({
        notice: 'A próxima stake ultrapassa o limite máximo configurado. O bot foi parado.',
      })
    else if (!Number.isSafeInteger(Math.round(stake * this.scale)))
      this.finish({
        error: 'A stake calculada excede o valor aceito pelo painel.',
      })
    else if (stake > this.state.balance)
      this.finish({
        notice: 'A próxima stake ultrapassa o saldo disponível. O bot foi parado para proteger a conta.',
      })
    else this.propose()
  }
}

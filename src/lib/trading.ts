import { getRobotStrategySignal, type RobotStrategyId } from './strategy-signals'
import { recordStrategyCycle } from './strategy-performance'
import {
  DerivHttpError,
  getTradingUrl,
  readMessage,
  send,
  type Account,
  type ContractType,
  type DerivMessage,
} from './deriv'

export type Settings = {
  initial: number
  multiplier: number
  maxSteps: number
  maxStake: number
  maxLosses: number
  target: number
  limit: number
  type: ContractType | 'AUTO'
  manual: boolean
  strategyRuns?: number[]
  strategyId?: RobotStrategyId
}

type Trade = {
  id: number
  time: number
  type: ContractType
  stake: number
  profit: number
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
  | { kind: 'proposal' | 'buy'; req: number; type: ContractType }
  | { kind: 'contract'; req: number; id: number; price: number; type: ContractType }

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
  private parityTicks: { quote: number; pip_size: number; epoch: number }[] = []
  private lastParitySignalEpoch = 0
  private activeType?: ContractType
  private externalMode = false
  private lastExternalSlot = 0
  private pendingAI?: ReturnType<typeof setTimeout>
  private pendingAISlot = 0
  private cycleReachedLevels = [0]

  constructor(
    private readonly account: Account,
    private readonly token: string,
    private readonly symbol: string,
    private readonly update: (state: TradingState) => void,
  ) {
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
    let strategyRuns: number[] = []
    try {
      const saved = localStorage.getItem('go-trade-strategies-v1')
      const parsed: unknown = saved === null
        ? [
            { run: 3, enabled: true },
            { run: 4, enabled: true },
          ]
        : JSON.parse(saved)
      if (Array.isArray(parsed)) {
        strategyRuns = parsed
          .filter((item): item is { run: number; enabled: boolean } =>
            Boolean(item) &&
            typeof item === 'object' &&
            Number.isInteger((item as { run?: unknown }).run) &&
            typeof (item as { enabled?: unknown }).enabled === 'boolean' &&
            (item as { enabled: boolean }).enabled,
          )
          .map((item) => item.run)
          .filter((run) => run >= 2 && run <= 9)
      }
    } catch {
      strategyRuns = [3, 4]
    }
    this.settings = { ...settings, strategyRuns: [...new Set(strategyRuns)] }
    this.externalMode = settings.strategyId === 'hybrid-ai'
    this.cycleReachedLevels = [0]
    this.lastExternalSlot = 0
    this.lastParitySignalEpoch = this.parityTicks.at(-1)?.epoch ?? 0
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

  submitAISignal(side: 'PAR' | 'ÍMPAR', slotEpoch: number) {
    const now = Math.floor(Date.now() / 1000)
    if (
      !this.externalMode ||
      this.state.mode !== 'running' ||
      this.state.connection !== 'ready' ||
      this.order ||
      this.state.stake === null ||
      !Number.isInteger(slotEpoch) ||
      (slotEpoch < this.lastExternalSlot || (slotEpoch === this.lastExternalSlot && this.pendingAISlot !== slotEpoch)) ||
      slotEpoch < now - 1 ||
      slotEpoch > now + 20
    ) return false
    this.lastExternalSlot = slotEpoch
    clearTimeout(this.pendingAI)
    this.pendingAISlot = slotEpoch
    const selected: ContractType = side === 'PAR' ? 'DIGITEVEN' : 'DIGITODD'
    const delay = Math.max(0, slotEpoch * 1000 - Date.now() + 100)
    this.pendingAI = setTimeout(() => {
      this.pendingAI = undefined
      this.pendingAISlot = 0
      if (
        !this.externalMode ||
        this.state.mode !== 'running' ||
        this.state.connection !== 'ready' ||
        this.order ||
        this.state.stake === null
      ) return
      this.activeType = selected
      const req = ++this.sequence
      this.order = { kind: 'proposal', req, type: selected }
      this.set({ notice: `Sinal IA confirmado: ${side}. A solicitar proposta.` })
      this.request(req, {
        proposal: 1,
        amount: this.state.stake,
        basis: 'stake',
        contract_type: selected,
        currency: this.account.currency,
        duration: 1,
        duration_unit: 't',
        underlying_symbol: this.symbol,
      })
    }, delay)
    return true
  }

  stop(reason = 'Bot parado manualmente.') {
    if (this.state.mode !== 'running') return
    clearTimeout(this.pendingAI)
    this.pendingAI = undefined
    if (!this.order || this.order.kind === 'proposal') {
      this.finish({ notice: reason })
      return
    }
    this.set({
      mode: 'stopping',
      notice: reason + ' Aguardando o encerramento do contrato atual.',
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
    clearTimeout(this.pendingAI)
    this.pendingAI = undefined
    this.pendingAISlot = 0
    clearTimeout(this.timeout)
    clearTimeout(this.recovery)
    this.recovery = undefined
    this.order = undefined
    this.settings = undefined
    this.activeType = undefined
    this.externalMode = false
    this.set({ mode: 'idle', ...next })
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
        send(socket, {
          ticks_history: this.symbol,
          count: 100,
          end: 'latest',
          style: 'ticks',
          subscribe: 1,
        })
        if (this.order?.kind === 'contract')
          this.watch(this.order.id, this.order.price)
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
      !this.settings ||
      this.state.stake === null ||
      this.state.mode !== 'running' ||
      this.order
    )
      return
    const selected = this.selectSignal()
    if (!selected) {
      this.set({
        notice: 'A estratégia selecionada ainda não confirmou um sinal. O Robô aguarda e não abre operações.',
      })
      return
    }
    this.activeType = selected
    const req = ++this.sequence
    this.order = { kind: 'proposal', req, type: selected }
    this.set({ notice: `Sinal confirmado: ${this.contractLabel(selected)}. A solicitar proposta.` })
    this.request(req, {
      proposal: 1,
      amount: this.state.stake,
      basis: 'stake',
      contract_type: selected,
      currency: this.account.currency,
      duration: 1,
      duration_unit: 't',
      underlying_symbol: this.symbol,
    })
  }

  private contractLabel(type: ContractType) {
    return ({ CALL: 'CALL', PUT: 'PUT', DIGITEVEN: 'PAR', DIGITODD: 'ÍMPAR' })[type]
  }

  private ema(values: number[], period: number) {
    const alpha = 2 / (period + 1)
    return values.slice(1).reduce((value, price) => value + alpha * (price - value), values[0])
  }

  private rsi(values: number[], period = 14) {
    const changes = values.slice(-period - 1).slice(1).map((value, index) => value - values.slice(-period - 1)[index])
    const gains = changes.reduce((sum, change) => sum + Math.max(0, change), 0) / period
    const losses = changes.reduce((sum, change) => sum + Math.max(0, -change), 0) / period
    if (losses === 0) return gains === 0 ? 50 : 100
    return 100 - 100 / (1 + gains / losses)
  }

  private selectSignal(): ContractType | null {
    if (!this.settings) return null
    if (this.settings.strategyId === 'hybrid-ai') return null
    if (!this.settings.manual && this.settings.type === 'AUTO' && this.settings.strategyId) {
      const signal = getRobotStrategySignal(this.settings.strategyId, this.parityTicks.map(tick => ({
        epoch: tick.epoch,
        quote: tick.quote,
        pip_size: tick.pip_size,
      })))
      return signal.contract
    }
    const requested = this.settings.type
    if (requested === 'AUTO' && this.settings.strategyRuns?.length) {
      const latest = this.parityTicks.at(-1)
      if (!latest || latest.epoch <= this.lastParitySignalEpoch) return null
      const digit = Number(latest.quote.toFixed(latest.pip_size).slice(-1))
      const current = digit % 2 === 0 ? 'Par' : 'Ímpar'
      // Evaluate the earliest enabled threshold first: a 3-tick rule must fire
      // on the third matching tick instead of being shadowed by a 4-tick rule.
      const orderedRuns = [...this.settings.strategyRuns].sort((a, b) => a - b)
      const matchingRun = orderedRuns.find((run) => {
        const recent = this.parityTicks.slice(-run)
        return recent.length === run && recent.every((tick) => {
          const last = Number(tick.quote.toFixed(tick.pip_size).slice(-1))
          return (last % 2 === 0 ? 'Par' : 'Ímpar') === current
        })
      })
      if (!matchingRun) return null
      this.lastParitySignalEpoch = latest.epoch
      return current === 'Par' ? 'DIGITODD' : 'DIGITEVEN'
    }
    // No modo manual, respeitar a escolha explícita do utilizador.
    // No modo automático, Par/Ímpar continua bloqueado sem sinal validado.
    if (this.settings.manual) {
      return requested === 'AUTO' ? null : requested
    }
    if (requested === 'DIGITEVEN' || requested === 'DIGITODD') return null
    if (this.prices.length < 30) return null
    const values = this.prices.slice(-30)
    const fast = this.ema(values.slice(-21), 9)
    const slow = this.ema(values, 21)
    const rsi = this.rsi(values)
    const rising = values[values.length - 1] > values[values.length - 2] && values[values.length - 2] > values[values.length - 3]
    const falling = values[values.length - 1] < values[values.length - 2] && values[values.length - 2] < values[values.length - 3]
    const call = fast > slow && rsi >= 52 && rsi <= 68 && rising
    const put = fast < slow && rsi >= 32 && rsi <= 48 && falling
    if (requested === 'CALL') return call ? 'CALL' : null
    if (requested === 'PUT') return put ? 'PUT' : null
    // Automático é reservado às regras de Par/Ímpar. Nunca recorrer
    // silenciosamente ao motor EMA/RSI quando não há regras ativas.
    return null
  }

  private watch(id: number, price: number) {
    const req = ++this.sequence
    this.order = { kind: 'contract', id, req, price, type: this.activeType ?? 'CALL' }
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
    if (message.history?.prices?.length) {
      const historicalPrices = message.history.prices.map(Number).filter(Number.isFinite)
      // A history response can arrive after live ticks. Do not replace newer
      // streamed samples or move the signal cursor backwards in that race.
      if (!this.prices.length) this.prices = historicalPrices.slice(-100)
      const precision = message.pip_size
      const times = message.history.times ?? []
      if (typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 12) {
        const merged = new Map(this.parityTicks.map((tick) => [tick.epoch, tick]))
        message.history.prices.forEach((quote, index) => {
          const epoch = Number(times[index])
          const value = Number(quote)
          if (Number.isFinite(value) && Number.isFinite(epoch) && !merged.has(epoch)) {
            merged.set(epoch, { quote: value, pip_size: precision, epoch })
          }
        })
        this.parityTicks = [...merged.values()]
          .sort((a, b) => a.epoch - b.epoch)
          .slice(-100)
        this.lastParitySignalEpoch = Math.max(
          this.lastParitySignalEpoch,
          this.parityTicks.at(-1)?.epoch ?? 0,
        )
      }
    }
    if (message.tick && Number.isFinite(message.tick.quote)) {
      const quote = Number(message.tick.quote)
      if (this.prices[this.prices.length - 1] !== quote) this.prices = [...this.prices, quote].slice(-100)
      const precision = message.tick.pip_size
      const epoch = message.tick.epoch
      if (
        Number.isInteger(precision) &&
        precision >= 0 &&
        precision <= 12 &&
        Number.isFinite(epoch) &&
        this.parityTicks.at(-1)?.epoch !== epoch
      ) {
        this.parityTicks = [...this.parityTicks, { quote, pip_size: precision, epoch }].slice(-100)
      }
      if (this.state.mode === 'running' && !this.order && !this.externalMode) this.propose()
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
      this.order = { kind: 'buy', req, type: order.type }
      this.request(req, { buy: message.proposal.id, price: this.state.stake })
    } else if (
      order.kind === 'buy' &&
      message.req_id === order.req &&
      message.buy?.contract_id
    ) {
      this.watch(
        message.buy.contract_id,
        amount(message.buy.buy_price) ?? this.state.stake!,
      )
    } else if (
      order.kind === 'contract' &&
      message.proposal_open_contract?.contract_id === order.id &&
      message.proposal_open_contract.is_sold
    ) {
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
        )
    }
  }

  private settle(id: number, price: number, type: ContractType, result: number, sellTime?: number) {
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
      },
      ...this.state.trades,
    ]
    const currentStep = this.state.step
    const level = Math.max(0, Math.min(6, this.state.step - 1))
    if (!this.cycleReachedLevels.includes(level)) this.cycleReachedLevels.push(level)
    const lossStreak = result < 0 ? this.state.lossStreak + 1 : 0
    const step =
      result < 0 && this.state.step < settings.maxSteps
        ? this.state.step + 1
        : 1
    const stake =
      step > 1
        ? this.round(this.state.stake * settings.multiplier)
        : settings.initial
    this.set({ profit, trades, stake, step, lossStreak })

    const cycleEnded = result >= 0 ||
      (result < 0 && (
        currentStep >= settings.maxSteps ||
        this.state.mode === 'stopping' ||
        profit <= -settings.limit ||
        lossStreak >= settings.maxLosses ||
        stake > settings.maxStake ||
        stake > this.state.balance
      ))
    if (cycleEnded && settings.strategyId) {
      recordStrategyCycle(this.account.account_id, settings.strategyId, {
        time: sellTime ? sellTime * 1000 : Date.now(),
        wonLevel: result > 0 ? level : null,
        reached: [...this.cycleReachedLevels],
      })
      this.cycleReachedLevels = [0]
    }

    if (profit >= settings.target)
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
    else if (settings.manual)
      this.finish({
        notice: 'Entrada manual concluída. Escolhe novamente Par ou Ímpar e confirma a próxima entrada quando estiveres pronto.',
      })
    else if (!this.externalMode) this.propose()
    else this.set({ notice: 'Operação concluída. A aguardar o próximo sinal IA.' })
  }
}

import { createFileRoute } from '@tanstack/react-router'
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CircleAlert,
  History,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Play,
  Settings2,
  ShieldAlert,
  Square,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { getStrategyPerformance, ROBOT_STRATEGIES } from '../lib/strategy-performance'
import { backtestStrategy, updateVirtualStrategyPerformance, type HistoricalStrategyResult } from '../lib/strategy-backtest'
import type { RobotStrategyId } from '../lib/strategy-signals'

import { MarketPanel, MarketStatus } from '../components/market-panel'
import { HybridParitySignal } from '../components/hybrid-parity-signal'
import {
  DerivHttpError,
  clearSession,
  createDemoAccount,
  createRealAccount,
  getAccounts,
  restoreSession,
  signIn,
  SYMBOL,
  type MarketSymbol,
  type Account,
  type ContractType,
} from '../lib/deriv'
import {
  TradingSession,
  currencyDecimals,
  type Settings,
  type TradingState,
} from '../lib/trading'
import { useMarket } from '../lib/use-market'

export const Route = createFileRoute('/')({ component: Dashboard })

function errorText(error: unknown, fallback: string) {
  return error instanceof DerivHttpError ||
    (error instanceof Error && error.name === 'Error')
    ? error.message
    : fallback
}

function parseNumber(text: string) {
  const value = text.trim()
  return /^\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN
}

function money(
  value: number | null | undefined,
  currency?: string,
  signed = false,
) {
  if (value == null) return '—'
  const decimals = currency ? currencyDecimals(currency) : 2
  const absolute = Math.abs(value).toLocaleString('pt-BR', {
    minimumFractionDigits: Math.min(decimals, 2),
    maximumFractionDigits: decimals,
  })
  return `${value < 0 ? '−' : value > 0 && signed ? '+' : ''}${absolute}`
}

function Dashboard() {
  const [selectedSymbol, setSelectedSymbol] = useState<MarketSymbol>(SYMBOL)
  const market = useMarket(selectedSymbol)
  // The paper evaluator runs in every dashboard mode and persists virtual cycles
  // independently of login state, account settings, and real trading execution.
  const [virtualPerformance, setVirtualPerformance] = useState(() => ROBOT_STRATEGIES.map(strategy => ({
    id: strategy.id,
    last100: backtestStrategy(strategy.id, [], 100),
    last200: backtestStrategy(strategy.id, [], 200),
  })))
  useEffect(() => {
    if (!market.historyReady) return
    setVirtualPerformance(ROBOT_STRATEGIES.map(strategy => ({
      id: strategy.id,
      last100: updateVirtualStrategyPerformance(strategy.id, selectedSymbol, market.evaluationTicks, 100),
      last200: updateVirtualStrategyPerformance(strategy.id, selectedSymbol, market.evaluationTicks, 200),
    })))
  }, [market.historyReady, market.ticks, selectedSymbol])
  const [activeMode, setActiveMode] = useState<'manual' | 'robot' | 'ai'>('robot')
  const [token, setToken] = useState<string | null>(null)
  const [checkingLogin, setCheckingLogin] = useState(true)
  const [authError, setAuthError] = useState('')
  const [accountError, setAccountError] = useState('')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [account, setAccount] = useState<Account | null>(null)
  const [accountsLoading, setAccountsLoading] = useState(false)
  const [accountRetry, setAccountRetry] = useState(0)
  const [realAccountCreating, setRealAccountCreating] = useState(false)
  const [robotTrade, setRobotTrade] = useState<TradingState | null>(null)
  const robotSession = useRef<TradingSession | null>(null)
  const login = useRef<ReturnType<typeof restoreSession> | null>(null)
  const robotBusy = robotTrade?.mode === 'running' || robotTrade?.mode === 'stopping'
  const busy = robotBusy
  const trade = robotTrade
  const submitAISignal = useCallback((side: 'PAR' | 'ÍMPAR', slotEpoch: number) => {
    robotSession.current?.submitAISignal(side, slotEpoch)
  }, [])

  useEffect(() => {
    let current = true
    login.current ??= restoreSession()
    void login.current
      .then((auth) => {
        if (current) setToken(auth?.access_token ?? null)
      })
      .catch((error: unknown) => {
        if (current)
          setAuthError(
            errorText(error, 'Não foi possível concluir a entrada na Deriv.'),
          )
      })
      .finally(() => {
        if (current) setCheckingLogin(false)
      })
    return () => {
      current = false
    }
  }, [])

  useEffect(() => {
    if (!token) return
    const request = new AbortController()
    setAccountsLoading(true)
    setAccountError('')
    void (async () => {
      try {
        let available = await getAccounts(token, request.signal)
        if (request.signal.aborted) return
        setAccounts(available)

        // A Deriv normally supplies a default demo account. Only request one
        // when the account list confirms that none is active.
        if (!available.some((item) => item.account_type === 'demo')) {
          await createDemoAccount(token, request.signal)
          available = await getAccounts(token, request.signal)
        }
        if (request.signal.aborted) return
        setAccounts(available)
        setAccount(
          available.find((item) => item.account_type === 'demo') ?? null,
        )
        if (!available.some((item) => item.account_type === 'demo')) {
          setAccountError(
            'Não foi possível localizar uma conta demo ativa. Verifique a sua conta Deriv e tente novamente.',
          )
        }
      } catch (error: unknown) {
        if (request.signal.aborted) return
        setAccountError(
          errorText(error, 'Não foi possível preparar a conta demo da Deriv.'),
        )
      } finally {
        if (!request.signal.aborted) setAccountsLoading(false)
      }
    })()
    return () => request.abort()
  }, [token, accountRetry])

  useEffect(() => {
    if (!token || !account) return
    const robotConnection = new TradingSession(account, token, selectedSymbol, setRobotTrade)
    robotSession.current = robotConnection
    return () => {
      robotConnection.dispose()
      if (robotSession.current === robotConnection) robotSession.current = null
    }
  }, [account, token, selectedSymbol])

  async function enter() {
    setAuthError('')
    setCheckingLogin(true)
    try {
      await signIn()
    } catch (error) {
      setAuthError(errorText(error, 'Não foi possível abrir o login da Deriv.'))
      setCheckingLogin(false)
    }
  }

  async function requestRealAccount() {
    if (!token || realAccountCreating || busy) return
    const approved = window.confirm(
      'Deseja solicitar à Deriv a criação de uma conta REAL em USD? A disponibilidade depende da elegibilidade e da verificação da sua conta. A criação não inicia operações, mas a conta poderá negociar com dinheiro real.',
    )
    if (!approved) return

    const request = new AbortController()
    setRealAccountCreating(true)
    setAccountError('')
    try {
      await createRealAccount(token, request.signal)
      const available = await getAccounts(token, request.signal)
      setAccounts(available)
    } catch (error) {
      setAccountError(
        errorText(error, 'Não foi possível solicitar a conta real à Deriv.'),
      )
    } finally {
      setRealAccountCreating(false)
    }
  }

  function exit() {
    if (busy || realAccountCreating) return
    robotSession.current?.dispose()
    clearSession()
    setToken(null)
    setAccount(null)
    setAccounts([])
    setRobotTrade(null)
    setAuthError('')
    setAccountError('')
    setAccountsLoading(false)
  }

  const currency = account?.currency
  const profit = trade?.profit ?? 0
  const tone = profit > 0 ? 'positive' : profit < 0 ? 'negative' : ''

  return (
    <>
      <header className="site-header">
        <div className="shell header-layout">
          <div className="header-row">
            <a className="brand" href="#painel" aria-label="Go Trade, painel">
              <span className="brand-icon">
                <Zap size={20} strokeWidth={2.5} aria-hidden="true" />
              </span>
              <span className="brand-name">
                Go<span className="brand-accent"> Trade</span>
              </span>
              <span className="brand-badge">V2</span>
            </a>
            {token ? (
              <button
                className="button button-primary auth-button"
                type="button"
                onClick={exit}
                disabled={busy || realAccountCreating}
              >
                <LogOut size={16} aria-hidden="true" /> Sair
              </button>
            ) : (
              <button
                className="button button-primary auth-button"
                type="button"
                onClick={() => void enter()}
                disabled={checkingLogin}
              >
                <LogIn size={16} aria-hidden="true" />{' '}
                {checkingLogin ? 'Conectando…' : 'Entrar com a Deriv'}
              </button>
            )}
          </div>
          <a className="button button-outline header-secondary" href="#painel">
            <LayoutDashboard size={15} aria-hidden="true" /> Visão geral
          </a>
          <nav className="main-navigation" aria-label="Navegação principal">
            <a className="nav-current" href="#painel">
              <LayoutDashboard size={16} aria-hidden="true" /> Painel
            </a>
            <a href="/estrategias">
              <Layers size={16} aria-hidden="true" /> Estratégias
            </a>
            <a href="/transicao-par-impar">
              <Activity size={16} aria-hidden="true" /> Transição Par/Ímpar
            </a>
            <a href="/analise-tecnica-pro">
              <ChartNoAxesColumnIncreasing size={16} aria-hidden="true" /> Análise Técnica PRO
            </a>
            <a href="/confluencia-total">
              <Activity size={16} aria-hidden="true" /> Confluência Total
            </a>
            <a href="#historico">
              <History size={16} aria-hidden="true" /> Histórico
            </a>
          </nav>
        </div>
      </header>

      <main id="painel" className="shell dashboard">
        <header className="dashboard-heading">
          <div>
            <h1>Painel de negociação</h1>
            <p>
              Configure seu bot de Par ou Ímpar e acompanhe o mercado em tempo
              real.
            </p>
          </div>
          <MarketStatus status={market.status} />
        </header>

        <section className="mode-switcher panel" aria-label="Modalidades de negociação">
          <button
            type="button"
            className={`mode-option ${activeMode === 'manual' ? 'is-selected' : ''}`}
            aria-pressed={activeMode === 'manual'}
            onClick={() => setActiveMode('manual')}
          >
            <span className="mode-kicker">01</span>
            <strong>Manual</strong>
            <small>Tu controlas cada entrada</small>
          </button>
          <button
            type="button"
            className={`mode-option ${activeMode === 'robot' ? 'is-selected' : ''}`}
            aria-pressed={activeMode === 'robot'}
            onClick={() => setActiveMode('robot')}
          >
            <span className="mode-kicker">02</span>
            <strong>Robô</strong>
            <small>Estratégia automática</small>
          </button>
          <button
            type="button"
            className={`mode-option ${activeMode === 'ai' ? 'is-selected' : ''}`}
            aria-pressed={activeMode === 'ai'}
            onClick={() => setActiveMode('ai')}
          >
            <span className="mode-kicker">03</span>
            <strong>IA Híbrida</strong>
            <small>Análise e execução autorizada</small>
          </button>
        </section>

        {authError && <Alert>{authError}</Alert>}
        {token && (
          <section
            className="account-row panel"
            aria-label="Conta de negociação"
          >
            <div className="account-field">
              <span className="metric-icon">
                <Wallet size={18} aria-hidden="true" />
              </span>
              <div>
                <label htmlFor="account">Conta Deriv</label>
                <div className="select-wrap">
                  <select
                    id="account"
                    value={account?.account_id ?? ''}
                    disabled={busy || accountsLoading || accounts.length === 0}
                    onChange={(event) => {
                      robotSession.current?.dispose()
                      setRobotTrade(null)
                      setAccount(
                        accounts.find(
                          (item) => item.account_id === event.target.value,
                        ) ?? null,
                      )
                    }}
                  >
                    {!account && (
                      <option value="">
                        {accountsLoading
                          ? 'Carregando contas…'
                          : 'Selecione uma conta'}
                      </option>
                    )}
                    {accounts.map((item) => (
                      <option key={item.account_id} value={item.account_id}>
                        {item.account_type === 'demo' ? 'Demonstração' : 'Real'}{' '}
                        · {item.account_id} · {item.currency}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </div>
              </div>
            </div>
            {!accounts.some((item) => item.account_type === 'real') && (
              <button
                className="button button-outline"
                type="button"
                onClick={() => void requestRealAccount()}
                disabled={realAccountCreating || busy || accountsLoading}
              >
                {realAccountCreating ? 'A solicitar…' : 'Solicitar conta real'}
              </button>
            )}
            {trade && (
              <span
                className={`market-status ${trade.connection === 'ready' ? 'is-live' : ''}`}
                role="status"
              >
                <span className="status-dot" />
                {
                  {
                    connecting: 'Conectando conta',
                    ready: 'Conta conectada',
                    retrying: 'Reconectando conta',
                    unavailable: 'Conta indisponível',
                  }[trade.connection]
                }
              </span>
            )}
            {accountError && (
              <div className="account-error">
                <Alert>{accountError}</Alert>
                <button
                  className="button button-outline"
                  type="button"
                  onClick={() => setAccountRetry((count) => count + 1)}
                >
                  Tentar novamente
                </button>
              </div>
            )}
          </section>
        )}
        {account?.account_type === 'real' && (
          <Alert icon={ShieldAlert}>
            <strong>Conta real selecionada.</strong> As operações usam dinheiro
            real e podem gerar perdas.
          </Alert>
        )}

        <section className="metrics" aria-label="Resumo da sessão">
          <Metric
            icon={Wallet}
            label="Saldo da conta"
            value={money(trade?.balance ?? account?.balance, currency)}
            suffix={currency}
            description={
              account
                ? account.account_type === 'demo'
                  ? 'Conta demonstração'
                  : 'Conta real'
                : 'Conta Deriv desconectada'
            }
          />
          <Metric
            icon={ChartNoAxesColumnIncreasing}
            label="Lucro da sessão"
            value={money(profit, currency, true)}
            suffix={currency}
            description="Resultado acumulado"
            tone={tone}
          />
          <Metric
            icon={Layers}
            label="Stake atual"
            value={money(trade?.stake ?? null, currency)}
            suffix={currency}
            description="Valor por operação"
          />
          <Metric
            icon={Activity}
            label="Passo atual"
            value={String(trade?.step ?? 0)}
            description="Progressão Martingale"
          />
        </section>

        {activeMode === 'robot' || activeMode === 'manual' ? (
          <div className="workspace">
            <MarketPanel ticks={market.ticks} symbol={selectedSymbol} onSymbolChange={setSelectedSymbol} disabled={busy} />
            <BotPanel
              key={activeMode}
              account={account}
              trade={robotTrade}
              busy={robotBusy}
              manual={activeMode === 'manual'}
              symbol={selectedSymbol}
              virtualPerformance={virtualPerformance}
              onStart={(settings) => robotSession.current?.start(settings)}
              onStop={() => robotSession.current?.stop()}
              onReview={() => robotSession.current?.acknowledgeReview()}
            />
          </div>
        ) : (
          <div className="workspace">
            <MarketPanel ticks={market.ticks} symbol={selectedSymbol} onSymbolChange={setSelectedSymbol} disabled={busy} />
            <HybridParitySignal ticks={market.ticks} trade={robotTrade} onSignalReady={submitAISignal} feedLive={market.status === 'live'} />
          </div>
        )}

        <TradeHistory trade={trade} currency={currency} />

        <footer className="footer">
          <span>
            <Zap size={14} fill="currentColor" aria-hidden="true" /> Go Trade
          </span>
          <p>
            Markup de 1,5% somente se estiver configurado e aprovado na aplicação Deriv. Trading envolve risco.
          </p>
        </footer>
      </main>
    </>
  )
}

function Metric({
  icon: Icon,
  label,
  value,
  suffix,
  description,
  tone,
}: {
  icon: LucideIcon
  label: string
  value: string
  suffix?: string
  description: string
  tone?: string
}) {
  return (
    <article className="panel metric">
      <div className="metric-heading">
        <span className="metric-icon">
          <Icon size={17} aria-hidden="true" />
        </span>
        <h2>{label}</h2>
      </div>
      <p className={`metric-value ${tone ?? ''}`}>
        {value}
        {suffix && value !== '—' && <span>{suffix}</span>}
      </p>
      <p className="metric-note">{description}</p>
    </article>
  )
}

function Alert({
  children,
  icon: Icon = CircleAlert,
}: {
  children: React.ReactNode
  icon?: LucideIcon
}) {
  return (
    <p className="alert" role="alert">
      <Icon size={17} aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

function BotPanel({
  account,
  trade,
  busy,
  onStart,
  onStop,
  onReview,
  manual,
  symbol,
  virtualPerformance,
}: {
  account: Account | null
  trade: TradingState | null
  busy: boolean
  manual: boolean
  symbol: MarketSymbol
  virtualPerformance: { id: RobotStrategyId; last100: HistoricalStrategyResult; last200: HistoricalStrategyResult }[]
  onStart: (settings: Settings) => void
  onStop: () => void
  onReview: () => void
}) {
  const [type, setType] = useState<ContractType | 'AUTO'>(manual ? 'DIGITEVEN' : 'AUTO')
  const [strategyId, setStrategyId] = useState<'hybrid-ai' | 'original' | 'technical-pro' | 'transition-parity' | 'total-confluence' | 'digit-pattern'>('hybrid-ai')
  const [historicalTickWindow, setHistoricalTickWindow] = useState<100 | 200>(100)
  const [historicalCycleScope, setHistoricalCycleScope] = useState<'all' | 'recent'>('recent')
  const [initial, setInitial] = useState('0,35')
  const [multiplier, setMultiplier] = useState('2,2')
  const [maxSteps, setMaxSteps] = useState('5')
  const [maxStake, setMaxStake] = useState('5,00')
  const [maxLosses, setMaxLosses] = useState('3')
  const [target, setTarget] = useState('')
  const [limit, setLimit] = useState('')
  const [activeField, setActiveField] = useState<string | null>(null)
  const settings = {
    initial: parseNumber(initial),
    multiplier: parseNumber(multiplier),
    maxSteps: parseNumber(maxSteps),
    maxStake: parseNumber(maxStake),
    maxLosses: parseNumber(maxLosses),
    target: parseNumber(target),
    limit: parseNumber(limit),
    type,
    manual,
    strategyId: !manual && type === 'AUTO' ? strategyId : undefined,
  }
  const decimals = currencyDecimals(account?.currency ?? 'USD')
  const allowedMoney = (value: number) => {
    const units = Math.round(value * 10 ** decimals)
    return (
      value > 0 &&
      Number.isSafeInteger(units) &&
      units / 10 ** decimals === value
    )
  }
  const errors = {
    initial: !allowedMoney(settings.initial)
      ? 'Informe uma stake positiva com precisão válida para a moeda.'
      : '',
    multiplier:
      !Number.isFinite(settings.multiplier) || settings.multiplier < 1
        ? 'Informe um multiplicador maior ou igual a 1.'
        : '',
    steps:
      !Number.isInteger(settings.maxSteps) ||
      settings.maxSteps < 1 ||
      settings.maxSteps > 7
        ? 'Informe de 1 a 7 passos.'
        : '',
    maxStake:
      !allowedMoney(settings.maxStake) || settings.maxStake < settings.initial
        ? 'O limite de stake deve ser válido e igual ou superior à stake inicial.'
        : '',
    maxLosses:
      !Number.isInteger(settings.maxLosses) ||
      settings.maxLosses < 1 ||
      settings.maxLosses > 10
        ? 'Informe de 1 a 10 perdas consecutivas.'
        : '',
    target:
      target !== '' && !allowedMoney(settings.target)
        ? 'Informe uma meta positiva com precisão válida para a moeda.'
        : '',
    limit:
      limit !== '' && !allowedMoney(settings.limit)
        ? 'Informe um limite positivo com precisão válida para a moeda.'
        : '',
  }
  const canStart =
    trade?.connection === 'ready' &&
    trade.mode === 'idle' &&
    target.trim() !== '' &&
    limit.trim() !== '' &&
    !Object.values(errors).some(Boolean)
  const locked = busy || trade?.mode === 'review'
  const performanceRanking = ROBOT_STRATEGIES.map(strategy => {
    const data = account ? getStrategyPerformance(account.account_id, strategy.id) : null
    const samples = data ? data.cycles : 0
    const rate = data ? data.cycleWinRate : null
    const virtual = virtualPerformance.find(item => item.id === strategy.id)
    const historical = historicalTickWindow === 100 ? virtual!.last100 : virtual!.last200
    return { ...strategy, samples, rate, historical }
  }).sort((a, b) => {
    const aRate = historicalCycleScope === 'recent' ? a.historical.recentCycleRate : a.historical.cycleRate
    const bRate = historicalCycleScope === 'recent' ? b.historical.recentCycleRate : b.historical.cycleRate
    if (aRate === null && bRate === null) return 0
    if (aRate === null) return 1
    if (bRate === null) return -1
    return bRate - aRate
  })
  const bestStrategy = performanceRanking.find(item =>
    (historicalCycleScope === 'recent' ? item.historical.recentCycleRate : item.historical.cycleRate) !== null &&
    (historicalCycleScope === 'recent' ? item.historical.recentCycles : item.historical.cycles) > 0
  )
  const stateLabel =
    trade?.mode === 'running'
      ? 'Em execução'
      : trade?.mode === 'stopping'
        ? 'Parando'
        : trade?.mode === 'review'
          ? 'Em revisão'
          : 'Bot parado'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canStart) onStart(settings)
  }

  return (
    <section className="panel bot-panel" aria-labelledby="bot-heading">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="icon-box">
            <Settings2 size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 id="bot-heading">{manual ? 'Operação manual' : 'Configuração do bot'}</h2>
            <p>{symbol} · Duração de 1 tick</p>
          </div>
        </div>
        <span
          className={`bot-status ${trade?.mode === 'running' ? 'is-live' : ''}`}
          role="status"
        >
          <span className="status-dot" />
          {stateLabel}
        </span>
      </header>

      <form onSubmit={submit} noValidate>
        <fieldset className="strategy" disabled={locked}>
          <legend>Estratégia do motor</legend>
          <div className="segmented">
            {(manual
              ? ([['DIGITEVEN', 'Par'], ['DIGITODD', 'Ímpar']] as const)
              : ([['AUTO', 'Automático'], ['CALL', 'CALL'], ['PUT', 'PUT'], ['DIGITEVEN', 'Par'], ['DIGITODD', 'Ímpar']] as const)
            ).map(([value, label]) => (
              <label className="segment" key={value}>
                <input
                  type="radio"
                  name="strategy"
                  checked={type === value}
                  onChange={() => setType(value)}
                />
                <span>
                  <span className="segment-dot" />
                  {label}
                </span>
              </label>
            ))}
          </div>
          <p className="field-hint">
            {manual
              ? 'Escolhe Par ou Ímpar. Cada entrada será enviada apenas após clicares em Iniciar; os limites de stake, perdas, take profit e stop loss continuam ativos.'
              : 'Automático usa exclusivamente as regras ativas na página Estratégias. Se todas estiverem desativadas, o robô aguarda e não abre operações.'}
          </p>
        </fieldset>
        {!manual && type === 'AUTO' && (
          <fieldset className="strategy" disabled={locked}>
            <legend>Fonte do sinal do Robô</legend>
            <label className="field">
              <span>Estratégia que fornece o sinal</span>
              <select value={strategyId} onChange={event => setStrategyId(event.target.value as typeof strategyId)}>
                <option value="hybrid-ai">Análise IA Híbrida</option>
                <option value="original">Estratégia Original</option>
                <option value="technical-pro">Análise Técnica PRO</option>
                <option value="transition-parity">Transição Par/Ímpar</option>
                <option value="total-confluence">Confluência Total</option>
                <option value="digit-pattern">Padrão de Dígitos</option>
              </select>
            </label>
            <p className="field-hint">O Robô apenas recebe o sinal desta estratégia. Sem sinal confirmado, não compra contratos.</p>
          </fieldset>
        )}
        {!manual && (
          <section className="strategy-performance" aria-label="Avaliação virtual e assertividade das estratégias">
            <div className="performance-heading">
              <div>
                <strong>Avaliação contínua das estratégias</strong>
                <small>Robô virtual independente · simulação histórica por ciclos e G0–G6 · sem compras nem uso da tua stake</small>
              </div>
            </div>
            <div className="performance-heading">
              <div className="performance-switch" role="group" aria-label="Janela de ticks históricos">
                <button type="button" className={historicalTickWindow === 100 ? 'is-active' : ''} onClick={() => setHistoricalTickWindow(100)}>100 ticks</button>
                <button type="button" className={historicalTickWindow === 200 ? 'is-active' : ''} onClick={() => setHistoricalTickWindow(200)}>200 ticks</button>
              </div>
              <div className="performance-switch" role="group" aria-label="Ciclos virtuais apresentados">
                <button type="button" className={historicalCycleScope === 'recent' ? 'is-active' : ''} onClick={() => setHistoricalCycleScope('recent')}>Últ. 100 ciclos</button>
                <button type="button" className={historicalCycleScope === 'all' ? 'is-active' : ''} onClick={() => setHistoricalCycleScope('all')}>Todos guardados</button>
              </div>
            </div>
            {bestStrategy && (
              <div className="performance-best">
                <span className="performance-best-label">Melhor assertividade histórica por ciclos</span>
                <strong>{bestStrategy.label}</strong>
                <b>{(historicalCycleScope === 'recent' ? bestStrategy.historical.recentCycleRate : bestStrategy.historical.cycleRate)?.toFixed(1).replace('.', ',')}%</b>
                <small>{historicalCycleScope === 'recent' ? bestStrategy.historical.recentCycleWins : bestStrategy.historical.cycleWins}/{historicalCycleScope === 'recent' ? bestStrategy.historical.recentCycles : bestStrategy.historical.cycles} ciclos virtuais concluídos · {bestStrategy.historical.ticks} ticks analisados</small>
              </div>
            )}
            <div className="performance-scroll">
              <table className="performance-table">
                <thead>
                  <tr>
                    <th>Estratégia</th>
                    <th>Ticks</th>
                    <th>Ciclos virtuais</th>
                    <th>Assertividade virtual</th>
                    {Array.from({ length: 7 }, (_, level) => <th key={level}>G{level}</th>)}
                    <th>Real</th>
                    <th>Ciclos reais</th>
                    <th>Escolher</th>
                  </tr>
                </thead>
                <tbody>
                  {performanceRanking.map(({ id, label, samples, rate, historical }) => {
                    const historicalLevels = historicalCycleScope === 'recent' ? historical.recentLevels : historical.levels
                    const isBest = bestStrategy?.id === id
                    return (
                      <tr key={id} className={id === strategyId ? 'is-current' : ''}>
                        <th scope="row">
                          <span>{label}</span>
                          {isBest && <small className="performance-top-tag">Melhor histórico</small>}
                        </th>
                        <td><strong>{historical.ticks || '—'}</strong></td>
                        <td><strong>{historicalCycleScope === 'recent' ? historical.recentCycles : historical.cycles}</strong></td>
                        <td>
                          <strong>{(historicalCycleScope === 'recent' ? historical.recentCycleRate : historical.cycleRate) === null ? '—' : `${(historicalCycleScope === 'recent' ? historical.recentCycleRate : historical.cycleRate)!.toFixed(1).replace('.', ',')}%`}</strong>
                          <small>{historicalCycleScope === 'recent' ? historical.recentCycleWins : historical.cycleWins} ciclos ganhos</small>
                        </td>
                        {historicalLevels.map((level, index) => (
                          <td key={index} title={`G${index}: ${level.wins} ciclos ganhos em ${level.samples} elegíveis`}>
                            <strong>{level.rate === null ? '—' : `${level.rate.toFixed(1).replace('.', ',')}%`}</strong>
                            <small>n={level.samples}</small>
                          </td>
                        ))}
                        <td><strong>{rate === null ? '—' : `${rate.toFixed(1).replace('.', ',')}%`}</strong></td>
                        <td><small>n={samples}</small></td>
                        <td>
                          <button type="button" className="performance-select" disabled={locked} aria-pressed={id === strategyId} onClick={() => setStrategyId(id)}>
                            {id === strategyId ? 'Selecionada' : 'Selecionar'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="performance-note">O avaliador virtual acompanha o mercado mesmo com o robô real desligado. Cada estratégia recebe os ticks históricos pela ordem, gera sinais sem consultar o futuro e simula ciclos até G6. A percentagem principal é a proporção de ciclos virtuais concluídos com recuperação; G0–G6 mostram em que nível cada ciclo terminou. A janela pode usar 100 ou 200 ticks e a vista pode limitar-se aos últimos 100 ciclos virtuais. O registo virtual fica guardado neste dispositivo, separado dos resultados reais (até 1.000 ciclos por estratégia e janela). A Análise IA Híbrida só apresenta avaliação quando existirem sinais históricos próprios confirmados. Ciclos ainda incompletos no fim da janela não entram na percentagem.</p>
          </section>
        )}
        <fieldset
          className="settings-fields"
          disabled={locked}
          aria-label="Valores e limites"
        >
          <Field
            id="initial"
            label="Stake inicial"
            value={initial}
            set={setInitial}
            suffix={account?.currency}
            error={activeField === 'initial' ? '' : errors.initial}
            onFocus={setActiveField}
          />
          <Field
            id="multiplier"
            label="Multiplicador"
            value={multiplier}
            set={setMultiplier}
            suffix="×"
            error={activeField === 'multiplier' ? '' : errors.multiplier}
            onFocus={setActiveField}
          />
          <Field
            id="steps"
            label="Máximo de passos"
            value={maxSteps}
            set={setMaxSteps}
            suffix="máx. 7"
            integer
            wide
            error={activeField === 'steps' ? '' : errors.steps}
            onFocus={setActiveField}
          />
          <Field
            id="maxStake"
            label="Stake máxima"
            value={maxStake}
            set={setMaxStake}
            suffix={account?.currency}
            error={activeField === 'maxStake' ? '' : errors.maxStake}
            onFocus={setActiveField}
          />
          <Field
            id="maxLosses"
            label="Máx. perdas seguidas"
            value={maxLosses}
            set={setMaxLosses}
            suffix="máx. 10"
            integer
            error={activeField === 'maxLosses' ? '' : errors.maxLosses}
            onFocus={setActiveField}
          />
          <Field
            id="target"
            label="Take profit"
            value={target}
            set={setTarget}
            suffix={account?.currency ?? 'Valor'}
            required
            error={activeField === 'target' ? '' : errors.target}
            onFocus={setActiveField}
          />
          <Field
            id="limit"
            label="Stop loss"
            value={limit}
            set={setLimit}
            suffix={account?.currency ?? 'Valor'}
            required
            error={activeField === 'limit' ? '' : errors.limit}
            onFocus={setActiveField}
          />
        </fieldset>
        <p className="bot-note">
          Proteções ativas: stake máxima {money(settings.maxStake, account?.currency)}{' '}
          {account?.currency ?? 'USD'} · perdas consecutivas{' '}
          {trade?.lossStreak ?? 0}/{settings.maxLosses}
        </p>
        {trade?.error && <Alert>{trade.error}</Alert>}
        {trade?.notice && (
          <p className="bot-note" role="status">
            {trade.notice}
          </p>
        )}
        {trade?.mode === 'review' ? (
          <button
            className="button button-outline bot-action"
            type="button"
            onClick={onReview}
          >
            Já conferi na Deriv <ArrowRight size={16} aria-hidden="true" />
          </button>
        ) : busy ? (
          <button
            className="button button-stop bot-action"
            type="button"
            onClick={onStop}
            disabled={trade?.mode === 'stopping'}
          >
            <Square size={15} fill="currentColor" aria-hidden="true" />{' '}
            {trade?.mode === 'stopping' ? 'Aguardando contrato…' : 'Parar'}
          </button>
        ) : (
          <button
            className="button button-primary bot-action"
            type="submit"
            disabled={!canStart}
          >
            <Play size={16} fill="currentColor" aria-hidden="true" /> {manual ? 'Executar entrada' : 'Iniciar bot'}
          </button>
        )}
        {!busy && trade?.mode !== 'review' && (
          <p className="start-help">
            {!account
              ? 'Conecte sua conta Deriv para iniciar.'
              : !target || !limit
                ? 'Preencha o take profit e o stop loss para iniciar.'
                : ' '}
          </p>
        )}
      </form>
    </section>
  )
}

function Field({
  id,
  label,
  value,
  set,
  suffix,
  error,
  onFocus,
  integer,
  wide,
  required,
}: {
  id: string
  label: string
  value: string
  set: (value: string) => void
  suffix?: string
  error: string
  onFocus: (id: string | null) => void
  integer?: boolean
  wide?: boolean
  required?: boolean
}) {
  return (
    <div className={`field ${wide ? 'field-wide' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required && (
          <span className="required-mark" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div className="input-wrap">
        <input
          id={id}
          inputMode={integer ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={value}
          placeholder={required ? '0,00' : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          required={required}
          onFocus={() => onFocus(id)}
          onBlur={() => onFocus(null)}
          onChange={(event) => set(event.target.value)}
        />
        {suffix && <span>{suffix}</span>}
      </div>
      {error && (
        <small id={`${id}-error`} className="field-error">
          {error}
        </small>
      )}
    </div>
  )
}

function TradeHistory({
  trade,
  currency,
}: {
  trade: TradingState | null
  currency?: string
}) {
  const rows = trade?.trades ?? []
  return (
    <section
      id="historico"
      className="panel history-panel"
      aria-labelledby="history-heading"
    >
      <header className="panel-heading">
        <div className="panel-title">
          <span className="icon-box">
            <History size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 id="history-heading">Histórico de operações</h2>
            <p>Contratos encerrados nesta sessão</p>
          </div>
        </div>
        <span className="instrument">
          {rows.length} {rows.length === 1 ? 'operação' : 'operações'}
        </span>
      </header>
      <div className="trade-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Hora</th>
              <th scope="col">Tipo</th>
              <th scope="col">Stake {currency && `(${currency})`}</th>
              <th scope="col">Resultado {currency && `(${currency})`}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={4}>
                  <div className="history-empty">
                    <History size={22} aria-hidden="true" />
                    <p>Nenhuma operação nesta sessão</p>
                  </div>
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.time).toLocaleTimeString('pt-BR')}</td>
                <td>
                  {{
                    CALL: 'CALL',
                    PUT: 'PUT',
                    DIGITEVEN: 'Par',
                    DIGITODD: 'Ímpar',
                  }[row.type]}
                </td>
                <td>{money(row.stake, currency)}</td>
                <td
                  className={
                    row.profit > 0
                      ? 'positive'
                      : row.profit < 0
                        ? 'negative'
                        : undefined
                  }
                >
                  {row.profit > 0 && (
                    <ArrowUpRight size={14} aria-hidden="true" />
                  )}
                  {row.profit < 0 && (
                    <ArrowDownRight size={14} aria-hidden="true" />
                  )}
                  {money(row.profit, currency, true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

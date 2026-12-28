import { BrandMark } from '../components/brand-mark'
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
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { MarketPanel, MarketStatus } from '../components/market-panel'
import {
  DerivHttpError,
  clearSession,
  createDemoAccount,
  createRealAccount,
  getAccounts,
  restoreSession,
  signIn,
  type Account,
  VOLATILITY_MARKETS,
  type VolatilitySymbol,
} from '../lib/deriv'
import {
  TradingSession,
  currencyDecimals,
  type Settings,
  type TradingState,
} from '../lib/trading'
import { useMarket } from '../lib/use-market'
import { analyzeMarket } from '../lib/ai-analysis'
import { readDefaultMarket, saveDefaultMarket } from '../lib/app-preferences'
import { readRiskSettings, saveRiskSettings } from '../lib/risk-settings'
import { readStrategies, readStrategyPerformance, readRecoveryMode, saveStrategies, type ParityStrategy } from '../lib/strategy-config'
import { backtestStrategies } from '../lib/strategy-backtest'
import { analyzeConfluence, readConfluenceMode } from '../lib/confluence-strategy'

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

export function Dashboard() {
  const [selectedSymbol, setSelectedSymbol] = useState<VolatilitySymbol>(() => readDefaultMarket())
  const [minimumConfluence, setMinimumConfluence] = useState<4 | 5 | 6>(() => {
    try { const value = Number(localStorage.getItem('go-trade-v2.confluence-minimum') || 4); return value === 5 || value === 6 ? value : 4 } catch { return 4 }
  })
  const market = useMarket(selectedSymbol)
  const confluenceAnalysis = useMemo(() => analyzeConfluence(market.ticks), [market.ticks])
  const aiAnalysis = analyzeMarket(market.ticks)
  const [activeMode, setActiveMode] = useState<'manual' | 'robot' | 'ai'>('robot')
  const [aiExecutionAuthorized, setAiExecutionAuthorized] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [checkingLogin, setCheckingLogin] = useState(true)
  const [authError, setAuthError] = useState('')
  const [accountError, setAccountError] = useState('')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [account, setAccount] = useState<Account | null>(null)
  const [accountsLoading, setAccountsLoading] = useState(false)
  const [accountRetry, setAccountRetry] = useState(0)
  const [realAccountCreating, setRealAccountCreating] = useState(false)
  const [trade, setTrade] = useState<TradingState | null>(null)
  const session = useRef<TradingSession | null>(null)
  const login = useRef<ReturnType<typeof restoreSession> | null>(null)
  const busy = trade?.mode === 'running' || trade?.mode === 'stopping'

  useEffect(() => {
    if (market.historyReady && market.status === 'live') session.current?.updateConfluenceSignal(confluenceAnalysis, readConfluenceMode(), minimumConfluence)
  }, [confluenceAnalysis, market.historyReady, market.status, minimumConfluence])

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
    const connection = new TradingSession(account, token, setTrade, selectedSymbol)
    session.current = connection
    return () => {
      connection.dispose()
      session.current = null
    }
  }, [account, token, selectedSymbol])

  useEffect(() => {
    setAiExecutionAuthorized(false)
  }, [account?.account_id, selectedSymbol])

  useEffect(() => {
    if (activeMode !== 'ai') setAiExecutionAuthorized(false)
  }, [activeMode])

  useEffect(() => {
    const latestTick = market.ticks.at(-1)
    if (latestTick) session.current?.updateAiSignal(aiAnalysis.bias, latestTick.epoch)
  }, [aiAnalysis.bias, market.ticks])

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
    session.current?.dispose()
    clearSession()
    setToken(null)
    setAccount(null)
    setAccounts([])
    setTrade(null)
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
        <div className="shell header-row">
          <a className="brand" href="#painel" aria-label="Go Trade, painel">
<span className="brand-icon"><BrandMark /></span>
            <span>
              Go<span className="brand-accent"> Trade</span>
            </span>
            <small className="brand-robot-name">Camila</small>
          </a>
          <nav aria-label="Navegação principal">
            <a className="nav-current" href="/#painel"><LayoutDashboard size={15} aria-hidden="true" /> Painel</a>
            <a href="/negociar">Negociar</a>
            <a href="/estrategias">Estratégias</a>
            <a href="/risco">Gestão de risco</a>
            <a href="/historico"><History size={16} aria-hidden="true" /> Histórico</a>
            <a href="/configuracoes"><Settings2 size={15} aria-hidden="true" /> Configurações</a>
          </nav>
          {token ? (
            <button
              className="button button-outline auth-button"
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
                    disabled={busy || trade?.mode === 'review' || accountsLoading || accounts.length === 0}
                    onChange={(event) => {
                      session.current?.dispose()
                      setTrade(null)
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
        {token && (
          <section className="account-row panel" aria-label="Mercado de volatilidade">
            <div className="account-field">
              <span className="metric-icon"><Activity size={18} aria-hidden="true" /></span>
              <div>
                <label htmlFor="volatility-market">Índice de volatilidade</label>
                <div className="select-wrap">
                  <select
                    id="volatility-market"
                    value={selectedSymbol}
                    disabled={busy || trade?.mode === 'review'}
                    onChange={(event) => {
                      const next = event.target.value as VolatilitySymbol
                      if (VOLATILITY_MARKETS.some((item) => item.symbol === next)) {
                        setTrade(null)
                        setSelectedSymbol(next)
                         saveDefaultMarket(next)
                      }
                    }}
                  >
                    {VOLATILITY_MARKETS.map((item) => (
                      <option key={item.symbol} value={item.symbol}>{item.label} · {item.symbol}</option>
                    ))}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </div>
              </div>
            </div>
            <span className="field-hint">A alteração atualiza as cotações, o gráfico e o mercado usado nas próximas propostas. Só é possível mudar com a sessão parada.</span>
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
            description="Ciclo contínuo de 3 entradas"
          />
        </section>

        <StrategyPerformancePanel ticks={market.ticks} />

        <div id="negociar" className="workspace">
          <MarketPanel ticks={market.ticks} symbol={selectedSymbol} />
          {activeMode === 'robot' ? (
            <BotPanel
              symbol={selectedSymbol}
              account={account}
              accountType={account?.account_type ?? 'demo'}
              trade={trade}
              busy={busy}
              confluenceReady={market.historyReady && market.status === 'live'}
              confluenceAnalysis={confluenceAnalysis}
              minimumConfluence={minimumConfluence}
              onMinimumConfluenceChange={(value) => { setMinimumConfluence(value); try { localStorage.setItem('go-trade-v2.confluence-minimum', String(value)) } catch { /* best effort */ } }}
              onStart={(settings) => { session.current?.start(settings); if (market.historyReady && market.status === 'live') session.current?.updateConfluenceSignal(confluenceAnalysis, readConfluenceMode(), minimumConfluence) }}
              onStop={() => session.current?.stop()}
              onReview={() => session.current?.acknowledgeReview()}
            />
          ) : activeMode === 'manual' ? (
            <ManualPanel
              symbol={selectedSymbol}
              account={account}
              trade={trade}
              busy={busy}
              onStart={(settings, type) => session.current?.startManual(settings, type)}
              onStop={() => session.current?.stop()}
              onReview={() => session.current?.acknowledgeReview()}
            />
          ) : (
            <section className="panel mode-placeholder ai-analysis-panel" aria-live="polite">
              <div className="panel-heading">
                <div>
                  <span className="mode-kicker">GO TRADE V2 / 03</span>
                  <h2>Inteligência Artificial Híbrida</h2>
                  <p>Análise em tempo real de {selectedSymbol}, com base nas cotações recebidas da Deriv.</p>
                </div>
                <span className={market.status === 'live' ? 'market-status is-live' : 'market-status'}>
                  <span className="status-dot" />
                  {market.status === 'live' ? 'Dados ao vivo' : market.status === 'retrying' ? 'A reconectar' : 'A recolher dados'}
                </span>
              </div>

              <div className="metrics ai-analysis-metrics">
                <Metric icon={Activity} label="Tendência" value={aiAnalysis.regime === 'alta' ? 'Alta' : aiAnalysis.regime === 'baixa' ? 'Baixa' : aiAnalysis.regime === 'lateral' ? 'Lateral' : 'A aguardar'} description="EMA 9 comparada com EMA 21" />
                <Metric icon={ChartNoAxesColumnIncreasing} label="RSI 14" value={aiAnalysis.rsi === null ? '—' : aiAnalysis.rsi.toFixed(1)} description="Indicador de momentum (0–100)" />
                <Metric icon={Layers} label="Confluência" value={`${aiAnalysis.confluence}/3`} description="Leituras técnicas alinhadas" />
                <Metric icon={Activity} label="Volatilidade" value={aiAnalysis.volatility === 'indisponível' ? '—' : aiAnalysis.volatility === 'elevada' ? 'Elevada' : aiAnalysis.volatility === 'moderada' ? 'Moderada' : 'Baixa'} description="Amplitude média dos últimos ticks" />
              </div>

              <div className="mode-status">
                <span className="status-dot" />
                {aiAnalysis.bias === 'AGUARDAR' ? 'RECOMENDAÇÃO: AGUARDAR' : `SINAL TÉCNICO: ${aiAnalysis.bias}`}
                <span>·</span>
                {market.ticks.length} cotações disponíveis
              </div>

              <div className="ai-analysis-details">
                <h3>Porque foi gerada esta leitura?</h3>
                <ul>
                  {aiAnalysis.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
                <h3>Comparação dos indicadores</h3>
                <div className="ai-analysis-indicators">
                  {aiAnalysis.strategies.map((item) => (
                    <div className="ai-analysis-indicator" key={item.name}>
                      <span>{item.name}</span>
                      <strong>{item.reading}</strong>
                      <small>{item.aligned === null ? 'Dados insuficientes' : item.aligned ? 'Alinhado com a leitura' : 'Sem confirmação'}</small>
                    </div>
                  ))}
                </div>
              </div>

              <p className="field-hint">A análise não representa probabilidade de lucro. A IA só poderá enviar ordens CALL/PUT depois de ativares a autorização abaixo e confirmares a operação. Cada sessão continua sujeita ao take profit, stop loss, stake máxima e limite de perdas.</p>
              <label className="ai-execution-authorization">
                <input type="checkbox" checked={aiExecutionAuthorized} disabled={busy || trade?.mode === 'review'} onChange={(event) => setAiExecutionAuthorized(event.target.checked)} />
                <span><strong>Autorizo a execução automática pela IA nesta sessão.</strong><small>Compreendo que a IA poderá enviar operações na conta selecionada. A autorização é cancelada ao mudar de conta ou mercado.</small></span>
              </label>
              <BotPanel
                symbol={selectedSymbol}
                account={account}
                accountType={account?.account_type ?? 'demo'}
                trade={trade}
                busy={busy}
                aiMode
                aiAuthorized={aiExecutionAuthorized}
                onStart={(settings) => {
                  if (!aiExecutionAuthorized || !account) return
                  const accountLabel = account.account_type === 'real' ? 'CONTA REAL — dinheiro real em risco' : 'conta DEMO'
                  const approved = window.confirm(`Confirmas a execução automática da IA na ${accountLabel}? Stake inicial: ${settings.initial} ${account.currency}; stake máxima: ${settings.maxStake} ${account.currency}; multiplicador: ${settings.multiplier}; níveis: ${settings.maxSteps}; máximo de perdas consecutivas: ${settings.maxLosses}; take profit: ${settings.target}; stop loss: ${settings.limit}. A IA só entra com sinal técnico CALL/PUT novo e os limites de risco continuam ativos.`)
                  if (approved) session.current?.startAI(settings)
                }}
                onStop={() => session.current?.stop()}
                onReview={() => session.current?.acknowledgeReview()}
              />
              <button type="button" className="button button-outline mode-return" onClick={() => setActiveMode('robot')}>Voltar ao robô</button>
            </section>
          )}
        </div>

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

function StrategyPerformancePanel({ ticks }: { ticks: Parameters<typeof backtestStrategies>[0] }) {
  const strategies = readStrategies()
  const martingaleLevels = Number.parseInt(readRiskSettings().maxSteps, 10) || 3
  const results = backtestStrategies(ticks, strategies, martingaleLevels)
  return (
    <section className="panel dashboard-strategy-performance" aria-labelledby="dashboard-strategy-heading">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="icon-box"><ChartNoAxesColumnIncreasing size={18} aria-hidden="true" /></span>
          <div>
            <h2 id="dashboard-strategy-heading">Desempenho das estratégias</h2>
            <p>Simulação histórica com ciclo Martingale de {martingaleLevels} nível(is)</p>
          </div>
        </div>
        <span className="instrument">BACKTEST · CICLOS MARTINGALE</span>
      </header>
      <div className="dashboard-strategy-grid">
        {strategies.map((strategy) => {
          const result = results.find((item) => item.strategyId === strategy.id)
          return (
            <article className="dashboard-strategy-card" key={strategy.id}>
              <div className="dashboard-strategy-title">
                <strong>{strategy.name}</strong>
                <span className={strategy.enabled ? 'strategy-active-label' : 'strategy-inactive-label'}>{strategy.enabled ? 'Ativa' : 'Pausada'}</span>
              </div>
              <p className="dashboard-strategy-accuracy">{result?.accuracy === null || result?.accuracy === undefined ? '—' : result.accuracy.toFixed(1) + '%'}</p>
              <div className="dashboard-strategy-stats">
                <span><strong>{result?.cycles ?? 0}</strong> ciclos avaliados</span>
                <span><strong>{result?.wins ?? 0}</strong> ciclos com acerto</span>
                <span><strong>{result?.losses ?? 0}</strong> ciclos perdidos</span>
              </div>
              <div className="dashboard-strategy-track" aria-label={result?.operations ? result.accuracy!.toFixed(1) + '% de acerto' : 'Sem sinais avaliados'}>
                <span style={{ width: (result?.accuracy ?? 0) + '%' }} />
              </div>
            </article>
          )
        })}
      </div>
      <p className="dashboard-strategy-disclaimer">Assertividade = ciclos em que pelo menos uma entrada acertou ÷ ciclos completos avaliados. Um ciclo só conta como perda quando todas as entradas dos níveis escolhidos falham. A análise considera até 100 ciclos completos; ciclos incompletos são excluídos. É uma simulação, não lucro real nem garantia de resultados.</p>
    </section>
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
  symbol,
  account,
  accountType,
  trade,
  busy,
  onStart,
  onStop,
  onReview,
  aiMode = false,
  aiAuthorized = false,
  confluenceReady = false,
  confluenceAnalysis,
  minimumConfluence = 4,
  onMinimumConfluenceChange,
}: {
  symbol: VolatilitySymbol
  account: Account | null
  accountType: 'demo' | 'real'
  trade: TradingState | null
  busy: boolean
  onStart: (settings: Settings) => void
  onStop: () => void
  onReview: () => void
  aiMode?: boolean
  aiAuthorized?: boolean
  confluenceReady?: boolean
  confluenceAnalysis?: import('../lib/confluence-strategy').ConfluenceAnalysis
  minimumConfluence?: 4 | 5 | 6
  onMinimumConfluenceChange?: (value: 4 | 5 | 6) => void
}) {
  const locked = busy || trade?.mode === 'review'
  const [savedRisk] = useState(() => readRiskSettings())
  const [initial, setInitial] = useState(savedRisk.initial)
  const [maxSteps, setMaxSteps] = useState(savedRisk.maxSteps)
  const multiplier = savedRisk.multiplier
  const maxStake = savedRisk.maxStake
  const maxLosses = savedRisk.maxLosses
  const [target, setTarget] = useState(savedRisk.target)
  const [limit, setLimit] = useState(savedRisk.limit)
  const [activeField, setActiveField] = useState<string | null>(null)
  const [strategies, setStrategies] = useState<ParityStrategy[]>(() => readStrategies())
  const enabledStrategies = strategies.filter((strategy) => strategy.enabled)
  useEffect(() => {
    saveRiskSettings({ ...savedRisk, initial, multiplier, maxSteps, maxStake, maxLosses, target, limit })
  }, [initial, multiplier, maxSteps, maxStake, maxLosses, target, limit])
  const settings = {
    initial: parseNumber(initial),
    multiplier: parseNumber(multiplier),
    maxSteps: Number.parseInt(maxSteps, 10),
    maxStake: parseNumber(maxStake),
    maxLosses: Number.parseInt(maxLosses, 10),
    target: parseNumber(target),
    limit: parseNumber(limit),
    type: 'AUTO' as const,
    strategies: enabledStrategies,
    recoveryMode: readRecoveryMode(),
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
    maxSteps:
      !/^\d+$/.test(maxSteps) || settings.maxSteps < 1 || settings.maxSteps > 100
        ? 'Escolha um número inteiro de níveis entre 1 e 100.'
        : '',
    multiplier: !Number.isFinite(settings.multiplier) || settings.multiplier < 1 || settings.multiplier > 10 ? 'O multiplicador deve estar entre 1 e 10.' : '',
    maxStake: !allowedMoney(settings.maxStake) || settings.maxStake < settings.initial ? 'A stake máxima deve ser válida e igual ou superior à stake inicial.' : '',
    maxLosses: !/^\d+$/.test(maxLosses) || settings.maxLosses < 1 || settings.maxLosses > 100 ? 'Escolha um limite de perdas consecutivas entre 1 e 100.' : '',
    target:
      target !== '' && !allowedMoney(settings.target)
        ? 'Informe uma meta positiva com precisão válida para a moeda.'
        : '',
    limit:
      limit !== '' && !allowedMoney(settings.limit)
        ? 'Informe um limite positivo com precisão válida para a moeda.'
        : '',
  }
  const confluenceSelected = enabledStrategies.some((strategy) => strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h')
  const hasSequenceStrategy = enabledStrategies.some((strategy) => strategy.kind !== 'confluence' && strategy.id !== 'confluence-2h-8h')
  const canStart =
    (!confluenceSelected || (hasSequenceStrategy && accountType === 'demo')) &&
    trade?.connection === 'ready' &&
    trade.mode === 'idle' &&
    (aiMode || accountType === 'demo') &&
    (aiMode ? aiAuthorized : enabledStrategies.length > 0) &&
    target.trim() !== '' &&
    limit.trim() !== '' &&
    !Object.values(errors).some(Boolean)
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
            <h2 id="bot-heading">{aiMode ? "Configuração de execução IA" : "Configuração do bot"}</h2>
            <p>{symbol} · {aiMode ? "CALL/PUT por sinal técnico" : "Duração de 1 tick"}</p>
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
        {!aiMode && <fieldset className="strategy strategy-selector" disabled={locked}>
          <legend>Estratégias ativas no robô</legend>
          <p className="field-hint">Escolhe uma estratégia isolada ou combina várias. O robô só executa as regras selecionadas.</p>
          <div className="strategy-select-list">
            {strategies.map((strategy) => {
              const performance = readStrategyPerformance(accountType, strategy.id)
              return (
                <label className="strategy-select-item" key={strategy.id}>
                  <input
                    type="checkbox"
                    checked={strategy.enabled}
                    onChange={(event) => {
                      const next = strategies.map((item) => item.id === strategy.id ? { ...item, enabled: event.target.checked } : item)
                      setStrategies(next)
                      saveStrategies(next)
                    }}
                  />
                  <span className="strategy-select-copy">
                    <strong>{strategy.name}</strong>
                    <small>{performance.accuracy === null ? 'Sem dados' : `${performance.accuracy.toFixed(1)}% de assertividade`} · {performance.completed} operações · {accountType === 'demo' ? 'DEMO' : 'REAL'}</small>
                  </span>
                </label>
              )
            })}
          </div>
          <p className="field-hint">{enabledStrategies.length} estratégia(s) selecionada(s). Resultados por estratégia, calculados a partir de operações concluídas.</p>
          {confluenceSelected && <div className="field-hint" style={{ display: 'grid', gap: '8px' }}>
            <label htmlFor="confluence-minimum"><strong>Força mínima da confluência (2h–8h)</strong></label>
            <select id="confluence-minimum" value={minimumConfluence} disabled={locked} onChange={(event) => onMinimumConfluenceChange?.(Number(event.target.value) as 4 | 5 | 6)}>
              <option value={4}>4/6 — padrão (mais oportunidades)</option>
              <option value={5}>5/6 — forte</option>
              <option value={6}>6/6 — máxima</option>
            </select>
            <span>Confluência atual: {confluenceAnalysis?.digitAgreement ?? 0}/6{confluenceAnalysis?.dominantDigit !== null && confluenceAnalysis?.dominantDigit !== undefined ? ` no dígito ${confluenceAnalysis.dominantDigit}` : ''}. {confluenceAnalysis && confluenceAnalysis.digitAgreement >= minimumConfluence ? 'Força mínima atingida; a entrada também exige uma sequência ativa na mesma direção.' : `Aguardar pelo menos ${minimumConfluence}/6.`}</span>
          </div>}
          {confluenceSelected && <p className="field-hint">Confluência 2h-8h: filtro adicional, disponível em DEMO. Usa a força mínima selecionada e exige uma estratégia de sequência PAR/ÍMPAR ativa.</p>}
          {!aiMode && accountType !== 'demo' && <Alert>O robô automático está limitado à conta DEMO durante a fase de testes. Selecione Demonstração para iniciar; nenhuma ordem será enviada nesta conta REAL.</Alert>}
          {confluenceSelected && !hasSequenceStrategy && <Alert>Ative pelo menos uma estratégia de sequência PAR/ÍMPAR. A confluência não gera entradas sozinha.</Alert>}
          {(errors.multiplier || errors.maxStake || errors.maxLosses) && <Alert>{errors.multiplier || errors.maxStake || errors.maxLosses}</Alert>}
          {confluenceSelected && accountType !== 'demo' && <Alert>A Confluência 2h-8h está disponível apenas em DEMO. Selecione a conta de demonstração para testar.</Alert>}
          {confluenceSelected && accountType === 'demo' && !confluenceReady && <p className="field-hint">Podes iniciar o robô. A Camila está a carregar as últimas 8 horas e só aceitará entradas da Confluência quando os dados estiverem completos e válidos.</p>}
          <a className="strategy-builder-link" href="/estrategias">Criar ou gerir estratégias <ArrowRight size={14} aria-hidden="true" /></a>
        </fieldset>}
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
            id="max-steps"
            label="Níveis do Martingale"
            value={maxSteps}
            set={setMaxSteps}
            error={activeField === 'maxSteps' ? '' : errors.maxSteps}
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
          Ciclo de {settings.maxSteps} nível(is): só avança após uma perda. Uma vitória em qualquer nível ou uma perda no último nível reinicia o ciclo na stake inicial. O multiplicador entre níveis é {settings.multiplier}. O saldo disponível e os limites de Stop Loss e Take Profit continuam ativos.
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
            <Play size={16} fill="currentColor" aria-hidden="true" /> {aiMode ? "Iniciar execução IA" : "Iniciar bot"}
          </button>
        )}
        {!busy && trade?.mode !== 'review' && (
          <p className="start-help">
            {!account
              ? 'Conecte sua conta Deriv para iniciar.'
              : !target || !limit
                ? 'Preencha o take profit e o stop loss para iniciar.'
                : !aiMode && accountType !== 'demo'
                  ? 'O robô automático só pode ser testado numa conta DEMO.'
                  : aiMode && !aiAuthorized
                    ? 'Ative a autorização explícita da IA antes de iniciar.'
                  : !aiMode && enabledStrategies.length === 0
                    ? 'Ative pelo menos uma estratégia para iniciar.'
                    : ' '}
          </p>
        )}
      </form>
    </section>
  )
}


function ManualPanel({
  symbol,
  account,
  trade,
  busy,
  onStart,
  onStop,
  onReview,
}: {
  symbol: VolatilitySymbol
  account: Account | null
  trade: TradingState | null
  busy: boolean
  onStart: (settings: Settings, type: 'DIGITEVEN' | 'DIGITODD') => void
  onStop: () => void
  onReview: () => void
}) {
  const [stake, setStake] = useState('0,35')
  const [target, setTarget] = useState('2,00')
  const [limit, setLimit] = useState('2,00')
  const ready = trade?.connection === 'ready' && trade.mode === 'idle'
  const values = [parseNumber(stake), parseNumber(target), parseNumber(limit)]
  const decimals = currencyDecimals(account?.currency ?? 'USD')
  const validMoney = (value: number) => {
    const units = Math.round(value * 10 ** decimals)
    return value > 0 && Number.isSafeInteger(units) && units / 10 ** decimals === value
  }
  const valid = values.every(validMoney) && values[0] <= (trade?.balance ?? account?.balance ?? 0)
  const settings: Settings = {
    initial: values[0],
    multiplier: 1,
    maxSteps: 1,
    maxStake: values[0],
    maxLosses: 1,
    target: values[1],
    limit: values[2],
    type: 'DIGITEVEN',
  }
  const stateLabel = trade?.mode === 'running' ? 'Em execução' : trade?.mode === 'stopping' ? 'Aguardando contrato' : trade?.mode === 'review' ? 'Em revisão' : 'Pronto para entrada'

  return (
    <section className="panel bot-panel" aria-labelledby="manual-heading">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="icon-box"><Settings2 size={19} aria-hidden="true" /></span>
          <div><h2 id="manual-heading">Operação manual</h2><p>{symbol} · Duração de 1 tick</p></div>
        </div>
        <span className={'bot-status ' + (trade?.mode === 'running' ? 'is-live' : '')} role="status"><span className="status-dot" />{stateLabel}</span>
      </header>
      <div className="settings-fields">
        <Field id="manual-stake" label="Stake por entrada" value={stake} set={setStake} suffix={account?.currency} error="" onFocus={() => undefined} />
        <Field id="manual-target" label="Take profit da sessão" value={target} set={setTarget} suffix={account?.currency} error="" onFocus={() => undefined} />
        <Field id="manual-limit" label="Stop loss da sessão" value={limit} set={setLimit} suffix={account?.currency} error="" onFocus={() => undefined} />
      </div>
      <p className="field-hint">Cada toque envia apenas uma entrada. PAR e ÍMPAR são independentes; não existe repetição automática nem Martingale neste modo.</p>
      <p className="bot-note">Proteção por entrada: stake máxima igual à stake definida. Take profit e stop loss limitam o resultado acumulado da sessão manual.</p>
      {trade?.error && <Alert>{trade.error}</Alert>}
      {trade?.notice && <p className="bot-note" role="status">{trade.notice}</p>}
      {trade?.mode === 'review' ? (
        <button className="button button-outline bot-action" type="button" onClick={onReview}>Já conferi na Deriv <ArrowRight size={16} aria-hidden="true" /></button>
      ) : busy ? (
        <button className="button button-stop bot-action" type="button" onClick={onStop} disabled={trade?.mode === 'stopping'}><Square size={15} fill="currentColor" aria-hidden="true" />{trade?.mode === 'stopping' ? 'Aguardando contrato…' : 'Parar'}</button>
      ) : (
        <div className="manual-actions">
          <button className="button button-primary" type="button" disabled={!ready || !valid || !account} onClick={() => onStart(settings, 'DIGITEVEN')}>Entrar PAR</button>
          <button className="button button-outline" type="button" disabled={!ready || !valid || !account} onClick={() => onStart({...settings, type: 'DIGITODD'}, 'DIGITODD')}>Entrar ÍMPAR</button>
        </div>
      )}
      {!ready && !busy && <p className="start-help">Conecte uma conta Deriv e aguarde a ligação ficar pronta.</p>}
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
                    DIGITMATCH: 'Matches',
                    DIGITDIFF: 'Differs',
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

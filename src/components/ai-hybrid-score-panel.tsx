import { useEffect, useMemo, useRef, useState } from 'react'
import type { Tick, Account } from '../lib/deriv'
import { AI_MIN_EXECUTION_SCORE, analyzeAiScore, aiLastDigit } from '../lib/ai-score'
import { currencyDecimals, type Settings, type TradingState } from '../lib/trading'
import type { AiSignal } from '../lib/ai-execution.ts'
import { readRiskSettings } from '../lib/risk-settings'

type ProjectionRecord = {
  id: string
  epoch: number
  digit: number
  score: number
  parity: 'PAR' | 'ÍMPAR' | 'EQUILIBRADO'
  overUnder: 'OVER' | 'UNDER' | 'EQUILIBRADO'
  outcome: boolean | null
}
const STORAGE_PREFIX = 'go-trade-v2.ai-hybrid-projections.v1.'
const bands = [
  { label: '60–64', min: 60, max: 64 },
  { label: '65–74', min: 65, max: 74 },
  { label: '75–84', min: 75, max: 84 },
  { label: '85–100', min: 85, max: 100 },
]

function readRecords(key: string): ProjectionRecord[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter((row): row is ProjectionRecord =>
      row && typeof row.id === 'string' && Number.isFinite(row.epoch) &&
      Number.isInteger(row.digit) && Number.isFinite(row.score) &&
      (row.outcome === null || typeof row.outcome === 'boolean')
    ) : []
  } catch { return [] }
}

export function AiHybridScorePanel({
  ticks, symbol, status, account, trade, busy, onSignalChange, onStart, onStop, onReview,
}: {
  ticks: Tick[]
  symbol: string
  status: string
  account: Account | null
  trade: TradingState | null
  busy: boolean
  onSignalChange: (signal: AiSignal) => void
  onStart: (settings: Settings) => void
  onStop: () => void
  onReview: () => void
}) {
  const [clock, setClock] = useState(() => Date.now())
  const [analysisTicks, setAnalysisTicks] = useState(ticks)
  const latestTicksRef = useRef(ticks)
  const storageKey = STORAGE_PREFIX + symbol
  const [records, setRecords] = useState<ProjectionRecord[]>(() => readRecords(storageKey))
  const [stake, setStake] = useState('0.35')
  const [target, setTarget] = useState('2.00')
  const [limit, setLimit] = useState('2.00')
  const [maxLosses, setMaxLosses] = useState('3')
  const [multiplier, setMultiplier] = useState(() => readRiskSettings().multiplier)
  const [authorized, setAuthorized] = useState(false)
  useEffect(() => { latestTicksRef.current = ticks }, [ticks])
  useEffect(() => {
    const timer = window.setInterval(() => {
      setAnalysisTicks(latestTicksRef.current)
      setClock(Date.now())
    }, 5_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    setAnalysisTicks(ticks)
  }, [symbol])
  useEffect(() => {
    setRecords(readRecords(storageKey))
  }, [storageKey])

  const analysis = useMemo(() => analyzeAiScore(analysisTicks), [analysisTicks, clock])
  const latestTick = ticks.at(-1)
  useEffect(() => {
    if (status !== 'live' || !analysis.sufficient || !latestTick || !analysis.latestEpoch || !analysis.digits.length) return
    setRecords(current => {
      let next = [...current]
      next = next.map(record => {
        if (record.outcome !== null) return record
        // Evaluate against the first tick strictly after the projection, even
        // when several market ticks arrive between React updates.
        const followingTick = ticks.find(tick => tick.epoch > record.epoch)
        return followingTick
          ? { ...record, outcome: record.digit === aiLastDigit(followingTick) }
          : record
      })
      const best = analysis.digits[0]
      if (best.score >= AI_MIN_EXECUTION_SCORE) {
        const id = `${symbol}:${analysis.latestEpoch}`
        if (!next.some(record => record.id === id)) {
          next.push({
            id, epoch: analysis.latestEpoch, digit: best.digit, score: best.score,
            parity: analysis.parityProjection, overUnder: analysis.overUnderProjection, outcome: null,
          })
        }
      }
      next = next.slice(-2000)
      try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* History remains optional if device storage is full. */ }
      return next
    })
  }, [analysis, latestTick, ticks, status, storageKey, symbol])

  const best = analysis.digits[0]
  const signal = useMemo<AiSignal>(() => status === 'live' && analysis.sufficient && best && best.score >= AI_MIN_EXECUTION_SCORE && analysis.parityProjection !== 'EQUILIBRADO'
    ? { type: analysis.parityProjection === 'PAR' ? 'DIGITEVEN' : 'DIGITODD', epoch: analysis.latestEpoch, symbol }
    : null, [status, analysis, best, symbol])
  const signalCallback = useRef(onSignalChange)
  useEffect(() => { signalCallback.current = onSignalChange }, [onSignalChange])
  useEffect(() => { signalCallback.current(signal) }, [signal])

  const amount = (value: string) => /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.replace(',', '.')) : NaN
  const stakeValue = amount(stake)
  const targetValue = amount(target)
  const limitValue = amount(limit)
  const lossLimit = Number(maxLosses)
  const multiplierValue = amount(multiplier)
  const decimals = currencyDecimals(account?.currency ?? 'USD')
  const validMoney = (value: number) => {
    const units = Math.round(value * 10 ** decimals)
    return Number.isFinite(value) && value > 0 && Number.isSafeInteger(units) && units / 10 ** decimals === value
  }
  const balance = trade?.balance ?? account?.balance ?? 0
  const recoveryMaxStake = Math.round(stakeValue * multiplierValue ** 2 * 10 ** decimals) / 10 ** decimals
  const validRisk = validMoney(stakeValue) && stakeValue <= balance &&
    Number.isFinite(multiplierValue) && multiplierValue >= 1 && multiplierValue <= 10 &&
    validMoney(recoveryMaxStake) && recoveryMaxStake <= balance &&
    validMoney(targetValue) && validMoney(limitValue) &&
    /^\d+$/.test(maxLosses) && Number.isInteger(lossLimit) && lossLimit >= 1 && lossLimit <= 20
  const readyToExecute = account?.account_type === 'demo' && trade?.connection === 'ready' &&
    trade.mode === 'idle' && status === 'live' && analysis.sufficient && analysis.parityProjection !== 'EQUILIBRADO' && Boolean(best && best.score >= AI_MIN_EXECUTION_SCORE)
  const canStart = readyToExecute && validRisk && authorized && !busy
  const executionSettings: Settings = {
    initial: stakeValue,
    multiplier: multiplierValue,
    maxSteps: 3,
    maxStake: recoveryMaxStake,
    maxLosses: lossLimit,
    target: targetValue,
    limit: limitValue,
    type: analysis.parityProjection === 'PAR' ? 'DIGITEVEN' : 'DIGITODD',
    recoveryMode: 'automatic',
  }
  const formatMoney = (value: number) => value.toLocaleString('pt-PT', {
    minimumFractionDigits: Math.min(decimals, 2), maximumFractionDigits: decimals,
  })

  const bandStats = bands.map(band => {
    const completed = records.filter(r => r.score >= band.min && r.score <= band.max && r.outcome !== null)
    const wins = completed.filter(r => r.outcome === true).length
    return { ...band, total: completed.length, accuracy: completed.length ? wins / completed.length * 100 : null }
  })
  const topThree = analysis.digits.slice(0, 3)
  const windows = analysis.windowSummary
  const formatTime = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  return (
    <section className="panel ai-analysis-panel ai-score-panel" aria-labelledby="ai-score-heading">
      <header className="panel-heading">
        <div>
          <span className="mode-kicker">GO TRADE V2 / ANÁLISE ESTATÍSTICA</span>
          <h2 id="ai-score-heading">IA Híbrida · Confluência por Score</h2>
          <p>Análise independente dos últimos dados de {symbol}. Atualização automática a cada 5 segundos.</p>
        </div>
        <span className={status === 'live' ? 'market-status is-live' : 'market-status'}>
          <span className="status-dot" />{status === 'live' ? 'Dados ao vivo' : status === 'retrying' ? 'A reconectar' : 'A recolher dados'}
        </span>
      </header>

      {!analysis.sufficient && <p className="field-hint">A recolher histórico suficiente para estabilizar as seis janelas. As projeções preliminares podem mudar com a chegada de novos ticks.</p>}

      <div className="ai-score-section">
        <div className="ai-score-section-heading"><h3>Top 3 dígitos</h3><span>Score de 0 a 100</span></div>
        <div className="ai-score-ranking">
          {topThree.map((item, index) => (
            <article className="ai-score-digit" key={item.digit}>
              <span className="ai-score-rank">0{index + 1}</span>
              <strong className="ai-score-number">{item.digit}</strong>
              <div className="ai-score-copy">
                <div className="ai-score-meter-label"><strong>Score {item.score}</strong><span>{item.windowsPresent}/6 janelas</span></div>
                <div className="ai-score-meter"><span style={{ width: item.score + '%' }} /></div>
                <small>{item.reason}</small>
              </div>
            </article>
          ))}
          {topThree.length === 0 && <p className="field-hint">Aguardando ticks válidos.</p>}
        </div>
      </div>

      <div className="ai-score-projections">
        <article className="ai-score-projection">
          <span>PROJEÇÃO PAR / ÍMPAR</span>
          <strong>{analysis.parityProjection}</strong>
          <small>Par {analysis.evenPercent.toFixed(1)}% · Ímpar {analysis.oddPercent.toFixed(1)}%</small>
        </article>
        <article className="ai-score-projection">
          <span>PROJEÇÃO OVER / UNDER</span>
          <strong>{analysis.overUnderProjection}</strong>
          <small>Over {analysis.overPercent.toFixed(1)}% · Under {analysis.underPercent.toFixed(1)}%</small>
        </article>
      </div>

      <div className="ai-score-section">
        <div className="ai-score-section-heading"><h3>Leitura das janelas</h3><span>2h a 8h</span></div>
        <div className="ai-score-windows">
          {windows.map(window => (
            <div className="ai-score-window" key={window.hours}>
              <strong>{window.hours}h</strong><span>{window.ticks.toLocaleString('pt-PT')} ticks</span><small>{window.dominantDigit === null ? 'Sem dominante único' : 'Dígito ' + window.dominantDigit}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="ai-score-section">
        <div className="ai-score-section-heading"><h3>Assertividade por faixa de score</h3><span>Projeções verificadas</span></div>
        <div className="ai-score-accuracy">
          {bandStats.map(band => (
            <div className="ai-score-accuracy-row" key={band.label}>
              <strong>{band.label}</strong>
              <span>{band.accuracy === null ? '—' : band.accuracy.toFixed(1) + '%'}</span>
              <small>{band.total} projeções avaliadas</small>
            </div>
          ))}
        </div>
        <p className="field-hint">A assertividade mede se o dígito projetado em primeiro lugar apareceu no tick seguinte. Só entram no cálculo projeções já verificadas; sem amostra, aparece “—”.</p>
      </div>

      <div className="ai-score-section">
        <div className="ai-score-section-heading"><h3>Registo independente de projeções</h3><span>{records.length} registos</span></div>
        <div className="ai-score-history">
          {records.slice(-5).reverse().map(record => (
            <div className="ai-score-history-row" key={record.id}>
              <strong>{formatTime(record.epoch)} · Dígito {record.digit}</strong>
              <span>Score {record.score}</span>
              <small>{record.outcome === null ? 'A aguardar validação' : record.outcome ? 'Acertou' : 'Não confirmou'}</small>
            </div>
          ))}
          {records.length === 0 && <p className="field-hint">As projeções com score igual ou superior a 60 serão registadas aqui.</p>}
        </div>
      </div>
      <div className="ai-score-section ai-execution-section">
        <div className="ai-score-section-heading"><h3>Execução autónoma da IA</h3><span>Conta DEMO · recuperação até 3 operações</span></div>
        <p className="field-hint">A IA combina as regras de sequência (3 pares → ÍMPAR, 3 ímpares → PAR, 4 pares → ÍMPAR e 4 ímpares → PAR) com a análise de score e a confluência mínima configurada. Sinais moderados (score 60–64) e fortes (65 ou mais) são avaliados. A entrada só acontece quando a estratégia, a leitura da IA e a confluência confirmam a mesma direção; sinais contraditórios continuam bloqueados. O score também considera a frequência recente dos últimos 20, 50 e 100 ticks. Cada ciclo mantém a direção durante até três operações; uma vitória reinicia a stake inicial.</p>
        <div className="settings-fields">
          <div className="field">
            <label htmlFor="ai-stake">Stake inicial</label>
            <div className="input-wrap"><input id="ai-stake" inputMode="decimal" value={stake} onChange={event => setStake(event.target.value)} disabled={busy} /><span>{account?.currency ?? 'USD'}</span></div>
          </div>
          <div className="field">
            <label htmlFor="ai-multiplier">Multiplicador de recuperação</label>
            <div className="input-wrap"><input id="ai-multiplier" inputMode="decimal" value={multiplier} onChange={event => setMultiplier(event.target.value)} disabled={busy} /></div>
          </div>
          <div className="field">
            <label htmlFor="ai-target">Take Profit da sessão</label>
            <div className="input-wrap"><input id="ai-target" inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)} disabled={busy} /><span>{account?.currency ?? 'USD'}</span></div>
          </div>
          <div className="field">
            <label htmlFor="ai-limit">Stop Loss da sessão</label>
            <div className="input-wrap"><input id="ai-limit" inputMode="decimal" value={limit} onChange={event => setLimit(event.target.value)} disabled={busy} /><span>{account?.currency ?? 'USD'}</span></div>
          </div>
          <div className="field">
            <label htmlFor="ai-max-losses">Máximo de perdas consecutivas</label>
            <div className="input-wrap"><input id="ai-max-losses" inputMode="numeric" value={maxLosses} onChange={event => setMaxLosses(event.target.value)} disabled={busy} /></div>
          </div>
        </div>
        <p className="bot-note">Recuperação independente da IA: 1.ª operação com a stake inicial; após perda, multiplica a stake para a 2.ª e, se necessário, para a 3.ª. Uma vitória em qualquer nível regressa à stake inicial. Três perdas encerram apenas esse ciclo de recuperação; a IA continua a observar e aguardar um novo sinal. O valor máximo calculado é {formatMoney(recoveryMaxStake)} {account?.currency ?? ''}. A sessão só termina automaticamente ao atingir Take Profit ou Stop Loss.</p>
        {account?.account_type !== 'demo' && <p className="alert" role="alert">A execução da IA está bloqueada fora da conta DEMO nesta fase de validação. Selecione Demonstração na conta Deriv.</p>}
        {account?.account_type === 'demo' && !readyToExecute && !busy && trade?.mode !== 'review' && (
          <p className="field-hint">{!account ? 'Conecte a Deriv.' : trade?.connection !== 'ready' ? 'A aguardar ligação da conta Deriv.' : status !== 'live' ? 'A aguardar dados de mercado ao vivo.' : !analysis.sufficient ? 'A aguardar histórico suficiente nas seis janelas.' : !best || best.score < AI_MIN_EXECUTION_SCORE ? 'Sem sinal com score mínimo de 60. A IA continuará a analisar.' : 'Aguardando estado disponível para iniciar.'}</p>
        )}
        <label className="strategy-select-item">
          <input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} disabled={busy} />
          <span className="strategy-select-copy"><strong>Autorizo a IA Híbrida a executar operações automaticamente na minha conta DEMO, dentro destes limites.</strong><small>Esta autorização não permite operações em conta REAL.</small></span>
        </label>
        {trade?.error && <p className="alert" role="alert">{trade.error}</p>}
        {trade?.notice && <p className="bot-note" role="status">{trade.notice}</p>}
        {trade?.mode === 'review' ? (
          <button className="button button-outline bot-action" type="button" onClick={onReview}>Já conferi na Deriv</button>
        ) : busy ? (
          <button className="button button-stop bot-action" type="button" onClick={onStop} disabled={trade?.mode === 'stopping'}>{trade?.mode === 'stopping' ? 'Aguardando contrato…' : 'Parar execução IA'}</button>
        ) : (
          <button className="button button-primary bot-action" type="button" onClick={() => onStart(executionSettings)} disabled={!canStart}>Autorizar e iniciar IA</button>
        )}
        <div className="ai-score-projections">
          <article className="ai-score-projection">
            <span>RESULTADO DA SESSÃO IA</span>
            <strong>{formatMoney(trade?.profit ?? 0)} {account?.currency ?? ''}</strong>
            <small>{trade?.mode === 'running' ? 'Execução ativa' : trade?.mode === 'stopping' ? 'A encerrar contrato' : trade?.mode === 'review' ? 'Revisão necessária' : 'Sessão parada'}</small>
          </article>
          <article className="ai-score-projection">
            <span>STAKE ATUAL DA IA</span>
            <strong>{trade?.stake == null ? '—' : formatMoney(trade.stake) + ' ' + (account?.currency ?? '')}</strong>
            <small>Stake variável conforme o nível de recuperação (1/3)</small>
          </article>
        </div>
        <div className="ai-score-history">
          <div className="ai-score-section-heading"><h3>Operações da IA nesta sessão</h3><span>{trade?.trades.length ?? 0}</span></div>
          {(trade?.trades ?? []).slice(0, 5).map(row => (
            <div className="ai-score-history-row" key={row.id}>
              <strong>{new Date(row.time).toLocaleTimeString('pt-PT')} · {row.type === 'DIGITEVEN' ? 'PAR' : row.type === 'DIGITODD' ? 'ÍMPAR' : 'Contrato incompatível'}</strong>
              <span>Stake {formatMoney(row.stake)} {account?.currency ?? ''}</span>
              <small>{row.profit >= 0 ? '+' : '−'}{formatMoney(Math.abs(row.profit))} {account?.currency ?? ''}</small>
            </div>
          ))}
          {(trade?.trades.length ?? 0) === 0 && <p className="field-hint">Ainda não há operações da IA nesta sessão.</p>}
        </div>
      </div>
      <p className="ai-score-disclaimer">A análise e a execução da IA são independentes do Robô Camila. A execução permanece limitada à DEMO durante a validação; não existe garantia de lucro.</p>
    </section>
  )
}

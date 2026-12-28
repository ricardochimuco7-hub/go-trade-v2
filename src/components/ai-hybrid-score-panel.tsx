import { useEffect, useMemo, useRef, useState } from 'react'
import type { Tick } from '../lib/deriv'
import { analyzeAiScore, aiLastDigit } from '../lib/ai-score'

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

export function AiHybridScorePanel({ ticks, symbol, status }: { ticks: Tick[]; symbol: string; status: string }) {
  const [clock, setClock] = useState(() => Date.now())
  const [analysisTicks, setAnalysisTicks] = useState(ticks)
  const latestTicksRef = useRef(ticks)
  const storageKey = STORAGE_PREFIX + symbol
  const [records, setRecords] = useState<ProjectionRecord[]>(() => readRecords(storageKey))
  useEffect(() => { latestTicksRef.current = ticks }, [ticks])
  useEffect(() => {
    const timer = window.setInterval(() => {
      setAnalysisTicks(latestTicksRef.current)
      setClock(Date.now())
    }, 30_000)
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
    if (!latestTick || !analysis.latestEpoch || !analysis.digits.length) return
    setRecords(current => {
      let next = [...current]
      const latestDigit = aiLastDigit(latestTick)
      next = next.map(record => record.outcome === null && latestTick.epoch > record.epoch
        ? { ...record, outcome: record.digit === latestDigit }
        : record)
      const best = analysis.digits[0]
      if (best.score >= 65) {
        const bucket = Math.floor(Date.now() / 30_000)
        const id = `${symbol}:${analysis.latestEpoch}:${bucket}`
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
  }, [analysis, latestTick, storageKey, symbol])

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
          <p>Análise independente dos últimos dados de {symbol}. Atualização automática a cada 30 segundos.</p>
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
          {records.length === 0 && <p className="field-hint">As projeções com score igual ou superior a 65 serão registadas aqui.</p>}
        </div>
      </div>
      <p className="ai-score-disclaimer">Esta área é exclusivamente estatística: não envia ordens, não inicia nem interrompe operações e não altera configurações de negociação.</p>
    </section>
  )
}

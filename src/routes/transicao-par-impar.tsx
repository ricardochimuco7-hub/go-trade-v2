import { createFileRoute, Link } from '@tanstack/react-router'
import { Activity, ArrowLeft, BarChart3, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useMarket } from '../lib/use-market'
import { SYMBOL } from '../lib/deriv'
import { lastDigit } from '../lib/use-market'
import { ROBOT_STRATEGIES } from '../lib/strategy-performance'
import { updateVirtualStrategyPerformance } from '../lib/strategy-backtest'

export const Route = createFileRoute('/transicao-par-impar')({ component: TransitionParityPage })

type Side = 'PAR' | 'ÍMPAR'
type Row = { digit: number; samples: number; even: number; odd: number; evenPct: number; oddPct: number; strength: number; side: Side | null; level: 'NEUTRO' | 'FRACA' | 'MÉDIA' | 'FORTE' }
const STORAGE_KEY = 'go-trade-transition-parity-settings-v1'
const parity = (digit: number): Side => digit % 2 === 0 ? 'PAR' : 'ÍMPAR'
const initialSettings = () => {
  if (typeof window === 'undefined') return { minimum: 10, updatedAt: '' }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { minimum: 10, updatedAt: '' }
    const parsed = JSON.parse(raw)
    return { minimum: Math.max(1, Math.min(100, Number(parsed.minimum) || 10)), updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '' }
  } catch { return { minimum: 10, updatedAt: '' } }
}

function calculateRows(digits: number[], minimum: number): Row[] {
  return Array.from({ length: 10 }, (_, digit) => {
    let even = 0, odd = 0
    for (let i = 0; i < digits.length - 1; i++) {
      if (digits[i] !== digit) continue
      if (parity(digits[i + 1]) === 'PAR') even++
      else odd++
    }
    const samples = even + odd
    const evenPct = samples ? even / samples * 100 : 0
    const oddPct = samples ? odd / samples * 100 : 0
    const strength = Math.abs(evenPct - oddPct)
    const side: Side | null = samples < minimum || strength < 5 ? null : evenPct > oddPct ? 'PAR' : 'ÍMPAR'
    const level: Row['level'] = !side ? 'NEUTRO' : strength < 12 ? 'FRACA' : strength < 25 ? 'MÉDIA' : 'FORTE'
    return { digit, samples, even, odd, evenPct, oddPct, strength, side, level }
  })
}

/** Read-only adapter used by Confluência Total, sharing this module's row calculation. */
export function getTransitionParityVote(digits: number[], minimum = 10) {
  const currentDigit = digits.length ? digits[digits.length - 1] : null
  const row = currentDigit === null ? null : calculateRows(digits, minimum)[currentDigit]
  return { side: row?.side ?? null, samples: row?.samples ?? 0, strength: row?.strength ?? 0, digit: currentDigit }
}

function TransitionParityPage() {
  const market = useMarket(SYMBOL)
  useEffect(() => {
    if (!market.historyReady) return
    for (const strategy of ROBOT_STRATEGIES) {
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 100)
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 200)
    }
  }, [market.historyReady, market.ticks])
  const [minimum, setMinimum] = useState(10)
  const [updatedAt, setUpdatedAt] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const saved = initialSettings()
    setMinimum(saved.minimum)
    setUpdatedAt(saved.updatedAt)
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    const stamp = new Date().toISOString()
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ minimum, updatedAt: stamp }))
    setUpdatedAt(stamp)
  }, [minimum, loaded])

  const digits = useMemo(() => market.ticks.map(lastDigit), [market.ticks])
  const rows = useMemo<Row[]>(() => calculateRows(digits, minimum), [digits, minimum])

  const currentDigit = digits.length ? digits[digits.length - 1] : null
  const current = currentDigit === null ? null : rows[currentDigit]
  const recent = useMemo(() => {
    const results: Side[] = []
    for (let i = Math.max(0, digits.length - 12); i < digits.length - 1; i++) {
      const row = rows[digits[i]]
      if (row.side) results.push(row.side)
    }
    return results
  }, [digits, rows])
  const lastThree = recent.slice(-3)
  const sequence = lastThree.length === 3 && lastThree.every(side => side === lastThree[0])
  const recentSide = recent.length ? recent[recent.length - 1] : null
  const state = !current?.side ? 'NEUTRO' : sequence ? 'SEQUÊNCIA' : recentSide === current.side ? 'MAR ' + current.side : 'MAR ' + current.side
  const stampLabel = updatedAt ? new Date(updatedAt).toLocaleString('pt-PT') : 'A guardar…'

  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><Activity size={20}/></span><span>Go<span className="brand-accent"> Trade</span></span></Link>
      <nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/estrategias">Estratégias</Link><Link to="/transicao-par-impar" className="nav-current">Transição Par/Ímpar</Link><Link to="/confluencia-total">Confluência Total</Link></nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={15}/> Voltar</Link>
    </div></header>
    <main className="shell dashboard transition-page">
      <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / MÓDULO DE SINAL INDEPENDENTE</span><h1>Análise de Transição Par/Ímpar por Dígito</h1><p>Estatística histórica do dígito seguinte para cada dígito de 0 a 9. Apenas análise e sinal; não executa operações.</p></div><span className={'market-status '+(market.status === 'live' ? 'is-live' : '')}><span className="status-dot"/>{market.status === 'live' ? 'Mercado ao vivo' : 'A ligar ao mercado'}</span></header>

      <section className="panel transition-current">
        <div><span className="strategy-eyebrow">SINAL DO ÚLTIMO DÍGITO</span><div className="transition-current-line"><span className="transition-digit">{currentDigit ?? '—'}</span><div><span className="transition-label">Próximo resultado sugerido</span><strong className={current?.side === 'PAR' ? 'even' : current?.side === 'ÍMPAR' ? 'odd' : ''}>{current?.side ?? 'NEUTRO'}</strong></div></div></div>
        <div className="transition-state"><span>Estado do mercado</span><strong className={current?.side ? 'transition-active' : ''}>{state}</strong><small>{current ? 'Baseado em '+current.samples+' transições do dígito '+currentDigit : 'Aguardando ticks suficientes'}</small></div>
      </section>

      <section className="panel transition-settings"><div className="transition-settings-title"><div className="transition-settings-icon"><Settings2 size={19}/></div><div><h2>Configuração</h2><p>O dígito só gera sinal quando atinge o mínimo de amostras.</p></div></div><div className="transition-slider-head"><label htmlFor="transition-minimum">Mínimo de amostras por dígito</label><strong>{minimum}</strong></div><input id="transition-minimum" className="transition-range" type="range" min="1" max="100" value={minimum} onChange={event => setMinimum(Number(event.target.value))}/><div className="transition-range-labels"><span>1 amostra</span><span>100 amostras</span></div><small>Último ajuste: {stampLabel}</small></section>

      <section className="panel transition-table-panel"><div className="transition-section-title"><div><h2>Estatística por dígito</h2><p>Para cada ocorrência do dígito, conta a paridade do tick imediatamente seguinte.</p></div><BarChart3 size={20}/></div><div className="original-table-wrap"><table className="original-table transition-table"><thead><tr><th>Dígito</th><th>Amostras</th><th>Próximo PAR</th><th>Próximo ÍMPAR</th><th>Força</th><th>Classificação</th><th>Sinal</th></tr></thead><tbody>{rows.map(row=><tr key={row.digit}><td><b className="transition-digit-small">{row.digit}</b></td><td>{row.samples}</td><td><strong>{row.evenPct.toFixed(1).replace('.', ',')}%</strong><small>{row.even} vezes</small></td><td><strong>{row.oddPct.toFixed(1).replace('.', ',')}%</strong><small>{row.odd} vezes</small></td><td><strong>{row.strength.toFixed(1).replace('.', ',')}%</strong></td><td><span className={'transition-level '+row.level.toLowerCase()}>{row.level}</span></td><td><b className={row.side === 'PAR' ? 'even' : row.side === 'ÍMPAR' ? 'odd' : ''}>{row.side ?? 'NEUTRO'}</b></td></tr>)}</tbody></table></div></section>
      <section className="transition-explain"><p><strong>Como interpretar:</strong> força é a diferença absoluta entre a percentagem de transições para PAR e para ÍMPAR. Abaixo de 5%, ou abaixo do mínimo de amostras, o sinal é NEUTRO. FRACA: 5% a menos de 12%; MÉDIA: 12% a menos de 25%; FORTE: 25% ou mais.</p><p><strong>Histórico disponível:</strong> {digits.length} dígitos recebidos no feed atual. O resultado é estatístico e não garante o próximo tick.</p></section>
    </main>
  </>
}

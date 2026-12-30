import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, History, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { readTradeHistory, TRADE_HISTORY_UPDATED_EVENT, type StoredTrade } from '../lib/trade-history'

export const Route = createFileRoute('/historico')({ component: HistoryPage })

function amount(value: number, currency: string) {
  return new Intl.NumberFormat('pt-PT', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
}

function HistoryPage() {
  const [filter, setFilter] = useState<'all' | 'demo' | 'real'>('all')
  const [rows, setRows] = useState<StoredTrade[]>(() => readTradeHistory())
  useEffect(() => {
    const refresh = () => setRows(readTradeHistory())
    window.addEventListener(TRADE_HISTORY_UPDATED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener(TRADE_HISTORY_UPDATED_EVENT, refresh)
      window.removeEventListener('storage', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  const visible = useMemo(() => rows.filter((row) => filter === 'all' || row.accountType === filter), [rows, filter])
  const wins = visible.filter((row) => row.profit > 0).length
  const losses = visible.filter((row) => row.profit < 0).length
  const winRate = visible.length ? wins / visible.length * 100 : 0
  const totals = visible.reduce<Record<string, number>>((all, row) => { all[row.currency] = (all[row.currency] ?? 0) + row.profit; return all }, {})
  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><BrandMark /></span><span>Go<span className="brand-accent"> Trade</span></span><small className="brand-robot-name">Camila</small></Link>
      <nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/negociar">Negociar</Link><Link to="/estrategias">Estratégias</Link><Link to="/risco">Gestão de risco</Link><Link to="/historico" className="nav-current">Histórico</Link><Link to="/configuracoes">Configurações</Link></nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={16}/> Painel</Link>
    </div></header>
    <main className="shell dashboard section-page">
      <header className="dashboard-heading"><div><span className="section-eyebrow">GO TRADE V2 / REGISTO</span><h1>Histórico de operações</h1><p>Registo local das operações concluídas, separado por conta de demonstração e conta real.</p></div><span className="market-status">{visible.length} operações</span></header>
      <div className="history-filters" role="group" aria-label="Filtrar por tipo de conta">
        {(['all','demo','real'] as const).map((value) => <button key={value} className={filter === value ? 'filter-chip is-active' : 'filter-chip'} onClick={() => setFilter(value)} type="button">{value === 'all' ? 'Todas' : value === 'demo' ? 'DEMO' : 'REAL'}</button>)}
      </div>
      <section className="history-summary">
        <article className="panel"><span>Operações</span><strong>{visible.length}</strong><small>Total no filtro</small></article>
        <article className="panel"><span>Vitórias</span><strong className="positive">{wins}</strong><small><TrendingUp size={13}/> Resultados positivos</small></article>
        <article className="panel"><span>Perdas</span><strong className="negative">{losses}</strong><small><TrendingDown size={13}/> Resultados negativos</small></article>
        <article className="panel"><span>Assertividade observada</span><strong>{winRate.toFixed(1)}%</strong><small>Vitórias ÷ operações concluídas</small></article>
      </section>
      <section className="panel history-panel">
        <header className="panel-heading"><div className="panel-title"><span className="icon-box"><History size={19}/></span><div><h2>Operações concluídas</h2><p>Dados guardados neste navegador, até 500 registos.</p></div></div></header>
        <div className="trade-table"><table><thead><tr><th>Data / hora</th><th>Modalidade</th><th>Conta</th><th>Mercado</th><th>Contrato</th><th>Estado</th><th>Resultado</th></tr></thead><tbody>
          {visible.length === 0 && <tr><td colSpan={7}><div className="history-empty"><History size={22}/><p>Ainda não existem operações guardadas para este filtro.</p></div></td></tr>}
          {visible.map((row) => <tr key={row.accountType + '-' + (row.mode ?? 'robot') + '-' + row.id}><td>{new Date(row.time).toLocaleString('pt-PT')}</td><td>{row.mode === 'ai' ? 'IA Híbrida' : row.mode === 'manual' ? 'Manual' : 'Robô Camila'}</td><td>{row.accountType.toUpperCase()}</td><td>{row.symbol}</td><td>{{CALL:'CALL',PUT:'PUT',DIGITEVEN:'PAR',DIGITODD:'ÍMPAR',DIGITMATCH:'MATCHES',DIGITDIFF:'DIFFERS'}[row.type]}</td><td className={row.profit > 0 ? 'positive' : row.profit < 0 ? 'negative' : ''}>{row.profit > 0 ? 'GANHO' : row.profit < 0 ? 'PERDA' : 'EMPATE'}</td><td className={row.profit > 0 ? 'positive' : row.profit < 0 ? 'negative' : ''}>{amount(row.profit,row.currency)}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className="panel history-totals"><h2>Resultado acumulado por moeda</h2>{Object.keys(totals).length ? Object.entries(totals).map(([currency,total]) => <p key={currency}><strong>{currency}</strong><span className={total > 0 ? 'positive' : total < 0 ? 'negative' : ''}>{amount(total,currency)}</span></p>) : <p className="field-hint">Os totais aparecerão depois das primeiras operações concluídas.</p>}</section>
      <p className="field-hint">O histórico é guardado localmente neste navegador. Não é um extrato oficial da Deriv; confirma sempre os contratos na tua conta Deriv.</p>
    </main>
  </>
}

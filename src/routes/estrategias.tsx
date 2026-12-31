import { createFileRoute, Link } from '@tanstack/react-router'
import { Activity, ArrowLeft, Plus, ShieldCheck, Target, Zap } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMarket } from '../lib/use-market'
import { SYMBOL } from '../lib/deriv'
import { ROBOT_STRATEGIES } from '../lib/strategy-performance'
import { updateVirtualStrategyPerformance } from '../lib/strategy-backtest'

const STRATEGY_STORAGE_KEY = 'go-trade-strategies-v1'
const DEFAULT_RULES: Rule[] = [
  { id: 'three', title: 'Reversão após 3', run: 3, description: '3 pares seguidos → Ímpar; 3 ímpares seguidos → Par.', enabled: true },
  { id: 'four', title: 'Reversão após 4', run: 4, description: '4 pares seguidos → Ímpar; 4 ímpares seguidos → Par.', enabled: true },
]
function loadRules(): Rule[] {
  if (typeof window === 'undefined') return DEFAULT_RULES
  try {
    const saved = window.localStorage.getItem(STRATEGY_STORAGE_KEY)
    if (!saved) return DEFAULT_RULES
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed)) return DEFAULT_RULES
    const valid = parsed.filter((item): item is Rule =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as Rule).id === 'string' &&
      typeof (item as Rule).title === 'string' &&
      Number.isInteger((item as Rule).run) &&
      (item as Rule).run >= 2 &&
      (item as Rule).run <= 9 &&
      typeof (item as Rule).description === 'string' &&
      typeof (item as Rule).enabled === 'boolean'
    )
    return valid.length ? valid : DEFAULT_RULES
  } catch {
    return DEFAULT_RULES
  }
}

export const Route = createFileRoute('/estrategias')({ component: StrategiesPage })
type Rule = { id: string; title: string; run: number; description: string; enabled: boolean }

function digit(quote: number, precision: number) {
  return Number(quote.toFixed(Math.max(0, Math.min(precision, 8))).slice(-1))
}
function parity(quote: number, precision: number) {
  return digit(quote, precision) % 2 === 0 ? 'Par' : 'Ímpar'
}
function analyse(ticks: { quote: number; pip_size: number }[], run: number) {
  let signals = 0
  let wins = 0
  for (let i = run; i < ticks.length; i++) {
    const previous = ticks.slice(i - run, i)
    const first = parity(previous[0].quote, previous[0].pip_size)
    if (!previous.every((tick) => parity(tick.quote, tick.pip_size) === first)) continue
    signals++
    if (parity(ticks[i].quote, ticks[i].pip_size) !== first) wins++
  }
  const tail = ticks.slice(-run)
  const same = tail.length === run && tail.every((tick) => parity(tick.quote, tick.pip_size) === parity(tail[0].quote, tail[0].pip_size))
  return { signals, wins, accuracy: signals ? wins / signals * 100 : null, live: same ? (parity(tail[0].quote, tail[0].pip_size) === 'Par' ? 'Ímpar' : 'Par') : null }
}

function StrategiesPage() {
  const market = useMarket(SYMBOL)
  useEffect(() => {
    if (!market.historyReady) return
    for (const strategy of ROBOT_STRATEGIES) {
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 100)
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 200)
    }
  }, [market.historyReady, market.ticks])
  const [rules, setRules] = useState<Rule[]>(DEFAULT_RULES)
  const [rulesLoaded, setRulesLoaded] = useState(false)
  const [title, setTitle] = useState('Minha estratégia')
  const [run, setRun] = useState('5')
  const [creating, setCreating] = useState(false)
  const stats = useMemo(() => Object.fromEntries(rules.map((rule) => [rule.id, analyse(market.ticks, rule.run)])), [market.ticks, rules])
  const active = rules.filter((rule) => rule.enabled).length

  useEffect(() => {
    setRules(loadRules())
    setRulesLoaded(true)
  }, [])

  useEffect(() => {
    if (rulesLoaded) {
      window.localStorage.setItem(STRATEGY_STORAGE_KEY, JSON.stringify(rules))
    }
  }, [rules, rulesLoaded])

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const count = Number(run)
    if (!title.trim() || !Number.isInteger(count) || count < 2 || count > 9) return
    setRules((items) => [...items, { id: 'custom-' + Date.now(), title: title.trim(), run: count, description: count + ' resultados consecutivos da mesma paridade → entrada na paridade oposta.', enabled: true }])
    setTitle('Minha estratégia')
    setRun('5')
    setCreating(false)
  }

  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><Zap size={20} fill="currentColor" /></span><span>Go<span className="brand-accent"> Trade</span></span></Link>
      <nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/estrategias" className="nav-current">Estratégias</Link><Link to="/" hash="historico">Histórico</Link></nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={15} /> Voltar ao painel</Link>
    </div></header>
    <main className="shell dashboard strategies-page">
      <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / CENTRO DE ESTRATÉGIAS</span><h1>Estratégias</h1><p>Configura regras de Par ou Ímpar e acompanha a precisão observada nos últimos ticks do mercado.</p></div><span className={'market-status ' + (market.status === 'live' ? 'is-live' : '')}><span className="status-dot" />{market.status === 'live' ? 'Mercado ao vivo' : 'A ligar ao mercado'}</span></header>
      <section className="strategy-overview panel"><div className="strategy-overview-icon"><Activity size={22} /></div><div><span className="strategy-eyebrow">CONFIGURAÇÃO ATUAL</span><h2>{active} de {rules.length} estratégias ativas</h2><p>Podes ativar uma regra isolada ou combinar várias ao mesmo tempo.</p></div><span className="strategy-live-pill">{active ? 'A monitorizar' : 'Pausado'}</span></section>
      <div className="strategy-section-heading"><div><h2>As tuas estratégias</h2><p>Regras acompanhadas sobre o histórico real de ticks recebido.</p></div><button type="button" className="button button-primary" onClick={() => setCreating((value) => !value)}><Plus size={16} /> Criar estratégia</button></div>
      {creating && <form className="panel strategy-create" onSubmit={create}><div><label htmlFor="strategy-title">Nome da estratégia</label><input id="strategy-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={40} required /></div><div><label htmlFor="strategy-run">Sequência necessária</label><select id="strategy-run" value={run} onChange={(event) => setRun(event.target.value)}>{[2,3,4,5,6,7,8,9].map((n) => <option key={n} value={n}>{n} resultados iguais</option>)}</select></div><button className="button button-primary" type="submit">Adicionar estratégia</button></form>}
      <section className="strategy-list" aria-label="Lista de estratégias">{rules.map((rule) => {
        const result = stats[rule.id] as ReturnType<typeof analyse>
        return <article className={'panel strategy-card ' + (rule.enabled ? 'strategy-enabled' : '')} key={rule.id}>
          <div className="strategy-card-top"><div className="strategy-symbol"><Target size={19} /></div><label className="strategy-toggle"><input type="checkbox" checked={rule.enabled} onChange={() => setRules((items) => items.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled } : item))} /><span>{rule.enabled ? 'Ativa' : 'Desativada'}</span></label></div>
          <h3>{rule.title}</h3><p className="strategy-description">{rule.description}</p>
          <div className="strategy-rule"><span>Gatilho</span><strong>{rule.run} × mesma paridade</strong><span>Entrada</span><strong>Paridade oposta</strong></div>
          <div className="strategy-stats"><div><span>Precisão histórica observada</span><strong>{result.accuracy === null ? '—' : result.accuracy.toFixed(1).replace('.', ',') + '%'}</strong></div><div><span>Sinais avaliados</span><strong>{result.wins}/{result.signals}</strong></div></div>
          <div className="strategy-current"><span>Sinal atual</span><strong>{rule.enabled ? result.live ?? 'A aguardar sequência' : 'Estratégia desativada'}</strong></div>
          <p className="strategy-footnote">Precisão calculada comparando cada sinal histórico com o tick seguinte. Não representa garantia nem rentabilidade de operações.</p>
        </article>
      })}</section>
      <aside className="strategy-disclaimer panel"><ShieldCheck size={20} /><p><strong>Execução protegida.</strong> Esta página monitoriza e mede as regras com ticks recebidos em tempo real. As regras ativas são usadas pelo robô quando selecionas Automático. Cada sinal é processado apenas com ticks novos; continuam obrigatórios os limites de stake, perdas, take profit e stop loss configurados no painel.</p></aside>
    </main>
  </>
}

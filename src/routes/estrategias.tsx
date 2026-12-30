import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, CheckCircle2, Layers3, ShieldCheck, Target, Plus, Trash2, FlaskConical } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useMarket } from '../lib/use-market'
import { readDefaultMarket } from '../lib/app-preferences'
import { analyzeConfluence, readConfluenceMinimumStrength, saveConfluenceMinimumStrength, type ConfluenceMinimumStrength } from '../lib/confluence-strategy'
import { readStrategies, saveStrategies, validateStrategy, readRecoveryMode, saveRecoveryMode, readConfluenceRecoveryModes, saveConfluenceRecoveryModes, type ConfluenceRecoveryModes, type RecoveryMode, type ParityStrategy } from '../lib/strategy-config'
import { readStrategyContractPerformance, readStrategyCyclePerformance } from '../lib/strategy-cycle-performance'
import { readParityConfluenceSettings, saveParityConfluenceSettings } from '../lib/parity-confluence.ts'

export const Route = createFileRoute('/estrategias')({ component: StrategiesPage })

const rules = [
  { id: '01', title: '3 pares consecutivos', sequence: ['PAR', 'PAR', 'PAR'], entry: 'ÍMPAR', detail: 'Após três últimos dígitos pares seguidos, o motor identifica uma entrada ÍMPAR.', tone: 'even' },
  { id: '02', title: '3 ímpares consecutivos', sequence: ['ÍMPAR', 'ÍMPAR', 'ÍMPAR'], entry: 'PAR', detail: 'Após três últimos dígitos ímpares seguidos, o motor identifica uma entrada PAR.', tone: 'odd' },
  { id: '03', title: '4 pares consecutivos', sequence: ['PAR', 'PAR', 'PAR', 'PAR'], entry: 'ÍMPAR', detail: 'A quarta ocorrência par corresponde ao gatilho de sequência longa para ÍMPAR.', tone: 'even' },
  { id: '04', title: '4 ímpares consecutivos', sequence: ['ÍMPAR', 'ÍMPAR', 'ÍMPAR', 'ÍMPAR'], entry: 'PAR', detail: 'A quarta ocorrência ímpar corresponde ao gatilho de sequência longa para PAR.', tone: 'odd' },
]

function StrategiesPage() {
  const [strategies, setStrategies] = useState<ParityStrategy[]>(() => readStrategies())
  const [recoveryMode, setRecoveryMode] = useState<RecoveryMode>(() => readRecoveryMode())
  const [confluenceRecoveryModes, setConfluenceRecoveryModes] = useState<ConfluenceRecoveryModes>(() => readConfluenceRecoveryModes())
  const market = useMarket(readDefaultMarket())
  const confluence = analyzeConfluence(market.ticks)
  const [minimumConfluence, setMinimumConfluence] = useState<ConfluenceMinimumStrength>(() => readConfluenceMinimumStrength())
  const [parityConfluenceEnabled, setParityConfluenceEnabled] = useState(() => readParityConfluenceSettings().enabled)
  const oldConfluenceEnabled = strategies.some((strategy) => (strategy.kind === 'confluence' || strategy.id === 'confluence-2h-8h') && strategy.enabled)
  const [name, setName] = useState('')
  const [parity, setParity] = useState<'even' | 'odd'>('even')
  const [length, setLength] = useState('5')
  const [error, setError] = useState('')
  function persist(next: ParityStrategy[]) {
    setStrategies(next)
    saveStrategies(next)
  }
  function createStrategy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const sequenceLength = Number(length)
    const strategy: ParityStrategy = {
      id: 'custom-' + parity + '-' + sequenceLength + '-' + Date.now(),
      name: name.trim(),
      triggerParity: parity,
      sequenceLength,
      contract: parity === 'even' ? 'DIGITODD' : 'DIGITEVEN',
      enabled: true,
    }
    const validation = validateStrategy(strategy, strategies)
    if (validation) { setError(validation); return }
    persist([...strategies, strategy])
    setName('')
    setError('')
  }
  return (
    <>
      <header className="site-header">
        <div className="shell header-row">
          <Link className="brand" to="/" aria-label="Go Trade, voltar ao painel">
            <span className="brand-icon"><BrandMark /></span>
            <span>Go<span className="brand-accent"> Trade</span></span>
            <small className="brand-robot-name">Camila</small>
          </Link>
          <nav aria-label="Navegação principal">
            <Link to="/">Painel</Link><a href="/negociar">Negociar</a>
            <Link to="/estrategias" className="nav-current"><Target size={15} aria-hidden="true" /> Estratégias</Link>
            <Link to="/risco">Gestão de risco</Link><Link to="/historico">Histórico</Link><Link to="/configuracoes">Configurações</Link>
          </nav>
          <Link className="button button-outline auth-button" to="/"><ArrowLeft size={16} aria-hidden="true" /> Voltar ao painel</Link>
        </div>
      </header>

      <main className="shell dashboard strategies-page">
        <header className="dashboard-heading">
          <div>
            <span className="section-eyebrow">GO TRADE V2 / MOTOR DE PARIDADE</span>
            <h1>Estratégias</h1>
            
          </div>
          <span className="strategy-page-status"><span className="status-dot" /> {strategies.length} estratégias definidas</span>
        </header>

        <section className="strategy-intro panel">
          <div className="strategy-intro-icon"><Target size={22} aria-hidden="true" /></div>
          <div>
            <h2>Estratégia de sequência</h2>
            
          </div>
        </section>


        <section className="panel confluence-panel" aria-labelledby="confluence-heading" style={{ padding: '1rem', marginBottom: '1rem' }}>
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Target size={18} /></span><div><h2 id="confluence-heading">Confluência 2h-8h</h2><p>Leitura de ticks da Deriv · {readDefaultMarket()} · atualização incremental</p></div></div>
            <span className={market.status === 'live' ? 'market-status is-live' : 'market-status'}><span className="status-dot" />{!market.historyReady ? 'A carregar 8h de histórico' : market.status === 'live' ? 'Dados ao vivo' : 'A recolher dados'}</span>
          </div>
          
          
          <div className="field" style={{ maxWidth: '18rem', margin: '0.75rem 0 1rem' }}>
            <label htmlFor="confluence-minimum">Força mínima da Confluência</label>
            <select id="confluence-minimum" value={minimumConfluence} onChange={(event) => {
              const value = Number(event.target.value)
              if (value === 4 || value === 5 || value === 6) {
                const next = value as ConfluenceMinimumStrength
                setMinimumConfluence(next)
                saveConfluenceMinimumStrength(next)
              }
            }}>
              <option value={4}>4/6 — Padrão (mais permissivo)</option>
              <option value={5}>5/6 — Confirmação reforçada</option>
              <option value={6}>6/6 — Confirmação máxima</option>
            </select>
            <p className="field-hint">A definição é guardada neste dispositivo e aplicada ao motor do robô.</p>
          </div>
          <div className="confluence-independent-controls" style={{ display: 'grid', gap: '0.8rem', margin: '0.75rem 0 1rem' }}>
            <label className="strategy-select-item">
              <input type="checkbox" checked={oldConfluenceEnabled} onChange={(event) => {
                const next = strategies.map((item) => item.kind === 'confluence' || item.id === 'confluence-2h-8h' ? { ...item, enabled: event.target.checked } : item)
                setStrategies(next)
                saveStrategies(next)
              }} />
              <span className="strategy-select-copy">
                <strong>Confluência atual (2h–8h)</strong>
                <small>Filtro baseado nas seis janelas temporais. Pode funcionar sozinha ou em conjunto com a nova.</small>
              </span>
            </label>
            <label className="strategy-select-item">
              <input type="checkbox" checked={parityConfluenceEnabled} onChange={(event) => {
                setParityConfluenceEnabled(event.target.checked)
                saveParityConfluenceSettings({ enabled: event.target.checked })
              }} />
              <span className="strategy-select-copy">
                <strong>Nova Confluência por ticks</strong>
                <small>Seis critérios independentes: maioria nos últimos 1000, 500, 100 e 20 ticks; alternância rigorosa nos últimos 6; sequência contrária inferior a 6.</small>
              </span>
            </label>
            <p className="field-hint">Com as duas ligadas, ambas têm de confirmar. A nova exige 4/6 critérios no gatilho de 3 ticks e 5/6 no gatilho de 4 ticks. As escolhas ficam guardadas neste dispositivo.</p>
          </div>
          <div className="panel-heading">
            <div><h3>Confluência atual</h3><p className="field-hint">{!market.historyReady ? 'A carregar o histórico completo das últimas 8 horas.' : confluence.dominantDigit !== null ? 'Dígito ' + confluence.dominantDigit + ' dominante em ' + confluence.digitAgreement + '/6 janelas' : 'Sem confluência. Aguardar.'}</p></div>
            <strong style={{ color: (market.historyReady && (confluence.dominantDigit !== null && confluence.digitAgreement >= (minimumConfluence))) ? 'var(--accent)' : 'var(--muted)' }}>{!market.historyReady ? 'A CARREGAR' : confluence.dominantDigit !== null && confluence.digitAgreement >= minimumConfluence ? 'SINAL DISPONÍVEL' : 'SEM SINAL'}</strong>
          </div>
          <div className="trade-table">
            <table>
              <thead><tr><th>Janela</th><th>Ticks</th><th>Mais frequente</th><th>%</th><th>Menos frequente</th><th>%</th><th>PAR %</th><th>ÍMPAR %</th></tr></thead>
              <tbody>{confluence.windows.map((window) => <tr key={window.hours}><td>{window.hours}h</td><td>{window.ticks.toLocaleString('pt-BR')}</td><td style={{ color: confluence.dominantDigit !== null && window.dominantDigit === confluence.dominantDigit ? 'var(--accent)' : undefined, fontWeight: 750 }}>{window.mostFrequent}</td><td>{window.mostPercent.toFixed(1)}%</td><td>{window.leastFrequent}</td><td>{window.leastPercent.toFixed(1)}%</td><td>{window.evenPercent.toFixed(1)}%</td><td>{window.oddPercent.toFixed(1)}%</td></tr>)}</tbody>
            </table>
          </div>
          <h3 style={{ margin: '1rem 0 0.5rem' }}>% de cada dígito por janela</h3>
          <div className="trade-table">
            <table>
              <thead><tr><th>Janela</th>{Array.from({ length: 10 }, (_, digit) => <th key={digit}>{digit}</th>)}</tr></thead>
              <tbody>{confluence.windows.map((window) => <tr key={window.hours}><td>{window.hours}h</td>{window.digitPercentages.map((value, digit) => <td key={digit} style={{ color: confluence.dominantDigit === digit && window.dominantDigit === digit ? 'var(--accent)' : undefined, fontWeight: confluence.dominantDigit === digit && window.dominantDigit === digit ? 800 : 400 }}>{value.toFixed(1)}</td>)}</tr>)}</tbody>
            </table>
          </div>
          
        </section>

        <section className="panel recovery-mode-panel" aria-labelledby="recovery-mode-heading" style={{ padding: '1rem', marginBottom: '1rem' }}>
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Layers3 size={18} /></span><div><h2 id="recovery-mode-heading">Recuperação por Confluência</h2><p>Cada filtro guarda o seu próprio modelo. As opções também aparecem no painel principal.</p></div></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.7rem' }}>
            <label className="field"><span>Confluência 2h–8h</span><select value={confluenceRecoveryModes.legacy} onChange={(event) => { const next = { ...confluenceRecoveryModes, legacy: event.target.value as ConfluenceRecoveryModes['legacy'] }; setConfluenceRecoveryModes(next); saveConfluenceRecoveryModes(next) }}><option value="normal">Normal — confirmar cada Gale</option><option value="recovery">Automático — recuperar após a perda</option></select></label>
            <label className="field"><span>Confluência por ticks</span><select value={confluenceRecoveryModes.ticks} onChange={(event) => { const next = { ...confluenceRecoveryModes, ticks: event.target.value as ConfluenceRecoveryModes['ticks'] }; setConfluenceRecoveryModes(next); saveConfluenceRecoveryModes(next) }}><option value="normal">Normal — confirmar cada Gale</option><option value="recovery">Automático — recuperar após a perda</option></select></label>
          </div>
          <div className="field" style={{ marginTop: '0.7rem' }}><label htmlFor="recovery-mode-select">Modo padrão das restantes estratégias</label><select id="recovery-mode-select" value={recoveryMode} onChange={(event) => { const mode = event.target.value as RecoveryMode; setRecoveryMode(mode); saveRecoveryMode(mode) }}><option value="normal">Normal — aguardar nova confirmação</option><option value="recovery">Automático — avançar após perda</option></select></div>
          <p className="field-hint" style={{ marginTop: '0.75rem' }}>No modo normal, cada Gale exige um novo sinal confirmado. No automático, após uma perda, a próxima tentativa de recuperação avança sem esperar por outro sinal. Os dois modelos respeitam os dois Gales e o reinício da stake inicial.</p>
        </section>

        <section className="strategy-rules" aria-label="Quatro regras de paridade">
          {rules.map((rule) => (
            <article className="panel strategy-rule" key={rule.id}>
              <div className="strategy-rule-top">
                <span className="strategy-rule-number">{rule.id}</span>
                <span className="strategy-defined"><CheckCircle2 size={14} aria-hidden="true" /> Definida</span>
              </div>
              <h2>{rule.title}</h2>
              <div className="strategy-sequence-visual" aria-label={rule.sequence.join(', ')}>
                {rule.sequence.map((item, index) => (
                  <span className={rule.tone === 'even' ? 'parity-chip parity-even' : 'parity-chip parity-odd'} key={index}>{item}</span>
                ))}
                <ArrowRight className="sequence-arrow" size={18} aria-hidden="true" />
                <strong className={rule.tone === 'even' ? 'entry-odd' : 'entry-even'}>{rule.entry}</strong>
              </div>

            </article>
          ))}
        </section>


        <section className="panel strategy-builder" aria-labelledby="strategy-builder-heading">
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Plus size={18} /></span><div><h2 id="strategy-builder-heading">Criar estratégias</h2></div></div>
          </div>
          <form className="strategy-builder-form" onSubmit={createStrategy}>
            <label>Nome<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: 5 pares → Ímpar" maxLength={48} required /></label>
            <label>Quantidade consecutiva<input type="number" min="2" max="10" value={length} onChange={(event) => setLength(event.target.value)} required /></label>
            <label>Observar<select value={parity} onChange={(event) => setParity(event.target.value as 'even' | 'odd')}><option value="even">Pares</option><option value="odd">Ímpares</option></select></label>
            <p className="strategy-builder-result">Entrada gerada: <strong>{parity === 'even' ? 'ÍMPAR' : 'PAR'}</strong></p>
            {error && <p className="strategy-builder-error" role="alert">{error}</p>}
            <button className="button button-primary" type="submit"><Plus size={15} /> Adicionar estratégia</button>
          </form>
          <div className="strategy-custom-list">
            {strategies.map((strategy) => {
              const demo = readStrategyCyclePerformance('demo', strategy.id)
              const real = readStrategyCyclePerformance('real', strategy.id)
              const demoContracts = readStrategyContractPerformance('demo', strategy.id)
              const realContracts = readStrategyContractPerformance('real', strategy.id)
              return (
                <article className="strategy-custom-item" key={strategy.id}>
                  <label><input type="checkbox" checked={strategy.enabled} onChange={(event) => persist(strategies.map((item) => item.id === strategy.id ? { ...item, enabled: event.target.checked } : item))} /><strong>{strategy.name}</strong></label>
                  <span>DEMO · ciclos: {demo.accuracy === null ? 'Sem dados' : demo.accuracy.toFixed(1) + '%'} · {demo.wins} vitórias / {demo.losses} derrotas · {demo.completed} ciclos</span>
                   <span>DEMO · contratos: {demoContracts.accuracy === null ? 'Sem dados' : demoContracts.accuracy.toFixed(1) + '%'} · {demoContracts.wins} vitórias / {demoContracts.losses} derrotas · {demoContracts.completed} contratos</span>
                  <span>REAL · ciclos: {real.accuracy === null ? 'Sem dados' : real.accuracy.toFixed(1) + '%'} · {real.wins} vitórias / {real.losses} derrotas · {real.completed} ciclos</span>
                   <span>REAL · contratos: {realContracts.accuracy === null ? 'Sem dados' : realContracts.accuracy.toFixed(1) + '%'} · {realContracts.wins} vitórias / {realContracts.losses} derrotas · {realContracts.completed} contratos</span>
                  {!strategy.builtIn && <button type="button" className="strategy-delete" onClick={() => persist(strategies.filter((item) => item.id !== strategy.id))}><Trash2 size={14} /> Remover</button>}
                </article>
              )
            })}
          </div>
          
        </section>

        <section className="strategy-flow panel">
          <div className="panel-heading">
            <div className="panel-title">
              <span className="icon-box"><Layers3 size={18} aria-hidden="true" /></span>
              <div><h2>Como o conjunto trabalha</h2><p>Fluxo de seleção e leitura das regras</p></div>
            </div>
          </div>
          <div className="strategy-flow-steps">
            <div><span>01</span><strong>Observar</strong><p>Receber o último dígito de cada cotação.</p></div>
            <div><span>02</span><strong>Contar</strong><p>Contabilizar dígitos pares ou ímpares consecutivos.</p></div>
            <div><span>03</span><strong>Identificar</strong><p>Reconhecer o comprimento configurado para cada estratégia.</p></div>
            <div><span>04</span><strong>Executar</strong><p>Enviar a entrada correspondente pelo motor de negociação, respeitando os limites da sessão.</p></div>
          </div>
        </section>

        <aside className="strategy-safety">
          <ShieldCheck size={19} aria-hidden="true" />
          <p><strong>Controlo e segurança.</strong> A página apresenta as regras do motor. A execução continua dependente de uma sessão iniciada, dos limites de risco definidos e da confirmação da Deriv. As sequências não garantem resultados nem previsões do próximo dígito.</p>
        </aside>

        <div className="strategy-page-actions">
          <Link className="button button-outline" to="/backtest"><FlaskConical size={16} aria-hidden="true" /> Laboratório de backtest</Link>
          <Link className="button button-outline" to="/"><ArrowLeft size={16} aria-hidden="true" /> Voltar ao painel</Link>
          <Link className="button button-primary" to="/">Abrir negociação <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </main>
    </>
  )
}

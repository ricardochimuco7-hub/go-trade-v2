import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, CheckCircle2, Layers3, ShieldCheck, Target, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useMarket } from '../lib/use-market'
import { readDefaultMarket } from '../lib/app-preferences'
import { analyzeConfluence, readConfluenceMode, saveConfluenceMode, type ConfluenceMode } from '../lib/confluence-strategy'
import { readStrategies, saveStrategies, validateStrategy, readStrategyPerformance, readRecoveryMode, saveRecoveryMode, type RecoveryMode, type ParityStrategy } from '../lib/strategy-config'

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
  const market = useMarket(readDefaultMarket())
  const confluence = analyzeConfluence(market.ticks)
  const [confluenceMode, setConfluenceMode] = useState<ConfluenceMode>(() => readConfluenceMode())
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
            <p>Regras de sequência para identificar entradas de PAR ou ÍMPAR.</p>
          </div>
          <span className="strategy-page-status"><span className="status-dot" /> {strategies.length} estratégias definidas</span>
        </header>

        <section className="strategy-intro panel">
          <div className="strategy-intro-icon"><Target size={22} aria-hidden="true" /></div>
          <div>
            <h2>Estratégia de sequência</h2>
            <p>O robô acompanha os últimos dígitos das cotações e reconhece sequências consecutivas da mesma paridade. As quatro regras iniciais podem ser combinadas com novas sequências personalizadas, sem perder o controlo individual de cada uma.</p>
          </div>
        </section>


        <section className="panel confluence-panel" aria-labelledby="confluence-heading" style={{ padding: '1rem', marginBottom: '1rem' }}>
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Target size={18} /></span><div><h2 id="confluence-heading">Confluência 2h-8h</h2><p>Leitura de ticks da Deriv · {readDefaultMarket()} · atualização incremental</p></div></div>
            <span className={market.status === 'live' ? 'market-status is-live' : 'market-status'}><span className="status-dot" />{!market.historyReady ? 'A carregar 8h de histórico' : market.status === 'live' ? 'Dados ao vivo' : 'A recolher dados'}</span>
          </div>
          <p className="field-hint" style={{ marginBottom: '0.8rem' }}>Analisa somente as janelas de 2h, 3h, 4h, 5h, 6h e 8h. Os ticks recebidos ficam em cache local e o histórico é atualizado com novos ticks.</p>
          <fieldset className="strategy" style={{ border: 0, padding: 0, margin: '0 0 1rem' }}>
            <legend>Modo de entrada — escolhe apenas um</legend>
            <div className="strategy-select-list">
              {([
                ['matches', 'Matches', 'Acertar exatamente o dígito dominante.'],
                ['differs', 'Differs', 'Diferente do dígito dominante.'],
                ['parity', 'Par / Ímpar', 'Executar quando a mesma paridade dominar em 4/6 janelas.'],
              ] as [ConfluenceMode, string, string][]).map(([value, label, detail]) => (
                <label className="strategy-select-item" key={value}>
                  <input type="radio" name="confluence-mode" checked={confluenceMode === value} onChange={() => { setConfluenceMode(value); saveConfluenceMode(value) }} />
                  <span className="strategy-select-copy"><strong>{label}</strong><small>{detail}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="panel-heading">
            <div><h3>Confluência atual</h3><p className="field-hint">{!market.historyReady ? 'A carregar o histórico completo das últimas 8 horas.' : confluenceMode === 'parity' ? (confluence.dominantParity ? (confluence.dominantParity === 'even' ? 'PAR' : 'ÍMPAR') + ' domina em ' + confluence.parityAgreement + '/6 janelas' : 'Sem confluência. Aguardar.') : confluence.dominantDigit !== null ? 'Dígito ' + confluence.dominantDigit + ' dominante em ' + confluence.digitAgreement + '/6 janelas' : 'Sem confluência. Aguardar.'}</p></div>
            <strong style={{ color: (market.historyReady && (confluenceMode === 'parity' ? confluence.dominantParity !== null : confluence.dominantDigit !== null)) ? 'var(--accent)' : 'var(--muted)' }}>{!market.historyReady ? 'A CARREGAR' : (confluenceMode === 'parity' ? confluence.dominantParity !== null : confluence.dominantDigit !== null) ? 'SINAL DISPONÍVEL' : 'SEM SINAL'}</strong>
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
          <p className="field-hint" style={{ marginTop: '0.8rem' }}>Só existe sinal quando o mesmo dígito é o mais frequente em pelo menos 4 das 6 janelas. No modo Par/Ímpar, a mesma paridade precisa dominar em 4/6. Sem isso, o motor aguarda e não envia ordem.</p>
        </section>

        <section className="panel recovery-mode-panel" aria-labelledby="recovery-mode-heading" style={{ padding: '1rem', marginBottom: '1rem' }}>
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Layers3 size={18} /></span><div><h2 id="recovery-mode-heading">Modelo de recuperação da Camila</h2><p>Escolhe como a Camila deve agir depois de uma perda.</p></div></div>
          </div>
          <label className="field-label" htmlFor="recovery-mode-select">Modelo para testar</label>
          <select id="recovery-mode-select" value={recoveryMode} onChange={(event) => { const mode = event.target.value as RecoveryMode; setRecoveryMode(mode); saveRecoveryMode(mode) }}>
            <option value="confirmed">Modelo 1 — Gale por nova confirmação</option>
            <option value="automatic">Modelo 2 — Gale automático</option>
          </select>
          <p className="field-hint" style={{ marginTop: '0.75rem' }}>{recoveryMode === 'confirmed' ? 'Após uma perda, aguarda um novo sinal de PAR/ÍMPAR antes da entrada seguinte. Máximo de 3 entradas no ciclo.' : 'Após uma perda, repete automaticamente o mesmo sinal, sem esperar nova confirmação. Máximo de 3 entradas no ciclo.'} A vitória reinicia na stake inicial. A escolha fica guardada neste dispositivo.</p>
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
              <p>{rule.detail}</p>
            </article>
          ))}
        </section>


        <section className="panel strategy-builder" aria-labelledby="strategy-builder-heading">
          <div className="panel-heading">
            <div className="panel-title"><span className="icon-box"><Plus size={18} /></span><div><h2 id="strategy-builder-heading">Criar estratégias</h2><p>Adiciona regras personalizadas e escolhe quais o robô pode executar.</p></div></div>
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
              const demo = readStrategyPerformance('demo', strategy.id)
              const real = readStrategyPerformance('real', strategy.id)
              return (
                <article className="strategy-custom-item" key={strategy.id}>
                  <label><input type="checkbox" checked={strategy.enabled} onChange={(event) => persist(strategies.map((item) => item.id === strategy.id ? { ...item, enabled: event.target.checked } : item))} /><strong>{strategy.name}</strong></label>
                  <span>DEMO: {demo.accuracy === null ? 'Sem dados' : demo.accuracy.toFixed(1) + '%'} · {demo.completed} operações</span>
                  <span>REAL: {real.accuracy === null ? 'Sem dados' : real.accuracy.toFixed(1) + '%'} · {real.completed} operações</span>
                  {!strategy.builtIn && <button type="button" className="strategy-delete" onClick={() => persist(strategies.filter((item) => item.id !== strategy.id))}><Trash2 size={14} /> Remover</button>}
                </article>
              )
            })}
          </div>
          <p className="field-hint">A Confluência 2h-8h é uma estratégia adicional e pode ser ativada na lista acima, sem remover as regras existentes. Usa os mesmos níveis e multiplicador configurados no painel. Só executa em DEMO. As regras personalizadas desta versão usam sequências de paridade de 2 a 10 ticks. Podes ativar apenas uma ou combinar várias. A assertividade é calculada a partir dos resultados efetivos, separando DEMO e REAL.</p>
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
          <Link className="button button-outline" to="/"><ArrowLeft size={16} aria-hidden="true" /> Voltar ao painel</Link>
          <Link className="button button-primary" to="/">Abrir negociação <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </main>
    </>
  )
}

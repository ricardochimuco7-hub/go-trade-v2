import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, CheckCircle2, Layers3, ShieldCheck, Target } from 'lucide-react'

export const Route = createFileRoute('/estrategias')({ component: StrategiesPage })

const rules = [
  { id: '01', title: '3 pares consecutivos', sequence: ['PAR', 'PAR', 'PAR'], entry: 'ÍMPAR', detail: 'Após três últimos dígitos pares seguidos, o motor identifica uma entrada ÍMPAR.', tone: 'even' },
  { id: '02', title: '3 ímpares consecutivos', sequence: ['ÍMPAR', 'ÍMPAR', 'ÍMPAR'], entry: 'PAR', detail: 'Após três últimos dígitos ímpares seguidos, o motor identifica uma entrada PAR.', tone: 'odd' },
  { id: '03', title: '4 pares consecutivos', sequence: ['PAR', 'PAR', 'PAR', 'PAR'], entry: 'ÍMPAR', detail: 'A quarta ocorrência par corresponde ao gatilho de sequência longa para ÍMPAR.', tone: 'even' },
  { id: '04', title: '4 ímpares consecutivos', sequence: ['ÍMPAR', 'ÍMPAR', 'ÍMPAR', 'ÍMPAR'], entry: 'PAR', detail: 'A quarta ocorrência ímpar corresponde ao gatilho de sequência longa para PAR.', tone: 'odd' },
]

function StrategiesPage() {
  return (
    <>
      <header className="site-header">
        <div className="shell header-row">
          <Link className="brand" to="/" aria-label="Go Trade, voltar ao painel">
            <span className="brand-icon"><Layers3 size={20} strokeWidth={2.5} aria-hidden="true" /></span>
            <span>Go<span className="brand-accent"> Trade</span></span>
            <small className="brand-robot-name">Camila</small>
          </Link>
          <nav aria-label="Navegação principal">
            <Link to="/">Painel</Link>
            <Link to="/estrategias" className="nav-current"><Target size={15} aria-hidden="true" /> Estratégias</Link>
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
          <span className="strategy-page-status"><span className="status-dot" /> 4 regras definidas</span>
        </header>

        <section className="strategy-intro panel">
          <div className="strategy-intro-icon"><Target size={22} aria-hidden="true" /></div>
          <div>
            <h2>Estratégia de sequência</h2>
            <p>O robô acompanha os últimos dígitos das cotações e reconhece sequências consecutivas da mesma paridade. As quatro regras abaixo pertencem ao mesmo conjunto de estratégia.</p>
          </div>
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

        <section className="strategy-flow panel">
          <div className="panel-heading">
            <div className="panel-title">
              <span className="icon-box"><Layers3 size={18} aria-hidden="true" /></span>
              <div><h2>Como o conjunto trabalha</h2><p>Fluxo de leitura da sequência</p></div>
            </div>
          </div>
          <div className="strategy-flow-steps">
            <div><span>01</span><strong>Observar</strong><p>Receber o último dígito de cada cotação.</p></div>
            <div><span>02</span><strong>Contar</strong><p>Contabilizar dígitos pares ou ímpares consecutivos.</p></div>
            <div><span>03</span><strong>Identificar</strong><p>Reconhecer o gatilho de 3 ou 4 ocorrências.</p></div>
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

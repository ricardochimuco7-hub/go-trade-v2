import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ShieldCheck, Save, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { readRiskSettings, saveRiskSettings, resetRiskSettings, type RiskSettings } from '../lib/risk-settings'

export const Route = createFileRoute('/risco')({ component: RiskPage })

const fields: { key: keyof RiskSettings; label: string; hint: string; suffix?: string; integer?: boolean }[] = [
  { key: 'initial', label: 'Stake inicial', hint: 'Valor escolhido para a primeira entrada da sequência.', suffix: 'USD' },
  { key: 'maxSteps', label: 'Entradas por sequência', hint: 'Total de entradas por ciclo. O padrão de teste é 3 entradas: 1 inicial + 2 gales.', integer: true },
  { key: 'maxStake', label: 'Stake máxima', hint: 'Limite absoluto por operação. Se o próximo gale ultrapassar este valor, a sequência é encerrada.', suffix: 'USD' },
  { key: 'target', label: 'Take profit', hint: 'A sessão pausa ao atingir este objetivo de lucro.', suffix: 'USD' },
  { key: 'limit', label: 'Stop loss', hint: 'A sessão pausa ao atingir este limite de perda.', suffix: 'USD' },
]

function RiskPage() {
  const [settings, setSettings] = useState<RiskSettings>(() => readRiskSettings())
  const [saved, setSaved] = useState(false)
  function update(key: keyof RiskSettings, value: string) {
    setSettings((current) => ({ ...current, [key]: value }))
    setSaved(false)
  }
  function save() {
    saveRiskSettings(settings)
    setSaved(true)
  }
  function reset() {
    setSettings(resetRiskSettings())
    setSaved(true)
  }
  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><BrandMark /></span><span>Go<span className="brand-accent"> Trade</span></span><small className="brand-robot-name">Camila</small></Link>
      <nav aria-label="Navegação principal">
        <a href="/#painel">Painel</a><a href="/negociar">Negociar</a><Link to="/estrategias">Estratégias</Link><Link to="/risco" className="nav-current">Gestão de risco</Link><Link to="/historico">Histórico</Link><Link to="/configuracoes">Configurações</Link>
      </nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={16}/> Painel</Link>
    </div></header>
    <main className="shell dashboard section-page">
      <header className="dashboard-heading"><div><span className="section-eyebrow">GO TRADE V2 / PROTEÇÃO</span><h1>Gestão de risco</h1><p>Escolhe a stake inicial e define os limites de Take Profit e Stop Loss.</p></div><span className="market-status is-live"><ShieldCheck size={15}/> Controlos de proteção</span></header>
      <section className="risk-warning panel"><ShieldCheck size={22}/><div><strong>As proteções são obrigatórias.</strong><p>O robô só inicia com stake, entradas por sequência, stake máxima, take profit e stop loss válidos. Após uma perda, os gales são executados automaticamente com o mesmo sinal. Uma vitória ou o fim dos níveis encerra a recuperação e faz a Camila aguardar uma nova confirmação.</p></div></section>
      <section className="panel section-card">
        <div className="panel-heading"><div className="panel-title"><span className="icon-box"><ShieldCheck size={19}/></span><div><h2>Parâmetros de risco do robô</h2><p>Define a stake inicial, o total de entradas do ciclo, a stake máxima e os limites da sessão. O fator de progressão é 2,2.</p></div></div></div>
        <div className="risk-fields">
          {fields.map((field) => <label className="field" key={field.key}><span>{field.label}</span><div className="input-wrap"><input inputMode={field.integer ? 'numeric' : 'decimal'} value={settings[field.key]} placeholder={field.key === 'target' || field.key === 'limit' ? 'Obrigatório para iniciar' : '0,00'} onChange={(event) => update(field.key, event.target.value)}/>{field.suffix && <small>{field.suffix}</small>}</div><small className="field-hint">{field.hint}</small></label>)}
        </div>
        <div className="risk-actions"><button className="button button-primary" type="button" onClick={save}><Save size={16}/> Guardar limites</button><button className="button button-outline" type="button" onClick={reset}><RotateCcw size={15}/> Restaurar valores padrão</button>{saved && <span className="save-confirmation" role="status">Configurações guardadas neste dispositivo.</span>}</div>
      </section>
      <section className="risk-explainer"><h2>Como funciona o ciclo</h2><div className="risk-explainer-grid"><article className="panel"><strong>Níveis definidos por ti</strong><p>Escolhe o total de entradas por ciclo. Com 3 entradas, são 1 entrada inicial e até 2 gales. O número total pode ser ajustado por ti. O fator de progressão é 2,2.</p></article><article className="panel"><strong>Reinício automático</strong><p>Depois do último nível escolhido, a Camila regressa à stake inicial e continua o ciclo.</p></article><article className="panel"><strong>Limites da sessão</strong><p>O robô para ao atingir o Take Profit ou o Stop Loss, ou quando o saldo disponível não cobre a próxima entrada.</p></article></div></section>
      <p className="field-hint">A gestão de risco reduz a exposição, mas não elimina a possibilidade de perdas. Não existe garantia de lucro.</p>
    </main>
  </>
}

import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Settings2, ShieldCheck, Activity, Save } from 'lucide-react'
import { useState } from 'react'
import { VOLATILITY_MARKETS, type VolatilitySymbol } from '../lib/deriv'
import { readDefaultMarket, saveDefaultMarket } from '../lib/app-preferences'
import { readStrategies } from '../lib/strategy-config'
import { readRiskSettings } from '../lib/risk-settings'

export const Route = createFileRoute('/configuracoes')({ component: SettingsPage })

function SettingsPage() {
  const [market, setMarket] = useState<VolatilitySymbol>(() => readDefaultMarket())
  const [saved, setSaved] = useState(false)
  const strategies = readStrategies()
  const risk = readRiskSettings()
  function save() { saveDefaultMarket(market); setSaved(true) }
  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><BrandMark /></span><span>Go<span className="brand-accent"> Trade</span></span><small className="brand-robot-name">Camila</small></Link>
      <nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/negociar">Negociar</Link><Link to="/estrategias">Estratégias</Link><Link to="/risco">Gestão de risco</Link><Link to="/historico">Histórico</Link><Link to="/configuracoes" className="nav-current">Configurações</Link></nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={16}/> Painel</Link>
    </div></header>
    <main className="shell dashboard section-page">
      <header className="dashboard-heading"><div><span className="section-eyebrow">GO TRADE V2 / PREFERÊNCIAS</span><h1>Configurações</h1><p>Preferências gerais do terminal, mercado e estado das proteções.</p></div><span className="market-status"><Settings2 size={15}/> Preferências locais</span></header>
      <section className="panel section-card">
        <div className="panel-heading"><div className="panel-title"><span className="icon-box"><Activity size={19}/></span><div><h2>Mercado padrão</h2><p>Mercado selecionado automaticamente ao abrir o painel.</p></div></div></div>
        <label className="field"><span>Índice de volatilidade</span><div className="input-wrap"><select value={market} onChange={(event) => { setMarket(event.target.value as VolatilitySymbol); setSaved(false) }}>{VOLATILITY_MARKETS.map((item) => <option key={item.symbol} value={item.symbol}>{item.label} · {item.symbol}</option>)}</select></div></label>
        <div className="risk-actions"><button className="button button-primary" type="button" onClick={save}><Save size={16}/> Guardar preferência</button>{saved && <span className="save-confirmation" role="status">Mercado padrão guardado.</span>}</div>
      </section>
      <section className="settings-overview">
        <article className="panel"><span className="icon-box"><ShieldCheck size={18}/></span><h2>Autenticação Deriv</h2><p>O acesso é feito pelo OAuth oficial com PKCE. O endereço de retorno é o domínio HTTPS onde o terminal está aberto. Regista separadamente o endereço exato de cada ambiente (pré-visualização e produção) na aplicação Go Trade da Deriv.</p><small>As credenciais não são exibidas nesta página.</small></article>
        <article className="panel"><span className="icon-box"><Activity size={18}/></span><h2>Estratégias</h2><p>{strategies.length} regras guardadas no navegador, incluindo regras personalizadas.</p><Link to="/estrategias">Gerir estratégias →</Link></article>
        <article className="panel"><span className="icon-box"><ShieldCheck size={18}/></span><h2>Gestão de risco</h2><p>Stake {risk.initial || 'não definida'} · multiplicador {risk.multiplier}× · {risk.maxSteps} passos máximos.</p><Link to="/risco">Rever limites →</Link></article>
      </section>
      <p className="field-hint">As preferências e estratégias são guardadas neste navegador. Ao mudar de dispositivo ou limpar os dados do navegador, será necessário configurá-las novamente.</p>
    </main>
  </>
}

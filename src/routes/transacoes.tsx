import { BrandMark } from '../components/brand-mark'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Wallet } from 'lucide-react'

export const Route = createFileRoute('/transacoes')({ component: TransactionsPage })

function TransactionsPage() {
  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><BrandMark /></span><span>Go<span className="brand-accent"> Trade</span></span><small className="brand-robot-name">Camila</small></Link>
      <nav aria-label="Navegação principal">
        <Link to="/">Painel</Link><Link to="/negociar">Negociar</Link><Link to="/estrategias">Estratégias</Link><Link to="/risco">Gestão de risco</Link><Link to="/historico">Histórico</Link><Link to="/transacoes" className="nav-current"><Wallet size={15} aria-hidden="true" /> Transações</Link><Link to="/configuracoes">Configurações</Link>
      </nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={16} aria-hidden="true" /> Painel</Link>
    </div></header>
    <main className="shell dashboard section-page">
      <header className="dashboard-heading">
        <div><span className="section-eyebrow">GO TRADE V2 / CONTA</span><h1>Transações</h1><p>Escolhe a operação que pretendes realizar na tua conta Deriv.</p></div>
        <span className="market-status"><Wallet size={15} aria-hidden="true" /> Caixa Deriv</span>
      </header>
      <section className="settings-overview" aria-label="Operações de conta">
        <article className="panel section-card">
          <span className="icon-box"><ArrowDownToLine size={20} aria-hidden="true" /></span>
          <h2>Depositar</h2>
          <p>Adicionar fundos à tua conta através dos métodos disponíveis na Deriv.</p>
          <a className="button button-primary" href="https://app.deriv.com/cashier/deposit" target="_blank" rel="noopener noreferrer">Ir para depósito <ArrowDownToLine size={16} aria-hidden="true" /></a>
        </article>
        <article className="panel section-card">
          <span className="icon-box"><ArrowUpFromLine size={20} aria-hidden="true" /></span>
          <h2>Saque</h2>
          <p>Solicitar a retirada de fundos e acompanhar as opções disponíveis na Deriv.</p>
          <a className="button button-outline" href="https://app.deriv.com/cashier/withdrawal" target="_blank" rel="noopener noreferrer">Ir para saque <ArrowUpFromLine size={16} aria-hidden="true" /></a>
        </article>
      </section>
      <p className="field-hint">Os depósitos e saques são processados diretamente pela Deriv. Os métodos e requisitos apresentados dependem da tua conta.</p>
    </main>
  </>
}

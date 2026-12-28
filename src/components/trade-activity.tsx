import type { Trade } from '../lib/trading'

function formatAmount(value: number, currency: string) {
  try {
    return new Intl.NumberFormat('pt-PT', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
  } catch {
    return value.toFixed(2) + ' ' + currency
  }
}

function formatTime(value: number) {
  return new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value))
}

function contractLabel(type: Trade['type']) {
  if (type === 'DIGITEVEN') return 'PAR'
  if (type === 'DIGITODD') return 'ÍMPAR'
  return type
}

export function TradeActivityList({ trades, currency, title: _title }: { trades: Trade[]; currency: string; title: string }) {
  return (
    <section className="panel history-panel trade-activity" aria-label="Histórico de operações">
      <header className="panel-heading">
        <div className="panel-title">
          <div>
            <h2>Histórico de operações</h2>
            <p>Contratos encerrados nesta sessão</p>
          </div>
        </div>
        <span className="market-status">{trades.length} operações</span>
      </header>
      <div className="trade-table">
        <table>
          <thead>
            <tr><th>Hora</th><th>Tipo</th><th>Stake</th><th>Resultado</th></tr>
          </thead>
          <tbody>
            {trades.length === 0 ? (
              <tr><td colSpan={4}><div className="history-empty"><p>Nenhuma operação nesta sessão</p></div></td></tr>
            ) : trades.slice().reverse().map((item) => (
              <tr key={item.id}>
                <td>{formatTime(item.time)}</td>
                <td>{contractLabel(item.type)}</td>
                <td>{formatAmount(item.stake, currency)}</td>
                <td className={item.profit > 0 ? 'positive' : item.profit < 0 ? 'negative' : ''}>
                  {item.profit > 0 ? 'GANHO' : item.profit < 0 ? 'PERDA' : 'EMPATE'} · {formatAmount(item.profit, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

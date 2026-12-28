import type { Trade } from '../lib/trading'

function formatAmount(value: number, currency: string) {
  try { return new Intl.NumberFormat('pt-PT', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value) }
  catch { return value.toFixed(2) + ' ' + currency }
}

function formatDate(value: number) {
  return new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value))
}

function contractLabel(type: Trade['type']) {
  if (type === 'DIGITEVEN') return 'PAR'
  if (type === 'DIGITODD') return 'ÍMPAR'
  return type
}

export function TradeActivityList({ trades, currency, title }: { trades: Trade[]; currency: string; title: string }) {
  return (
    <section className="ai-score-section trade-activity" aria-label={title}>
      <div className="ai-score-section-heading"><h3>{title}</h3><span>{trades.length} entradas</span></div>
      {trades.length === 0 ? <p className="field-hint">As entradas concluídas aparecerão aqui, com stake, nível de recuperação e resultado.</p> : (
        <div className="ai-score-history">
          {trades.map((item) => (
            <article className="ai-score-history-row trade-activity-row" key={item.id}>
              <strong>{formatDate(item.time)} · {contractLabel(item.type)}</strong>
              <span>Stake: {formatAmount(item.stake, currency)} · Nível {item.step ?? 1}</span>
              <small className={item.profit > 0 ? 'trade-result-positive' : item.profit < 0 ? 'trade-result-negative' : ''}>{item.profit > 0 ? 'GANHO' : item.profit < 0 ? 'PERDA' : 'EMPATE'} · {formatAmount(item.profit, currency)}{item.strategyId ? ' · ' + item.strategyId : ''}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

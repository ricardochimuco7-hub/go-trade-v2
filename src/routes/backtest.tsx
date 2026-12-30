import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, FlaskConical, ShieldCheck } from 'lucide-react'
import { useMemo } from 'react'
import { useMarket } from '../lib/use-market'
import { readDefaultMarket } from '../lib/app-preferences'
import { optimizeParityStrategies } from '../lib/strategy-optimizer'

export const Route = createFileRoute('/backtest')({ component: BacktestPage })

function BacktestPage() {
  const market = useMarket(readDefaultMarket())
  const report = useMemo(() => optimizeParityStrategies(market.ticks), [market.ticks])
  const best = report.best

  return (
    <main className="shell dashboard strategies-page">
      <header className="dashboard-heading">
        <div>
          <span className="section-eyebrow">GO TRADE V2 / LABORATÓRIO</span>
          <h1>Backtest e otimização</h1>
          <p>Pesquisa de parâmetros com validação cronológica fora da amostra.</p>
        </div>
        <Link className="button button-outline" to="/estrategias"><ArrowLeft size={16} /> Estratégias</Link>
      </header>

      <section className="panel" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <div className="panel-heading">
          <div className="panel-title">
            <span className="icon-box"><FlaskConical size={18} /></span>
            <div><h2>Teste de parâmetros</h2><p>Mercado: {readDefaultMarket()} · {market.status === 'live' ? 'dados ao vivo' : 'ligação em atualização'}</p></div>
          </div>
          <span className="market-status">{market.historyReady ? 'Histórico disponível' : 'A recolher histórico'}</span>
        </div>
        <p>Ticks analisados: <strong>{report.sampleTicks.toLocaleString('pt-PT')}</strong>. A amostra é dividida cronologicamente: 70% para pesquisa e 30% para validação. Só são apresentados candidatos com pelo menos 10 ciclos completos em cada parte.</p>
        {report.status === 'insufficient-data' && <p className="field-hint">Ainda não existem ticks suficientes. Mantém esta página aberta até a amostra crescer.</p>}
        {report.status === 'insufficient-validation-samples' && <p className="field-hint">A amostra já existe, mas não produziu ciclos suficientes para uma comparação honesta. Não será apresentada uma percentagem enganadora.</p>}
        {best && (
          <div className="strategy-intro panel">
            <div className="strategy-intro-icon"><FlaskConical size={22} /></div>
            <div>
              <h2>Melhor candidato na validação</h2>
              <p><strong>{best.sequenceLength} {best.triggerParity === 'even' ? 'pares' : 'ímpares'} → {best.triggerParity === 'even' ? 'ÍMPAR' : 'PAR'}</strong> · até {best.martingaleLevels - 1} recuperações</p>
              <p>Validação: <strong>{best.validation.accuracy?.toFixed(1)}%</strong> · {best.validation.wins} vitórias / {best.validation.losses} derrotas · {best.validation.cycles} ciclos</p>
              <p>Pesquisa: {best.train.accuracy?.toFixed(1)}% · {best.train.cycles} ciclos</p>
              <p>Filtro: <strong>{{ none: 'Sem filtro', legacy: 'Confluência 2h–8h', ticks: 'Confluência por ticks', both: 'As duas Confluências' }[best.filter]}</strong> · força mínima {best.minimumConfluence}/6</p>
              <p>Operações simuladas na validação: {best.validation.operations}</p>
              <p className="field-hint">Este é um candidato experimental. Não altera nem ativa automaticamente as estratégias da Camila.</p>
            </div>
          </div>
        )}
      </section>

      <section className="panel" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <div className="panel-heading"><div><h2>Comparação dos candidatos</h2><p>Ordenados pelo resultado de validação e pela estabilidade entre amostras.</p></div></div>
        <div className="trade-table">
          <table>
            <thead><tr><th>Regra</th><th>Filtro</th><th>Gales</th><th>Pesquisa</th><th>Validação</th><th>Ciclos validados</th></tr></thead>
            <tbody>
              {report.candidates.slice(0, 12).map((candidate, index) => (
                <tr key={candidate.filter + candidate.triggerParity + candidate.sequenceLength + '-' + candidate.martingaleLevels + '-' + candidate.minimumConfluence}>
                  <td>{candidate.sequenceLength} {candidate.triggerParity === 'even' ? 'pares → ÍMPAR' : 'ímpares → PAR'}{index === 0 ? ' · melhor' : ''}</td>
                  <td>{{ none: 'Nenhum', legacy: '2h–8h', ticks: 'Ticks', both: 'Ambas' }[candidate.filter]}{candidate.filter === 'legacy' || candidate.filter === 'both' ? ' · ' + candidate.minimumConfluence + '/6' : ''}</td>\n                  <td>{candidate.martingaleLevels - 1}</td>
                  <td>{candidate.train.accuracy?.toFixed(1)}%</td>
                  <td><strong>{candidate.validation.accuracy?.toFixed(1)}%</strong></td>
                  <td>{candidate.validation.cycles}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.candidates.length === 0 && <p className="field-hint">Sem candidatos validados nesta amostra.</p>}
      </section>

      <aside className="strategy-safety">
        <ShieldCheck size={19} />
        <p><strong>Limites deste teste.</strong> Este laboratório compara as regras PAR/ÍMPAR sem filtro, com Confluência 2h–8h, com Confluência por ticks e com ambas em conjunto. A validação usa os ticks mais recentes, mantendo os anteriores apenas como aquecimento dos indicadores. O backtest é uma simulação histórica, não uma previsão nem garantia de lucro. Não uses o resultado isoladamente para operar com dinheiro real.</p>
      </aside>
    </main>
  )
}

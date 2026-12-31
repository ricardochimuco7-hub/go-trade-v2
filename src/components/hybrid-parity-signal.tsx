import { useEffect, useMemo, useState } from 'react'
import { lastDigit } from '../lib/use-market'
import type { Tick, Account } from '../lib/deriv'
import { currencyDecimals, type TradingState } from '../lib/trading'

type Side = 'PAR' | 'ÍMPAR'
type Sample = { epoch: number; digit: number }
type Entry = { epoch: number; side: Side; confidence: number; digit: number; result: 'SG' | 'G1' | 'G2' | 'G3' | 'PERDEU' }

const isEven = (digit: number) => digit % 2 === 0
const pct = (n: number, d: number) => d ? (n * 100) / d : 0
const clock = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function bucketSamples(ticks: Tick[]): Sample[] {
  const buckets = new Map<number, Sample>()
  for (const tick of ticks) {
    const digit = lastDigit(tick)
    const slot = Math.floor(tick.epoch / 20) * 20
    buckets.set(slot, { epoch: slot, digit })
  }
  return [...buckets.values()].sort((a, b) => a.epoch - b.epoch)
}

export function HybridParitySignal({
  ticks, account, trade, onStartAI, onStopAI, onSignalReady, feedLive,
}: {
  ticks: Tick[]
  account: Account | null
  trade: TradingState | null
  onStartAI: (initial: number, target: number, limit: number) => boolean
  onStopAI: () => void
  onSignalReady: (side: Side, slotEpoch: number) => void
  feedLive: boolean
}) {
  const [windowSize, setWindowSize] = useState(20)
  const [recentOnly, setRecentOnly] = useState(true)
  const [accumulate, setAccumulate] = useState(false)
  const [keepHours, setKeepHours] = useState(6)
  const [sound, setSound] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [threshold, setThreshold] = useState('Automático (recomendado)')
  const [exclude, setExclude] = useState(false)
  const [excludeMin, setExcludeMin] = useState(60)
  const [excludeMax, setExcludeMax] = useState(70)
  const [blockRun, setBlockRun] = useState(false)
  const [runCount, setRunCount] = useState(4)
  const [virtualLoss, setVirtualLoss] = useState(false)
  const [virtualCount, setVirtualCount] = useState(2)
  const [zeroRule, setZeroRule] = useState('Automático (a IA decide)')
  const [secondRule, setSecondRule] = useState('Todos os segundos (:00 · :20 · :40)')
  const [keepAwake, setKeepAwake] = useState(false)
  const [scoreResetAt, setScoreResetAt] = useState(0)
  const [aiInitial, setAiInitial] = useState('1,00')
  const [aiTarget, setAiTarget] = useState('')
  const [aiLimit, setAiLimit] = useState('')
  const [aiConfirm, setAiConfirm] = useState(false)
  const aiRunning = trade?.mode === 'running' || trade?.mode === 'stopping'
  const aiReady = Boolean(feedLive && account && trade?.connection === 'ready' && trade.mode === 'idle')
  const aiAmount = (value: string) => /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.replace(',', '.')) : NaN
  const aiInitialValue = aiAmount(aiInitial)
  const aiTargetValue = aiAmount(aiTarget)
  const aiLimitValue = aiAmount(aiLimit)
  const aiDecimals = currencyDecimals(account?.currency ?? 'USD')
  const aiAmountsValid = [aiInitialValue, aiTargetValue, aiLimitValue].every(value => Number.isFinite(value) && value > 0 && Math.round(value * 10 ** aiDecimals) / 10 ** aiDecimals === value) &&
    Boolean(account && aiInitialValue <= account.balance)
  const samples = useMemo(() => bucketSamples(ticks), [ticks])
  const visible = useMemo(() => {
    const base = accumulate ? samples.filter(s => s.epoch >= Math.floor(Date.now() / 1000) - keepHours * 3600) : samples
    return recentOnly ? base.slice(-windowSize) : base
  }, [samples, windowSize, accumulate, keepHours, recentOnly])
  const even = visible.filter(s => isEven(s.digit)).length
  const odd = visible.length - even
  const confidence = visible.length ? Math.max(even, odd) / visible.length * 100 : 0
  const side: Side | null = even === odd || !visible.length ? null : even > odd ? 'PAR' : 'ÍMPAR'
  const latest = visible.at(-1)
  const now = Math.floor(Date.now() / 1000)
  const next = (Math.floor(now / 20) + 1) * 20
  const nextTwo = next + 20
  const localOffset = -new Date().getTimezoneOffset() / 60
  const fmtOffset = `UTC${localOffset >= 0 ? '+' : ''}${localOffset}`
  const [nowMs, setNowMs] = useState(Date.now())
  useEffect(() => { const id = window.setInterval(() => setNowMs(Date.now()), 250); return () => window.clearInterval(id) }, [])
  const displayNow = new Date(nowMs).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const digitCounts = Array.from({ length: 10 }, (_, digit) => visible.filter(s => s.digit === digit).length)
  const digitPcts = digitCounts.map(n => pct(n, visible.length))
  const hottest = digitCounts.reduce((best, n, i) => n > digitCounts[best] ? i : best, 0)
  const coldest = digitCounts.reduce((best, n, i) => n < digitCounts[best] ? i : best, 0)
  const delays = Array.from({ length: 10 }, (_, digit) => {
    const index = [...visible].reverse().findIndex(s => s.digit === digit)
    return index < 0 ? visible.length : index
  })
  const mostDelayed = delays.reduce((best, n, i) => n > delays[best] ? i : best, 0)
  const streak = (() => {
    if (!latest) return 0
    const parity = isEven(latest.digit)
    let count = 0
    for (const sample of [...visible].reverse()) { if (isEven(sample.digit) !== parity) break; count++ }
    return count
  })()
  const thresholdValue = threshold === 'Automático (recomendado)' ? 0 : Number(threshold.match(/\d+/)?.[0] ?? 0)
  const exactThreshold = threshold.startsWith('60% —')
  const zeroCount = side === 'PAR' ? [1,3,5,7,9].filter(d => !visible.some(s => s.digit === d)).length : [0,2,4,6,8].filter(d => !visible.some(s => s.digit === d)).length
  const requiredZeros = zeroRule === 'Automático (a IA decide)' ? 0 : Number(zeroRule.match(/\d+/)?.[0] ?? 0)
  const secondAllowed = secondRule === 'Todos os segundos (:00 · :20 · :40)' || (secondRule === 'Somente :00' && next % 60 === 0) || (secondRule === 'Somente :20' && next % 60 === 20) || (secondRule === 'Somente :40' && next % 60 === 40)
  const filtered = (thresholdValue > 0 && (exactThreshold ? Math.round(confidence) !== thresholdValue : confidence < thresholdValue)) || (exclude && confidence >= excludeMin && confidence <= excludeMax) || (blockRun && streak >= runCount) || (requiredZeros > 0 && zeroCount < requiredZeros) || !secondAllowed
  const signal = side && !filtered ? side : null
  useEffect(() => {
    if (aiRunning && feedLive && signal && secondAllowed) onSignalReady(signal, next)
  }, [signal, next, secondAllowed, onSignalReady, feedLive, aiRunning])
  const entries = useMemo<Entry[]>(() => {
    const rows: Entry[] = []
    let nextAvailable = windowSize
    for (let i = windowSize; i < samples.length; i++) {
      if (i < nextAvailable) continue
      const prior = samples.slice(i - windowSize, i)
      const p = prior.filter(s => isEven(s.digit)).length
      if (p === prior.length / 2) continue
      const selected: Side = p > prior.length / 2 ? 'PAR' : 'ÍMPAR'
      const conf = Math.max(p, prior.length - p) / prior.length * 100
      let result: Entry['result'] | null = null
      let resultIndex = -1
      for (let gale = 0; gale < 4 && i + gale < samples.length; gale++) {
        if ((selected === 'PAR') === isEven(samples[i + gale].digit)) {
          result = (['SG','G1','G2','G3'] as const)[gale]
          resultIndex = i + gale
          break
        }
      }
      // Só fecha PERDEU quando os quatro resultados do ciclo já existem.
      if (result === null && i + 3 >= samples.length) break
      if (result === null) {
        result = 'PERDEU'
        resultIndex = i + 3
      }
      rows.push({ epoch: samples[i].epoch, side: selected, confidence: conf, digit: samples[resultIndex].digit, result })
      // Impede que os dígitos consumidos num gale sejam reutilizados noutra entrada.
      nextAvailable = resultIndex + 1
    }
    return rows.slice(-100).reverse()
  }, [samples, windowSize])
  const sessionEntries = entries.filter(e => e.epoch > scoreResetAt)
  const wins = sessionEntries.filter(e => e.result !== 'PERDEU').length
  const totalWins = entries.filter(e => e.result !== 'PERDEU').length
  const totalLosses = entries.filter(e => e.result === 'PERDEU').length
  const losses = sessionEntries.length - wins
  const sg = sessionEntries.filter(e => e.result === 'SG').length
  const g1 = sessionEntries.filter(e => e.result === 'G1').length
  const g2 = sessionEntries.filter(e => e.result === 'G2').length
  const g3 = sessionEntries.filter(e => e.result === 'G3').length
  const recent = entries.slice(0, 40)
  const recentWins = recent.filter(e => e.result !== 'PERDEU').length
  const evenPct = pct(even, visible.length)
  const oddPct = pct(odd, visible.length)

  return <section className="panel hybrid-signal" aria-label="Sinal IA — Par e Ímpar">
    <header className="panel-heading"><div><span className="mode-kicker">GO TRADE V2 / 03</span><h2>Sinal IA — PAR / ÍMPAR</h2><p>Estratégia de frequência por maioria da janela observada.</p></div><span className="market-status is-live"><span className="status-dot" /> AO VIVO</span></header>
    <div className="hybrid-clock">{displayNow} / HORÁRIO DO APARELHO ({fmtOffset})</div>
    <div className="hybrid-settings">
      <label className="hybrid-check"><input type="checkbox" checked={recentOnly} onChange={e => setRecentOnly(e.target.checked)} /> SÓ AS ÚLTIMAS RODADAS — analisar apenas os dígitos que estão saindo agora (sem puxar todo o histórico do feed)</label>
      <label className="hybrid-range">USAR AS ÚLTIMAS <strong>{windowSize}</strong> RODADAS<input type="range" min="10" max="100" step="10" value={windowSize} onChange={e => setWindowSize(Number(e.target.value))} /></label>
      <p className="field-hint">Usando as últimas {windowSize} rodadas · {visible.length} em tela</p>
      <label className="hybrid-check"><input type="checkbox" checked={accumulate} onChange={e => setAccumulate(e.target.checked)} /> ACUMULAR HISTÓRICO — somar as horas anteriores para ter mais amostra</label>
      {accumulate ? <div className="hybrid-inline"><label>Manter as últimas <input type="number" min="1" max="24" value={keepHours} onChange={e => setKeepHours(Math.max(1, Number(e.target.value)))} /> horas</label><button className="button button-outline" onClick={() => setAccumulate(false)}>Limpar</button></div> : <p className="field-hint">DESLIGADO</p>}
    </div>
    {!minimized && <>
      <div className={`hybrid-signal-card ${signal === 'PAR' ? 'is-par' : signal === 'ÍMPAR' ? 'is-odd' : ''}`}>
        <span>IA ANALISANDO O MERCADO</span><strong>{signal ?? 'AGUARDAR'}</strong><b>Confiança: {confidence.toFixed(1)}%</b>
        <p>ENTRADA NA PRÓXIMA RODADA · {clock(next)} · próximas: {clock(nextTwo)} · {clock(nextTwo + 20)}</p>
        <div className="hybrid-warning">{signal ? `Prepare-se para ${signal} — entrar em ${Math.max(0, next - Math.floor(now))}s` : 'Sem maioria ou filtro ativo — aguardar'}</div>
        <label className="hybrid-check"><input type="checkbox" checked={sound} onChange={e => setSound(e.target.checked)} /> Aviso sonoro ao entrar</label>
        <button className="button button-outline" onClick={() => setMinimized(true)}>Minimizar</button>
      </div>
      <section className="hybrid-subpanel"><h3>PROBABILIDADE — PAR x ÍMPAR</h3><div className="hybrid-prob"><span>PAR {evenPct.toFixed(1)}%</span><span>ÍMPAR {oddPct.toFixed(1)}%</span></div><div className="hybrid-probbar"><i style={{ width: `${evenPct}%` }} /><b style={{ width: `${oddPct}%` }} /></div><p>Soma {oddPct >= evenPct ? 'ÍMPARES' : 'PARES'} {Math.max(oddPct, evenPct).toFixed(1)}% contra {Math.min(oddPct, evenPct).toFixed(1)}% — maior frequência observada: {side ?? 'empate'}.</p></section>
    </>}
    {minimized && <button className="button button-outline" onClick={() => setMinimized(false)}>Expandir sinal</button>}
    <section className="hybrid-subpanel ai-execution-panel">
      <h3>EXECUÇÃO INDEPENDENTE — SINAL IA</h3>
      <p>Este controlo pertence à IA. Não inicia nem altera o Robô.</p>
      <div className={aiRunning ? 'ai-execution-status is-active' : 'ai-execution-status'} role="status">
        <span className="status-dot" />
        {trade?.mode === 'stopping' ? 'IA A PARAR — a aguardar o contrato atual' : aiRunning ? 'IA ATIVA — a analisar e executar sinais' : 'IA DESATIVADA — execução parada'}
      </div>
      <div className="ai-execution-fields">
        <label>Stake inicial ({account?.currency ?? 'moeda da conta'})
          <input inputMode="decimal" value={aiInitial} disabled={aiRunning} onChange={event => setAiInitial(event.target.value)} />
        </label>
        <label>Meta de lucro ({account?.currency ?? 'moeda da conta'})
          <input inputMode="decimal" value={aiTarget} disabled={aiRunning} onChange={event => setAiTarget(event.target.value)} placeholder="Definida por ti" />
        </label>
        <label>Stop Loss ({account?.currency ?? 'moeda da conta'})
          <input inputMode="decimal" value={aiLimit} disabled={aiRunning} onChange={event => setAiLimit(event.target.value)} placeholder="Definido por ti" />
        </label>
      </div>
      <p className="field-hint">Progressão da IA: multiplicador 2×, até G3 (1×, 2×, 4×, 8×). A meta e o Stop Loss são definidos pelo operador. A conta selecionada ({account?.account_type === 'real' ? 'REAL' : account ? 'DEMO' : 'não ligada'}) será utilizada.</p>
      {trade?.error && <p className="bot-note" role="alert">{trade.error}</p>}
      {trade?.notice && <p className="bot-note" role="status">{trade.notice}</p>}
      {aiRunning ? (
        <button type="button" className="button button-danger bot-action" onClick={onStopAI}>■ DESATIVAR SINAIS IA</button>
      ) : (
        <button type="button" className="button button-primary bot-action" disabled={!aiReady || !aiAmountsValid} onClick={() => setAiConfirm(true)}>▶ ATIVAR SINAIS IA</button>
      )}
      {!aiReady && !aiRunning && <p className="field-hint">{!feedLive ? 'Feed de mercado indisponível — a IA não pode iniciar.' : 'Liga a Deriv e aguarda a ligação da conta para ativar.'}</p>}
      {aiConfirm && (
        <div className="ai-confirm" role="dialog" aria-modal="true" aria-label="Confirmar execução da IA">
          <h3>CONFIRMAR ATIVAÇÃO DA IA</h3>
          <p>Mercado: {account ? account.account_type.toUpperCase() : '—'} · {account?.currency ?? '—'}</p>
          <p>Sinal atual: {signal ?? 'A aguardar sinal válido'} · confiança {confidence.toFixed(1)}%</p>
          <p>Stake inicial: {aiInitial} {account?.currency}</p>
          <p>Gales: G1 {aiInitialValue * 2} · G2 {aiInitialValue * 4} · G3 {aiInitialValue * 8} {account?.currency}</p>
          <p>Meta: {aiTarget} {account?.currency} · Stop Loss: {aiLimit} {account?.currency}</p>
          {account?.account_type === 'real' && <p className="ai-real-warning">ATENÇÃO: a IA vai enviar contratos numa conta REAL, usando dinheiro real. Podes perder dinheiro.</p>}
          <div className="hybrid-inline">
            <button type="button" className="button button-outline" onClick={() => setAiConfirm(false)}>Cancelar</button>
            <button type="button" className="button button-primary" onClick={() => { if (onStartAI(aiInitialValue, aiTargetValue, aiLimitValue)) setAiConfirm(false) }}>Confirmar e ativar</button>
          </div>
        </div>
      )}
    </section>
    <section className="hybrid-subpanel"><h3>ASSERTIVIDADE DA IA</h3><strong className="hybrid-score">{entries.length ? pct(totalWins, entries.length).toFixed(1) : '—'}%</strong><p>TOTAL ({entries.length} sinais): {totalWins} GANHOU · {totalLosses} PERDEU | SG {entries.filter(e => e.result === 'SG').length} · G1 {entries.filter(e => e.result === 'G1').length} · G2 {entries.filter(e => e.result === 'G2').length} · G3 {entries.filter(e => e.result === 'G3').length}</p><p>Últimas 40: {recentWins} GANHOU · {recent.length - recentWins} PERDEU ({recent.length ? pct(recentWins, recent.length).toFixed(1) : '—'}%)</p></section>
    <section className="hybrid-subpanel"><h3>PLACAR DA SESSÃO</h3><div className="hybrid-score-grid"><b>WIN <strong>{sg}</strong></b><b>G1 <strong>{g1}</strong></b><b>G2 <strong>{g2}</strong></b><b>G3+ <strong>{g3}</strong></b><b>LOSS <strong>{losses}</strong></b></div><p>Assertividade com gale: {entries.length ? pct(wins, entries.length).toFixed(1) : '—'}% · por entrada: {entries.length ? pct(wins, entries.length).toFixed(1) : '—'}%</p><button className="button button-outline" onClick={() => setScoreResetAt(Math.floor(Date.now() / 1000))}>Zerar placar</button><label className="hybrid-check"><input type="checkbox" checked={keepAwake} onChange={e => setKeepAwake(e.target.checked)} /> manter a tela acesa</label></section>
    <section className="hybrid-subpanel"><h3>Distribuição dos dígitos 0-9</h3><p>FREQUÊNCIA POR DÍGITO (%) · {visible.length} AMOSTRAS</p><div className="hybrid-bars">{digitCounts.map((_, digit) => <div key={digit}><span>{digitPcts[digit].toFixed(1)}%</span><i className={digit === hottest ? 'hot' : ''} style={{ height: `${Math.max(3, digitPcts[digit])}%` }} /><b>{digit}</b></div>)}</div><div className="hybrid-summary"><article>MAIS QUENTE <strong>{hottest}</strong><span>{digitPcts[hottest].toFixed(1)}% · {digitCounts[hottest]} DE {visible.length}</span></article><article>MAIS FRIO <strong>{coldest}</strong><span>{digitPcts[coldest].toFixed(1)}% · {digitCounts[coldest]} DE {visible.length}</span></article><article>MAIS ATRASADO <strong>{mostDelayed}</strong><span>{delays[mostDelayed]} RODADAS SEM SAIR</span></article></div></section>
    <section className="hybrid-subpanel"><h3>Monitor de atraso — há quantas rodadas cada dígito não sai</h3><p>O atraso conta quantas rodadas se passaram desde a última vez que o dígito apareceu. O dígito mais atrasado fica destacado.</p><div className="hybrid-delay">{delays.map((delay, digit) => <article className={digit === mostDelayed ? 'delayed' : ''} key={digit}><strong>{digit}</strong><span>⌛ {delay === 0 ? 'saiu agora' : `${delay} rodadas`}</span></article>)}</div><p>Últimos dígitos (mais recente à esquerda)</p><div className="hybrid-digits">{[...visible].reverse().slice(0, 40).map((s, i) => <span className={isEven(s.digit) ? 'even' : 'odd'} key={s.epoch + i}>{s.digit}</span>)}</div></section>
    <section className="hybrid-subpanel"><h3>CONFIGURAÇÕES DA IA</h3>
      <label className="hybrid-field">FILTRO DE CONFIANÇA — SÓ ENTRAR A PARTIR DE<select value={threshold} onChange={e => setThreshold(e.target.value)}>{['Automático (recomendado)','55% ou mais','60% — confiança exata','65% ou mais','70% ou mais','75% ou mais','80% ou mais (bem seletivo)'].map(v => <option key={v}>{v}</option>)}</select></label><p>Quanto maior a %, menos sinais porém mais fortes. No Automático a IA decide sozinha.</p>
      <label className="hybrid-check"><input type="checkbox" checked={exclude} onChange={e => setExclude(e.target.checked)} /> Excluir faixa de confiança</label><div className="hybrid-inline"><select value={excludeMin} onChange={e => setExcludeMin(Number(e.target.value))}>{Array.from({length:10},(_,i)=>50+i*5).map(n=><option key={n} value={n}>{n}%</option>)}</select><select value={excludeMax} onChange={e => setExcludeMax(Number(e.target.value))}>{Array.from({length:10},(_,i)=>50+i*5).map(n=><option key={n} value={n}>{n}%</option>)}</select></div><p>Quando ligado, a IA não solta sinal se a confiança cair dentro da faixa escolhida.</p>
      <label className="hybrid-check"><input type="checkbox" checked={blockRun} onChange={e => setBlockRun(e.target.checked)} /> Bloquear com repetição de dígitos do mesmo tipo</label><input type="number" min="1" value={runCount} onChange={e=>setRunCount(Math.max(1,Number(e.target.value)))} /><p>A IA pausa quando a sequência atingir o número definido.</p>
      <label className="hybrid-check"><input type="checkbox" checked={virtualLoss} onChange={e => setVirtualLoss(e.target.checked)} /> Liberar após losses virtuais seguidos</label><input type="number" min="1" value={virtualCount} onChange={e=>setVirtualCount(Math.max(1,Number(e.target.value)))} /><p>A entrada real só é liberada após o número de losses virtuais escolhido.</p>
      <label className="hybrid-field">DÍGITOS ZERADOS<select value={zeroRule} onChange={e=>setZeroRule(e.target.value)}>{['Automático (a IA decide)','1 dígito zerado','2 dígitos zerados','3 dígitos zerados','4 dígitos zerados','5 dígitos zerados (lado inteiro)'].map(v=><option key={v}>{v}</option>)}</select></label><p>Regra adicional de dígitos zerados; desligada até seleção explícita.</p>
      <label className="hybrid-field">SEGUNDO DA RODADA<select value={secondRule} onChange={e=>setSecondRule(e.target.value)}>{['Todos os segundos (:00 · :20 · :40)','Somente :00','Somente :20','Somente :40'].map(v=><option key={v}>{v}</option>)}</select></label>
    </section>
    <section className="hybrid-subpanel"><h3>HISTÓRICO DE SINAIS</h3>{entries.length ? <div className="hybrid-history">{entries.map((entry,i)=><div key={entry.epoch + '-' + i}><time>{clock(entry.epoch)}</time><b className={entry.side==='PAR'?'par':'odd'}>{entry.side}</b><span>{entry.confidence.toFixed(1)}%</span><strong>{entry.digit}</strong><em className={entry.result==='PERDEU'?'loss':'win'}>{entry.result}</em></div>)}</div> : <p>Aguardando amostras suficientes para gerar sinais.</p>}</section>
    <p className="field-hint">Fonte: feed de ticks da Deriv. O módulo agrupa a última cotação recebida em cada intervalo de 20 segundos; os resultados e placares começam a ser calculados apenas com os dados recebidos nesta sessão. Sinais não garantem resultados futuros.</p>
  </section>
}

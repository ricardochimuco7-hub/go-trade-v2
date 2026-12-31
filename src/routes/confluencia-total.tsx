import { createFileRoute, Link } from '@tanstack/react-router'
import { Activity, ArrowLeft, Copy, ShieldCheck, Waves } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { SYMBOL } from '../lib/deriv'
import { lastDigit, useMarket } from '../lib/use-market'
import { ROBOT_STRATEGIES } from '../lib/strategy-performance'
import { updateVirtualStrategyPerformance } from '../lib/strategy-backtest'
import type { Tick } from '../lib/deriv'
import { getOriginalStrategyVote } from './estrategia-original'
import { getTechnicalProConfluenceVote } from './analise-tecnica-pro'
import { getTransitionParityVote } from './transicao-par-impar'

export const Route = createFileRoute('/confluencia-total')({ component: TotalConfluencePage })

type Side = 'PAR' | 'ÍMPAR'
type Vote = { module: string; side: Side | null; confidence: number; active: boolean; reason: string }
type SlotFilters = { s00: boolean; s20: boolean; s40: boolean }
const DEFAULT_SLOT_FILTERS: SlotFilters = { s00: true, s20: true, s40: true }
type Slot = { epoch: number; time: string; votes: Vote[]; par: number; impar: number; active: number; total: number; required: number; side: Side | null; state: 'UNÂNIME' | 'PARCIAL' | 'PRÉ-SINAL' | 'DIVIDIDA' | 'MAJORITÁRIA' | 'SEM SINAL'; confidence: number; early: boolean }

const HOURS_CONFLUENCE_AVAILABLE = false
const MODULES = ['Estratégia Original', 'Análise PRO', 'Confluência de Horas', 'Transição Par/Ímpar'] as const
const clock = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const parity = (digit: number): Side => digit % 2 === 0 ? 'PAR' : 'ÍMPAR'
const slotTime = (epoch: number) => new Date(epoch * 1000).getSeconds()
const nextSlot = (now: number) => Math.floor(now / 20) * 20 + 20
const slotsAhead = (now: number) => Array.from({ length: 9 }, (_, index) => nextSlot(now) + index * 20)

function slotEnabled(epoch: number, filters: SlotFilters) { const second = slotTime(epoch); return second === 0 ? filters.s00 : second === 20 ? filters.s20 : second === 40 ? filters.s40 : false }

function originalVote(ticks: Tick[], targetEpoch: number): Vote {
  const samples = ticks
    .map(tick => ({ epoch: tick.epoch, digit: lastDigit(tick) }))
    .filter(sample => [0, 20, 40].includes(slotTime(sample.epoch)))
  type OriginalSignal = NonNullable<ReturnType<typeof getOriginalStrategyVote>['signal']>
  const prior: OriginalSignal[] = []
  for (let index = 4; index < samples.length; index++) {
    const previous = getOriginalStrategyVote(samples.slice(0, index), prior, samples[index].epoch + 20)
    if (previous.signal) prior.push(previous.signal)
  }
  const result = getOriginalStrategyVote(samples, prior, targetEpoch)
  return { module: MODULES[0], side: result.lado, confidence: result.confianca, active: result.ativo && Boolean(result.lado), reason: result.estado }
}

function getHoursConfluenceVote(_history: number[], _targetEpoch: number): Side | null { return null }

function evaluateSlot(ticks: Tick[], targetEpoch: number, now: number, immediate: boolean): Slot {
  const history = ticks.filter(tick => tick.epoch < targetEpoch)
  const digits = history.map(lastDigit)
  const votes: Vote[] = []
  votes.push(originalVote(history, targetEpoch))
  if (immediate) {
    const pro = getTechnicalProConfluenceVote(digits)
    votes.push({ module: MODULES[1], side: pro.side, confidence: pro.confidence, active: Boolean(pro.side), reason: pro.reason })
  } else {
    votes.push({ module: MODULES[1], side: null, confidence: 0, active: false, reason: 'O PRO vota apenas no slot imediato.' })
  }
  // Future adapter point: replace this null result with the exported CF Horas vote when that module exists.
  const hoursVote: Side | null = HOURS_CONFLUENCE_AVAILABLE ? getHoursConfluenceVote(digits, targetEpoch) : null
  votes.push({ module: MODULES[2], side: hoursVote, confidence: 0, active: Boolean(hoursVote), reason: 'Módulo indisponível/inativo.' })
  if (immediate) {
    const transition = getTransitionParityVote(digits)
    votes.push({ module: MODULES[3], side: transition.side, confidence: transition.strength, active: Boolean(transition.side), reason: transition.side ? transition.samples + ' transições; força ' + transition.strength.toFixed(1) + '%' : 'Sem sinal neste slot.' })
  } else {
    votes.push({ module: MODULES[3], side: null, confidence: 0, active: false, reason: 'A Transição vota apenas no slot imediato.' })
  }

  const activeVotes = votes.filter(vote => vote.active && vote.side)
  const par = activeVotes.filter(vote => vote.side === 'PAR').length
  const impar = activeVotes.filter(vote => vote.side === 'ÍMPAR').length
  const active = activeVotes.length
  const total = MODULES.length
  const required = HOURS_CONFLUENCE_AVAILABLE ? MODULES.length : MODULES.length - 1
  let state: Slot['state'] = 'SEM SINAL'
  let side: Side | null = null
  if (active === required && (par === required || impar === required)) {
    state = 'UNÂNIME'
    side = par ? 'PAR' : 'ÍMPAR'
  } else if (par === impar && active > 1) {
    state = 'DIVIDIDA'
  } else if (active === 1) {
    state = 'PRÉ-SINAL'
    side = par ? 'PAR' : 'ÍMPAR'
  } else if (active < required && Math.max(par, impar) >= 2) {
    state = 'PARCIAL'
    side = par > impar ? 'PAR' : 'ÍMPAR'
  } else if (active === required && Math.max(par, impar) > Math.min(par, impar)) {
    state = 'MAJORITÁRIA'
    side = par > impar ? 'PAR' : 'ÍMPAR'
  }
  const confidence = active ? activeVotes.reduce((sum, vote) => sum + vote.confidence, 0) / active : 0
  return { epoch: targetEpoch, time: clock(targetEpoch), votes, par, impar, active, total, required, side, state, confidence, early: targetEpoch - now > 30 }
}

function getBacktest(ticks: Tick[], filters: SlotFilters = DEFAULT_SLOT_FILTERS) {
  const rows: Record<string, { occurrences: number; sg: number; g1: number; g2: number; loss: number }> = {
    'Unânime': { occurrences: 0, sg: 0, g1: 0, g2: 0, loss: 0 },
    'Parcial': { occurrences: 0, sg: 0, g1: 0, g2: 0, loss: 0 },
    'Majoritária': { occurrences: 0, sg: 0, g1: 0, g2: 0, loss: 0 },
    'Dividida': { occurrences: 0, sg: 0, g1: 0, g2: 0, loss: 0 },
  }
  const history = ticks.map(tick => ({ epoch: tick.epoch, digit: lastDigit(tick), tick }))
  for (let index = 20; index < history.length - 2; index++) {
    const prefix = history.slice(0, index)
    const target = history[index]
    const targetSlot = slotTime(target.epoch)
    if (![0, 20, 40].includes(targetSlot) || !slotEnabled(target.epoch, filters)) continue
    const slot = evaluateSlot(prefix.map(x => x.tick), target.epoch, target.epoch - 1, true)
    const key = slot.state === 'UNÂNIME' ? 'Unânime' : slot.state === 'PARCIAL' || slot.state === 'PRÉ-SINAL' ? 'Parcial' : slot.state === 'MAJORITÁRIA' ? 'Majoritária' : slot.state === 'DIVIDIDA' ? 'Dividida' : null
    if (!key) continue
    const row = rows[key]
    row.occurrences++
    if (!slot.side) continue
    if (parity(target.digit) === slot.side) { row.sg++; continue }
    if (parity(history[index + 1].digit) === slot.side) { row.g1++; index++; continue }
    if (parity(history[index + 2].digit) === slot.side) { row.g2++; index += 2; continue }
    row.loss++
    index += 2
  }
  return Object.entries(rows).map(([name, row]) => {
    const hits = row.sg + row.g1 + row.g2
    const first = row.occurrences ? row.sg / row.occurrences * 100 : 0
    const p = row.occurrences ? first / 100 : 0
    const margin = row.occurrences ? 1.96 * Math.sqrt(p * (1 - p) / row.occurrences) * 100 : 0
    return { name, ...row, first, gale: row.occurrences ? hits / row.occurrences * 100 : 0, margin }
  })
}

export function getTotalConfluenceSignal(ticks: Tick[], targetEpoch = nextSlot(Math.floor(Date.now() / 1000)), filters: SlotFilters = DEFAULT_SLOT_FILTERS) {
  const now = Math.floor(Date.now() / 1000)
  const slot = evaluateSlot(ticks, targetEpoch, now, true)
  if (!slotEnabled(targetEpoch, filters)) return { ativo: false, horaEntrada: slot.time, lado: null, confianca: 0, concordancia: '0/' + slot.required, estado: 'sem confluência', modulos: [] as string[] }
  const unanimous = slot.state === 'UNÂNIME'
  return {
    ativo: unanimous,
    horaEntrada: slot.time,
    lado: unanimous ? slot.side : null,
    confianca: unanimous ? slot.confidence : 0,
    concordancia: slot.active + '/' + slot.required,
    estado: unanimous ? 'unânime' : 'sem confluência',
    modulos: slot.votes.filter(vote => vote.active).map(vote => vote.module),
  }
}

function TotalConfluencePage() {
  const market = useMarket(SYMBOL)
  useEffect(() => {
    if (!market.historyReady) return
    for (const strategy of ROBOT_STRATEGIES) {
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 100)
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 200)
    }
  }, [market.historyReady, market.ticks])
  const [slotFilters, setSlotFilters] = useState<SlotFilters>(DEFAULT_SLOT_FILTERS)
  const now = Math.floor(Date.now() / 1000)
  const slots = useMemo(() => slotsAhead(now).map((epoch, index) => { const slot = evaluateSlot(market.ticks, epoch, now, index === 0); return slotEnabled(epoch, slotFilters) ? slot : { ...slot, votes: slot.votes.map(vote => ({ ...vote, side: null, active: false, reason: 'Slot desativado no filtro.' })), par: 0, impar: 0, active: 0, side: null, state: 'SEM SINAL' as const } }), [market.ticks, now, slotFilters])
  const current = slots[0]
  const backtest = useMemo(() => getBacktest(market.ticks, slotFilters), [market.ticks, slotFilters])
  const confirmed = slots.filter(slot => slot.state === 'UNÂNIME')
  const partial = slots.filter(slot => slot.state === 'PARCIAL' || slot.state === 'MAJORITÁRIA')
  const presignals = slots.filter(slot => slot.state === 'PRÉ-SINAL')
  const future = slots.filter(slot => slot.active > 0)
  const pending = future.filter(slot => slot.state !== 'UNÂNIME')
  const digits = market.ticks.slice(-30).reverse().map(tick => ({ digit: lastDigit(tick), epoch: tick.epoch }))
  const copyFuture = () => {
    const lines = future.map(slot => slot.time + ' | ' + slot.state + ' | ' + slot.active + '/' + slot.total + ' | PAR ' + slot.par + ' | ÍMPAR ' + slot.impar + (slot.side ? ' | ' + slot.side : ''))
    void navigator.clipboard?.writeText(lines.join('\n'))
  }
  const noSignals = !confirmed.length && !partial.length && !presignals.length && !pending.length
  const activeModules = current.votes.filter(vote => vote.active).length
  const overall = backtest.reduce((sum, row) => ({ occurrences: sum.occurrences + row.occurrences, sg: sum.sg + row.sg, g1: sum.g1 + row.g1, g2: sum.g2 + row.g2, loss: sum.loss + row.loss }), { occurrences: 0, sg: 0, g1: 0, g2: 0, loss: 0 })
  const totalHits = overall.sg + overall.g1 + overall.g2
  const firstAccuracy = overall.occurrences ? overall.sg / overall.occurrences * 100 : 0
  const randomLike = overall.occurrences > 0 && Math.abs(firstAccuracy - 50) <= 3
  const statusText = current.state === 'UNÂNIME' ? 'SINAL VÁLIDO' : current.state === 'PARCIAL' ? current.active + '/' + current.total + ' módulos ativos, sem confluência' : current.state === 'PRÉ-SINAL' ? 'PRÉ-SINAL — apenas acompanhamento' : current.state === 'DIVIDIDA' ? 'SEM CONFLUÊNCIA — votos divididos' : current.state === 'MAJORITÁRIA' ? 'MAIORIA SEM UNANIMIDADE' : 'SEM SINAL'
  return <>
    <header className="site-header"><div className="shell header-row">
      <Link className="brand" to="/"><span className="brand-icon"><Activity size={20}/></span><span>Go<span className="brand-accent"> Trade</span></span></Link>
      <nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/estrategias">Estratégias</Link><Link to="/estrategia-original">Estratégia Original</Link><Link to="/analise-tecnica-pro">Análise PRO</Link><Link to="/transicao-par-impar">Transição Par/Ímpar</Link><Link className="nav-current" to="/confluencia-total">Confluência Total</Link></nav>
      <Link className="button button-outline auth-button" to="/"><ArrowLeft size={15}/> Voltar</Link>
    </div></header>
    <main className="shell dashboard ct-page">
      <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / MOTOR DE CONFLUÊNCIA INDEPENDENTE</span><h1>Confluência Total</h1><p>Cruzamento dos módulos de sinal. Apenas análise e acompanhamento; nenhuma operação é enviada.</p></div><span className={'market-status '+(market.status==='live'?'is-live':'')}><span className="status-dot"/>{market.status==='live'?'Mercado ao vivo':'Deriv '+market.status}</span></header>
      <section className="ct-notice"><ShieldCheck size={18}/><strong>A Confluência Total só opera na unânime, as parciais ficam listadas só para acompanhar.</strong></section>
      <section className="ct-modules panel"><div className="ct-section-title"><div><h2>Módulos cruzados</h2><p>Concordância exigida: {HOURS_CONFLUENCE_AVAILABLE?'4/4':'3/3 dos módulos disponíveis'}.</p></div><span className="ct-count">{activeModules}/{current.total} ativos neste slot</span></div>
        {MODULES.map(name => <div className="ct-module-row" key={name}><span className="ct-module-dot" data-active={name!=='Confluência de Horas'}/><strong>{name}</strong><span className={name==='Confluência de Horas'?'ct-inactive':'ct-available'}>{name==='Confluência de Horas'?'INDISPONÍVEL / INATIVO':'DISPONÍVEL'}</span></div>)}
      </section>
      <section className="panel ct-next"><div><span className="strategy-eyebrow">PRÓXIMA ENTRADA SUGERIDA</span><strong className={current.state==='UNÂNIME'?(current.side==='PAR'?'even':'odd'):''}>{current.state==='UNÂNIME'?current.side:'SEM CONFLUÊNCIA'}</strong><p>{current.time} · {statusText}</p></div><div className={'ct-state '+(current.state==='UNÂNIME'?'is-valid':'')}>{current.state}<small>{current.active}/{current.total} módulos ativos · {current.par} PAR · {current.impar} ÍMPAR</small></div></section>
      <section className="panel ct-slots"><div className="ct-section-title"><div><h2>Votos ao vivo</h2><p>Alvo imediato: {current.time}. Módulos sem sinal ficam inativos, não votam contra.</p></div><Waves size={20}/></div>
        <div className="original-table-wrap"><table className="original-table"><thead><tr><th>Módulo</th><th>Direção</th><th>Horário alvo</th><th>Status</th></tr></thead><tbody>{current.votes.map(vote=><tr key={vote.module}><td>{vote.module}</td><td><b className={vote.side==='PAR'?'even':vote.side==='ÍMPAR'?'odd':''}>{vote.side??'—'}</b></td><td>{current.time}</td><td>{vote.active?'VOTOU':'Inativo'}</td></tr>)}</tbody></table></div>
        <div className="ct-vote-totals"><span>Votos PAR <b>{current.par}</b></span><span>Votos ÍMPAR <b>{current.impar}</b></span><span>Módulos ativos <b>{current.active}/{current.total}</b></span></div>
      </section>
      <section className="panel ct-digits"><div className="ct-section-title"><div><h2>Saída dos dígitos</h2><p>Últimas rodadas recebidas pelo feed.</p></div><span>{digits.length} ticks</span></div><div className="ct-digit-list">{digits.map(item=><span key={item.epoch}><b>{item.digit}</b> às {clock(item.epoch)} <strong className={item.digit%2===0?'even':'odd'}>{parity(item.digit)}</strong></span>)}</div></section>
      <section className="panel ct-lookahead"><div className="ct-section-title"><div><h2>Look-ahead · próximos 9 slots</h2><p>Janela aproximada de 3 minutos. ANTECIPADO quando faltam mais de 30 segundos.</p></div><button className="button button-outline" type="button" onClick={copyFuture}><Copy size={15}/> Copiar todos os sinais futuros</button></div><div className="ct-slot-filters"><span>Considerar slots:</span><label><input type="checkbox" checked={slotFilters.s00} onChange={event=>setSlotFilters(old=>({...old,s00:event.target.checked}))}/> :00</label><label><input type="checkbox" checked={slotFilters.s20} onChange={event=>setSlotFilters(old=>({...old,s20:event.target.checked}))}/> :20</label><label><input type="checkbox" checked={slotFilters.s40} onChange={event=>setSlotFilters(old=>({...old,s40:event.target.checked}))}/> :40</label></div>
        <div className="ct-look-grid">{slots.map(slot=><article className="ct-slot-card" key={slot.epoch}><header><strong>{slot.time}</strong>{slot.early&&<span>ANTECIPADO</span>}</header><b className={slot.side==='PAR'?'even':slot.side==='ÍMPAR'?'odd':''}>{slot.side??'—'}</b><small>{slot.state} · {slot.active}/{slot.total}</small><div><span>PAR {slot.par}</span><span>ÍMPAR {slot.impar}</span></div></article>)}</div>
        <div className="ct-look-lists"><section><h3>Confirmadas unânimes <b>{confirmed.length}</b></h3>{confirmed.length?confirmed.map(slot=><p key={slot.epoch}>{slot.time} · {slot.side} · {slot.active}/{slot.total}{slot.early?' · ANTECIPADO':''}</p>):<small>Nenhuma confirmação unânime nos próximos 9 slots.</small>}</section><section><h3>Parciais / maioritárias <b>{partial.length}</b></h3>{partial.length?partial.map(slot=><p key={slot.epoch}>{slot.time} · {slot.state} · {slot.active}/{slot.total}</p>):<small>Nenhuma parcial para acompanhar.</small>}</section><section><h3>Pré-sinais <b>{presignals.length}</b></h3>{presignals.length?presignals.map(slot=><p key={slot.epoch}>{slot.time} · {slot.side} · {slot.active}/{slot.total}</p>):<small>Nenhum pré-sinal para acompanhar.</small>}</section></div>
        {pending.length>0&&<section className="ct-pending"><h3>Sinais futuros e pendentes <b>{pending.length}</b></h3>{pending.map(slot=><p key={slot.epoch}>{slot.time} · {slot.state} · {slot.active}/{slot.total} módulos ativos · PAR {slot.par} / ÍMPAR {slot.impar}{slot.early?' · ANTECIPADO':''}</p>)}</section>}{noSignals&&<p className="ct-empty">Não há sinais nos próximos 9 slots e nenhum sinal pendente.</p>}
      </section>
      <section className="panel ct-backtest"><div className="ct-section-title"><div><h2>Backtest por concordância</h2><p>SG = acerto no 1º tiro; G1/G2 = recuperação nos dois ticks seguintes.</p></div><span>{market.ticks.length} ticks no feed</span></div>
        <div className="ct-overall-stats"><article><span>Ocorrências</span><b>{overall.occurrences}</b></article><article><span>SG · 1º tiro</span><b>{overall.sg}</b></article><article><span>G1</span><b>{overall.g1}</b></article><article><span>G2</span><b>{overall.g2}</b></article><article><span>LOSS</span><b>{overall.loss}</b></article><article><span>Assertividade com gale</span><b>{overall.occurrences?((totalHits/overall.occurrences)*100).toFixed(1).replace('.',',')+'%':'—'}</b></article><article><span>Assertividade no 1º tiro</span><b>{overall.occurrences?((overall.sg/overall.occurrences)*100).toFixed(1).replace('.',',')+'%':'—'}</b></article></div>
        <div className="ct-backtest-stats">{backtest.map(row=><article key={row.name}><span>{row.name}</span><strong>{row.occurrences?row.first.toFixed(1).replace('.',',')+'%':'—'}</strong><small>{row.occurrences} ocorrências · margem ±{row.margin.toFixed(1).replace('.',',')} p.p.</small><small>SG {row.sg} · G1 {row.g1} · G2 {row.g2} · LOSS {row.loss}</small></article>)}</div>
        <p className="ct-warning">A CF de Horas precisa de pelo menos 3 horas de histórico para analisar as 2 horas anteriores. Neste momento está indisponível e não entra no cálculo. {randomLike?'A assertividade no 1º tiro está perto de 50%, compatível com comportamento aleatório.':'A leitura depende da amostra disponível; o feed atual é curto e não permite concluir vantagem estatística.'} Resultados passados não garantem resultados futuros.</p>
      </section>
      <section className="ct-robot-output"><strong>Saída preparada para o Robô — desligada</strong><p><code>getTotalConfluenceSignal(ticks, targetEpoch)</code> devolve ativo, horaEntrada, lado, confianca, concordancia, estado e modulos. Só devolve ativo e lado quando todos os módulos disponíveis votam no mesmo lado. Não existe integração de execução.</p></section>
    </main>
  </>
}

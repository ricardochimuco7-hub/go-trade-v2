import { createFileRoute, Link } from '@tanstack/react-router'
import { Activity, ArrowLeft, ChevronDown, ChevronUp, Database, Settings2, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SYMBOL } from '../lib/deriv'
import { fetchMarketHistory, lastDigit, useMarket } from '../lib/use-market'

export const Route = createFileRoute('/padrao-digitos')({ component: DigitPatternPage })

type Mode = 'both' | 'a' | 'b'
type Track = 'mm' | 'parity' | 'both'
type Kind = 'MAIOR/MENOR' | 'PAR/ÍMPAR'
type Signal = { active: string; time: string; kind: Kind; side: string; barrier: number | null; confidence: number; samples: number; mode: 'A' | 'B'; state: 'SINAL' | 'SEM SINAL'; reason: string }
type Sample = { digit: number; epoch: number }
type Result = { id: string; time: string; type: string; signal: string; digit: number; outcome: string }
type Settings = { size: number; mode: Mode; minutes: number; barrier: number | 'auto'; minSamples: number; confidence: number; gale: number; track: Track; guard: boolean; alert: number; block: number; auto: boolean; pull: boolean; hours: number }
const DEFAULTS: Settings = { size: 3, mode: 'both', minutes: 30, barrier: 'auto', minSamples: 8, confidence: 60, gale: 2, track: 'mm', guard: true, alert: 3, block: 5, auto: true, pull: true, hours: 6 }
const KEY = 'go-trade-digit-pattern-v1'
const STORE = 'go-trade-digit-pattern-history-v1'
const parity = (n: number) => n % 2 === 0 ? 'PAR' : 'ÍMPAR'
const clock = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const pct = (n: number) => n.toFixed(1).replace('.', ',') + '%'
function load<T>(key: string, fallback: T): T { try { return typeof window === 'undefined' ? fallback : { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') } } catch { return fallback } }
function localMinute(epoch: number) { const date = new Date(epoch * 1000); return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 }
function minuteDistance(a: number, b: number) { const diff = Math.abs(a - b); return Math.min(diff, 1440 - diff) }
function findPattern(history: Sample[], size: number, mode: 'A' | 'B', minutes: number, now: number) {
  if (history.length <= size) return { following: [] as Sample[], used: minutes, widened: false }
  const pattern = history.slice(-size).map(x => x.digit)
  const matches: Sample[] = []
  for (let i = 0; i <= history.length - size - 1; i++) {
    if (pattern.every((d, j) => history[i + j]?.digit === d)) {
      const next = history[i + size]
      if (next && (mode === 'A' || minuteDistance(localMinute(next.epoch), localMinute(now)) <= minutes)) matches.push(next)
    }
  }
  if (mode === 'A' || matches.length) return { following: matches, used: minutes, widened: false }
  for (const width of [60, 120, 240, 480, 960, 1440]) {
    const widened: Sample[] = []
    for (let i = 0; i <= history.length - size - 1; i++) {
      if (pattern.every((d, j) => history[i + j]?.digit === d)) {
        const next = history[i + size]
        if (next && minuteDistance(localMinute(next.epoch), localMinute(now)) <= width) widened.push(next)
      }
    }
    if (widened.length) return { following: widened, used: width, widened: true }
  }
  return { following: [] as Sample[], used: 1440, widened: true }
}
function analyze(history: Sample[], s: Settings, mode: 'A' | 'B', now: number): Signal {
  const found = findPattern(history, s.size, mode, s.minutes, now)
  const rows = found.following
  const choices: { kind: Kind; side: string; barrier: number | null; confidence: number }[] = []
  const barriers = s.barrier === 'auto' ? Array.from({ length: 9 }, (_, i) => i + 1) : [s.barrier]
  if (s.track !== 'parity') for (const b of barriers) {
    const greater = rows.filter(x => x.digit > b).length, lower = rows.filter(x => x.digit < b).length, total = greater + lower
    if (total) choices.push({ kind: 'MAIOR/MENOR', side: greater >= lower ? 'MAIOR' : 'MENOR', barrier: b, confidence: Math.max(greater, lower) / total * 100 })
  }
  if (s.track !== 'mm') {
    const even = rows.filter(x => x.digit % 2 === 0).length, odd = rows.length - even
    if (rows.length) choices.push({ kind: 'PAR/ÍMPAR', side: even >= odd ? 'PAR' : 'ÍMPAR', barrier: null, confidence: Math.max(even, odd) / rows.length * 100 })
  }
  choices.sort((a, b) => b.confidence - a.confidence)
  const best = choices[0]
  const streakSide = history.length ? parity(history[history.length - 1].digit) : ''
  let streak = 0
  for (let i = history.length - 1; i >= 0 && parity(history[i].digit) === streakSide; i--) streak++
  const blocked = s.guard && streak >= s.block
  const enough = rows.length >= s.minSamples
  const confident = !!best && best.confidence >= s.confidence
  const state = enough && confident && !blocked ? 'SINAL' : 'SEM SINAL'
  const reason = blocked ? 'Bloqueado: ' + streak + ' dígitos seguidos da mesma paridade.' : !enough ? 'Ainda sem histórico suficiente deste padrão (' + rows.length + ' de ' + s.minSamples + ' amostras mínimas). Deixe o feed rodar mais.' : !confident ? 'Confiança abaixo da mínima (' + pct(best?.confidence ?? 0) + ' de ' + s.confidence + '%).' : streak >= s.alert ? 'Alerta: ' + streak + ' dígitos seguidos da mesma paridade. Amostras e confiança mínimas cumpridas.' : 'Amostras e confiança mínimas cumpridas.'
  const nowDate = new Date(now * 1000), m = nowDate.getMinutes(), next = m < 20 ? 20 : m < 40 ? 40 : 60
  nowDate.setMinutes(next, 0, 0)
  return { active: SYMBOL, time: nowDate.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }), kind: best?.kind ?? (s.track === 'parity' ? 'PAR/ÍMPAR' : 'MAIOR/MENOR'), side: best?.side ?? '—', barrier: best?.barrier ?? null, confidence: best?.confidence ?? 0, samples: rows.length, mode, state, reason: found.widened ? reason + ' Janela alargada para ±' + found.used + ' min para achar histórico.' : reason }
}
export function getDigitPatternSignal(history: Sample[], settings: Settings = DEFAULTS, mode: 'A' | 'B' = 'A', now = Math.floor(Date.now() / 1000)) { return analyze(history, settings, mode, now) }

function DigitPatternPage() {
  const market = useMarket(SYMBOL)
  const [settings, setSettings] = useState<Settings>(() => load(KEY, DEFAULTS))
  const [stored, setStored] = useState<Sample[]>(() => { try { return typeof window === 'undefined' ? [] : JSON.parse(localStorage.getItem(STORE) || '[]') as Sample[] } catch { return [] } })
  const [results, setResults] = useState<Result[]>(() => { try { return typeof window === 'undefined' ? [] : JSON.parse(localStorage.getItem(KEY + '-results') || '[]') as Result[] } catch { return [] } })
  const [expanded, setExpanded] = useState(true)
  const lastProcessedEpoch = useRef(0)
  const trackingInitialized = useRef(false)
  const activeCycles = useRef<Record<string, { signal: Signal; level: number; maxGale: number }>>({})
  const [historyStatus, setHistoryStatus] = useState('Histórico automático à espera da ligação Deriv.')
  const [now, setNow] = useState(Math.floor(Date.now() / 1000))
  useEffect(() => { const t = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => window.clearInterval(t) }, [])
  useEffect(() => {
    if (!market.ticks.length) return
    setStored(old => {
      const map = new Map(old.map(x => [x.epoch, x]))
      market.ticks.forEach(t => map.set(t.epoch, { digit: lastDigit(t), epoch: t.epoch }))
      const next = [...map.values()].sort((a,b)=>a.epoch-b.epoch).slice(-25000)
      localStorage.setItem(STORE, JSON.stringify(next))
      return next
    })
  }, [market.ticks])
  const update = (patch: Partial<Settings>) => { const next = { ...settings, ...patch }; setSettings(next); localStorage.setItem(KEY, JSON.stringify(next)); }
  const signalA = useMemo(() => analyze(stored, settings, 'A', now), [stored, settings, now])
  const signalB = useMemo(() => analyze(stored, settings, 'B', now), [stored, settings, now])
  const digits = market.ticks.slice(-40).map(t => ({ digit: lastDigit(t), epoch: t.epoch }))
  const streak = (() => { if (!stored.length) return 0; const p = parity(stored[stored.length-1].digit); let n=0; for(let i=stored.length-1;i>=0&&parity(stored[i].digit)===p;i--)n++; return n })()
  const visibleSignals = settings.mode === 'a' ? [signalA] : settings.mode === 'b' ? [signalB] : [signalA, signalB]
  const clearResults = () => { if (window.confirm('Apagar os resultados salvos deste índice?')) { setResults([]); localStorage.removeItem(KEY + '-results') } }
  useEffect(() => {
    if (!settings.pull || market.status !== 'live') return
    let cancelled = false
    setHistoryStatus('A recuperar histórico da Deriv…')
    fetchMarketHistory(SYMBOL, settings.hours).then(ticks => {
      if (cancelled) return
      const samples = ticks.map(tick => ({ digit: lastDigit(tick), epoch: tick.epoch }))
      setStored(old => {
        const merged = new Map(old.map(item => [item.epoch, item]))
        samples.forEach(item => merged.set(item.epoch, item))
        const next = [...merged.values()].sort((a, b) => a.epoch - b.epoch).slice(-25000)
        localStorage.setItem(STORE, JSON.stringify(next))
        return next
      })
      setHistoryStatus('Histórico Deriv carregado: ' + samples.length.toLocaleString('pt-PT') + ' rodadas encontradas nas últimas ' + settings.hours + ' h.')
    }).catch(error => {
      if (!cancelled) setHistoryStatus(error instanceof Error ? error.message : 'Não foi possível recuperar o histórico.')
    })
    return () => { cancelled = true }
  }, [settings.pull, settings.hours, market.status])

  useEffect(() => {
    if (!market.ticks.length) return
    const incoming = market.ticks.map(tick => ({ digit: lastDigit(tick), epoch: tick.epoch }))
    if (!trackingInitialized.current) {
      lastProcessedEpoch.current = Math.max(...incoming.map(item => item.epoch))
      trackingInitialized.current = true
      return
    }
    const fresh = incoming.filter(item => item.epoch > lastProcessedEpoch.current).sort((a, b) => a.epoch - b.epoch)
    if (!settings.auto) {
      if (fresh.length) lastProcessedEpoch.current = fresh[fresh.length - 1].epoch
      return
    }
    if (!fresh.length) return
    const workingHistory = [...stored]
    const completed: Result[] = []
    const modes: ('A' | 'B')[] = settings.mode === 'a' ? ['A'] : settings.mode === 'b' ? ['B'] : ['A', 'B']
    for (const tick of fresh) {
      for (const mode of modes) {
        const key = mode
        let cycle = activeCycles.current[key]
        if (!cycle) {
          const signal = analyze(workingHistory, settings, mode, tick.epoch)
          if (signal.state === 'SINAL' && signal.side !== '—') {
            cycle = { signal, level: 0, maxGale: settings.gale }
            activeCycles.current[key] = cycle
          }
        }
        if (cycle) {
          const signal = cycle.signal
          const won = signal.kind === 'PAR/ÍMPAR'
            ? parity(tick.digit) === signal.side
            : signal.side === 'MAIOR'
              ? tick.digit > (signal.barrier ?? 0)
              : tick.digit < (signal.barrier ?? 0)
          if (won || cycle.level >= cycle.maxGale) {
            const outcome = won ? (cycle.level === 0 ? 'WIN' : 'G' + cycle.level) : 'LOSS'
            completed.push({
              id: String(tick.epoch) + mode,
              time: clock(tick.epoch),
              type: signal.kind === 'PAR/ÍMPAR' ? 'P/I' : 'M/M',
              signal: signal.side + (signal.barrier === null ? '' : ' que ' + signal.barrier),
              digit: tick.digit,
              outcome,
            })
            delete activeCycles.current[key]
          } else {
            cycle.level += 1
            activeCycles.current[key] = cycle
          }
        }
      }
      workingHistory.push(tick)
    }
    lastProcessedEpoch.current = fresh[fresh.length - 1].epoch
    if (completed.length) setResults(old => {
      const ids = new Set(old.map(item => item.id))
      const next = [...completed.filter(item => !ids.has(item.id)), ...old].slice(0, 300)
      localStorage.setItem(KEY + '-results', JSON.stringify(next))
      return next
    })
  }, [market.ticks, stored, settings.auto, settings.mode, settings.gale, settings.size, settings.minutes, settings.barrier, settings.minSamples, settings.confidence, settings.track, settings.guard, settings.block])
  const win = results.filter(x=>x.outcome==='WIN' || /^G[1-5]$/.test(x.outcome)).length
  const galeWins = results.filter(x=>/^G[1-5]$/.test(x.outcome)).length
  const losses = results.filter(x=>x.outcome==='LOSS').length
  return <><header className="site-header"><div className="shell header-row"><Link className="brand" to="/"><span className="brand-icon"><Activity size={20}/></span><span>Go<span className="brand-accent"> Trade</span></span></Link><nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/estrategias">Estratégias</Link><Link to="/transicao-par-impar">Transição Par/Ímpar</Link><Link to="/analise-tecnica-pro">Análise Técnica PRO</Link><Link className="nav-current" to="/padrao-digitos">Padrão de Dígitos</Link><Link to="/confluencia-total">Confluência Total</Link></nav><Link className="button button-outline auth-button" to="/"><ArrowLeft size={15}/> Voltar</Link></div></header>
  <main className="shell dashboard digit-pattern-page">
    <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / SINAL INDEPENDENTE</span><h1>Gerador de Sinais, Padrão de Dígitos</h1><p>Pesquisa padrões históricos e resume o comportamento dos dígitos seguintes.</p></div><span className={'market-status '+(market.status==='live'?'is-live':'')}><span className="status-dot"/>{market.status==='live'?'Deriv ligada':'Deriv '+market.status}</span></header>
    <section className="dp-top panel"><div><Database size={18}/> <span>Rodadas guardadas neste navegador</span><strong>{stored.length.toLocaleString('pt-PT')}</strong></div><div><span>Horário agora</span><strong>{new Date(now*1000).toLocaleTimeString('pt-PT')}</strong></div><div><span>Próxima rodada (:00/:20/:40)</span><strong>{signalA.time}</strong></div></section>
    <section className="dp-explain">Modo A procura o padrão exato em todo o histórico, sem considerar a hora. Modo B procura o mesmo padrão perto do horário atual e alarga automaticamente a janela quando não encontra amostras. <strong>Mercado da Deriv é sorteio aleatório (RNG), padrão passado não garante resultado futuro.</strong></section>
    <section className="panel dp-config"><div className="dp-config-head"><div><Settings2 size={19}/><h2>Configurações</h2></div><button className="button button-outline" type="button" onClick={()=>setExpanded(x=>!x)}>{expanded?<ChevronUp size={15}/>:<ChevronDown size={15}/>} {expanded?'Minimizar':'Expandir'} configurações</button></div>
    {expanded&&<><div className="dp-fields">
      <label>Tamanho do padrão (2–8)<input type="number" min="2" max="8" value={settings.size} onChange={e=>update({size:Math.max(2,Math.min(8,Number(e.target.value)||2))})}/></label>
      <label>Modo de busca<select value={settings.mode} onChange={e=>update({mode:e.target.value as Mode})}><option value="both">Mostrar os dois (A e B)</option><option value="a">Só sequência (A)</option><option value="b">Sequência + horário (B)</option></select></label>
      <label>Janela Modo B (± minutos)<input type="number" min="5" max="1440" value={settings.minutes} onChange={e=>update({minutes:Math.max(5,Math.min(1440,Number(e.target.value)||30))})}/></label>
      <label>Barreira Maior/Menor<select value={String(settings.barrier)} onChange={e=>update({barrier:e.target.value==='auto'?'auto':Number(e.target.value)})}><option value="auto">Automática (melhor confiança)</option>{Array.from({length:9},(_,i)=><option key={i+1} value={i+1}>Fixa: {i+1}</option>)}</select></label>
      <label>Amostras mínimas<input type="number" min="1" max="1000" value={settings.minSamples} onChange={e=>update({minSamples:Math.max(1,Number(e.target.value)||1)})}/></label>
      <label>Confiança mínima (%)<input type="number" min="50" max="99" value={settings.confidence} onChange={e=>update({confidence:Math.max(50,Math.min(99,Number(e.target.value)||60))})}/></label>
      <label>Nível de gale (acompanhamento)<select value={settings.gale} onChange={e=>update({gale:Number(e.target.value)})}>{['Sem gale','Até G1','Até G2','Até G3','G4','G5'].map((x,i)=><option key={x} value={i}>{x}</option>)}</select></label>
      <label>O que acompanhar<select value={settings.track} onChange={e=>update({track:e.target.value as Track})}><option value="mm">MAIOR / MENOR</option><option value="parity">PAR / ÍMPAR</option><option value="both">Ambos</option></select></label>
    </div><div className="dp-safety"><h3>Trava de segurança</h3><label><input type="checkbox" checked={settings.guard} onChange={e=>update({guard:e.target.checked})}/> Não gerar sinal durante sequência de mesma paridade</label><div className="dp-fields"><label>Alertar a partir de<input type="number" min="2" max="20" value={settings.alert} onChange={e=>update({alert:Number(e.target.value)})}/></label><label>Bloquear a partir de<input type="number" min="2" max="30" value={settings.block} onChange={e=>update({block:Number(e.target.value)})}/></label></div><p>Quando saírem N dígitos seguidos da mesma paridade, tudo PAR ou tudo ÍMPAR, o app segura o sinal e espera a sequência quebrar. O alerta avisa antes, sem travar ainda.</p>{streak>=settings.alert&&<strong className={streak>=settings.block?'dp-blocked':'dp-alert'}>{streak>=settings.block?'BLOQUEADO':'ALERTA'}: {streak} dígitos seguidos da mesma paridade.</strong>}</div>
    <div className="dp-safety"><h3>Automação da análise</h3><label><input type="checkbox" checked={settings.auto} onChange={e=>update({auto:e.target.checked})}/> Atualizar sozinho a cada rodada</label><label><input type="checkbox" checked={settings.pull} onChange={e=>update({pull:e.target.checked})}/> Puxar histórico sozinho ao abrir / ligar à Deriv</label><label>Horas de histórico<input type="number" min="1" max="72" value={settings.hours} onChange={e=>update({hours:Math.max(1,Math.min(72,Number(e.target.value)||6))})}/></label><p>{historyStatus} A recuperação usa o histórico público de ticks da Deriv e pagina os resultados até ao limite de horas pedido. Se a Deriv limitar ou interromper a consulta, o estado acima informa a limitação.</p></div>
    <button className="button button-outline dp-clear" type="button" onClick={clearResults}><Trash2 size={15}/> Limpar resultados salvos</button></>}
    </section>
    <section className="panel dp-live"><h2>Dígitos em tempo real</h2><div className="dp-digits">{digits.map(x=><span key={x.epoch} className={x.digit%2===0?'even':'odd'} title={clock(x.epoch)}>{x.digit}</span>)}</div></section>
    <section className="dp-signals">{visibleSignals.map(sig=><article className="panel dp-signal" key={sig.mode}><header><h2>Modo {sig.mode==='A'?'A — só pela sequência':'B — sequência + mesmo horário'}</h2><span>{sig.samples} amostras</span></header><p><strong>Padrão atual:</strong> {stored.slice(-settings.size).map(x=>x.digit).join(' → ')||'Aguardando dígitos'}</p><div className="dp-signal-result"><strong>{sig.state}</strong><b>{sig.side}{sig.barrier===null?'':' que '+sig.barrier}</b><span>{pct(sig.confidence)} · {sig.samples} amostras</span></div><p>{sig.reason}</p>{sig.mode==='B'&&<small>Janela usada: ±{settings.minutes} min (ou alargada automaticamente).</small>}</article>)}</section>
    <section className="panel dp-results"><h2>Resultados acompanhados</h2><div className="dp-result-stats"><span>WIN <b>{win}</b></span><span>Gale <b>{galeWins}</b></span><span>LOSS <b>{losses}</b></span><span>Acerto <b>{pct(results.length?win/results.length*100:0)}</b></span></div><div className="original-table-wrap"><table className="original-table"><thead><tr><th>Hora</th><th>Tipo</th><th>Sinal</th><th>Dígito</th><th>Resultado</th></tr></thead><tbody>{results.map(r=><tr key={r.id}><td>{r.time}</td><td>{r.type}</td><td>{r.signal}</td><td>{r.digit}</td><td>{r.outcome}</td></tr>)}</tbody></table></div></section>
    <section className="dp-explain"><p>Saída preparada para o Robô (desligada): <code>getDigitPatternSignal(history, settings, mode)</code> devolve ativo, hora, tipo, lado, barreira, confiança, amostras, modo, estado e motivo. Nenhuma ordem é enviada à Deriv.</p></section>
  </main></>
}

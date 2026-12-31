import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, RotateCcw, Activity } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useMarket } from '../lib/use-market'
import { SYMBOL } from '../lib/deriv'

export const Route = createFileRoute('/estrategia-original')({ component: OriginalStrategyPage })

type Side = 'PAR' | 'ÍMPAR'
type Mark = 'WIN' | 'G1' | 'G2' | 'G3' | 'LOSS'
type Signal = { id: string; epoch: number; side: Side; confidence: number; level: 'FRACO'|'MÉDIO'|'FORTE'; reasons: string[]; digit: number; mark?: Mark; automatic?: boolean }
type Sample = { epoch: number; digit: number }
type Filters = { s00: boolean; s20: boolean; s40: boolean; allMinutes: boolean; exact: string; desired: string }

const STORAGE = 'go-trade-original-matrix-v1'
const weights = [{ key:'sequence', points:30, reason:'sequência consistente' },{ key:'three', points:25, reason:'3 sinais iguais seguidos' },{ key:'reinforce', points:25, reason:'dígito atual reforça' },{ key:'repeat', points:20, reason:'dígito repetido' }] as const
const parity = (n:number): Side => n % 2 === 0 ? 'PAR' : 'ÍMPAR'
const fmt = (epoch:number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { hour:'2-digit', minute:'2-digit', second:'2-digit' })
const parsePct = (s:string) => s.trim() === '' ? null : Number(s.replace(',','.'))
function slotAllowed(epoch:number, f:Filters) { const d = new Date(epoch * 1000); const s=d.getSeconds(); return f.allMinutes || (s===0&&f.s00)||(s===20&&f.s20)||(s===40&&f.s40) }
function calculate(samples:Sample[], prior:Signal[], epoch:number): Signal | null {
  if(samples.length < 4) return null
  const current=samples[samples.length-1], prev=samples.slice(-4,-1)
  const sides=prev.map(x=>parity(x.digit))
  const last=parity(current.digit)
  const streak=sides.length===3 && sides.every(x=>x===sides[0])
  const three=prior.slice(-3).length===3 && prior.slice(-3).every(x=>x.side===prior[prior.length-1].side)
  const repeat=samples.length>=2 && samples[samples.length-2].digit===current.digit
  const target:Side = streak ? (sides[0]==='PAR'?'ÍMPAR':'PAR') : last
  const checks=[streak,three,parity(current.digit)===target,repeat]
  const confidence=checks.reduce((n,ok,i)=>n+(ok?weights[i].points:0),0)
  if(confidence===0 || (!streak&&!three&&!repeat)) return null
  return { id:String(epoch), epoch, side:target, confidence, level:confidence>=75?'FORTE':confidence>=50?'MÉDIO':'FRACO', reasons:checks.flatMap((ok,i)=>ok?[weights[i].reason]:[]), digit:current.digit }
}
export function getOriginalStrategySignal(signal:Signal|null) {
  return { ativo:Boolean(signal), horaEntrada:signal?fmt(signal.epoch):null, lado:signal?.side??null, confianca:signal?.confidence??0, estado:signal?'com sinal':'sem sinal' }
}
/** Public read-only adapter for Confluência Total; it delegates to the original calculator. */
export function getOriginalStrategyVote(samples:Sample[], priorSignals:Signal[], targetEpoch:number) {
  const signal = calculate(samples, priorSignals, targetEpoch)
  return { ...getOriginalStrategySignal(signal), epoch:targetEpoch, signal }
}
function readSaved(): {signals:Signal[];marks:Record<string,Mark>} { try { const x=JSON.parse(localStorage.getItem(STORAGE)||'{}'); return {signals:Array.isArray(x.signals)?x.signals:[],marks:x.marks||{}} } catch { return {signals:[],marks:{}} } }
function download(name:string,content:string,type:string) { const a=document.createElement('a'); const url=URL.createObjectURL(new Blob([content],{type})); a.href=url;a.download=name;a.click();URL.revokeObjectURL(url) }

function OriginalStrategyPage() {
 const market=useMarket(SYMBOL)
 const [filters,setFilters]=useState<Filters>({s00:true,s20:true,s40:true,allMinutes:false,exact:'livre',desired:''})
 const [custom,setCustom]=useState('')
 const [automatic,setAutomatic]=useState(true)
 const [pauseLoss,setPauseLoss]=useState('0')
 const [signals,setSignals]=useState<Signal[]>([])
 const [marks,setMarks]=useState<Record<string,Mark>>({})
 const [loaded,setLoaded]=useState(false)
 const samples=useMemo(()=>market.ticks.map(t=>({epoch:t.epoch,digit:Number(t.quote.toFixed(t.pip_size).slice(-1))})).filter(x=>[0,20,40].includes(new Date(x.epoch*1000).getSeconds())),[market.ticks])
 useEffect(()=>{const x=readSaved();setSignals(x.signals);setMarks(x.marks);setLoaded(true)},[])
 useEffect(()=>{if(loaded)localStorage.setItem(STORAGE,JSON.stringify({signals,marks}))},[signals,marks,loaded])
 const candidate=useMemo(()=>{ if(!samples.length)return null; const latest=samples[samples.length-1]; const generated=calculate(samples,signals,latest.epoch+20); if(!generated)return null; if(!slotAllowed(generated.epoch,filters))return null; const exact=filters.exact==='livre'?parsePct(custom):Number(filters.exact); const desired=parsePct(filters.desired); if(exact!==null&&Number.isFinite(exact)&&generated.confidence!==exact)return null; if(desired!==null&&Number.isFinite(desired)&&generated.confidence<desired)return null; return generated },[samples,signals,filters,custom])
 useEffect(()=>{if(!candidate)return;setSignals(old=>old.some(s=>s.id===candidate.id)?old:[...old,candidate].slice(-500))},[candidate])
 const resolved=useMemo(()=>signals.map(s=>{if(!automatic||marks[s.id])return s;const next=samples.find(x=>x.epoch>=s.epoch);if(!next)return s;const hit=parity(next.digit)===s.side;return {...s,mark:hit?'WIN':'LOSS',automatic:true} as Signal}),[signals,samples,automatic,marks])
 useEffect(()=>{if(!automatic)return;setSignals(old=>old.map(s=>{const r=resolved.find(x=>x.id===s.id);return r?.mark&&!s.mark?r:s}))},[resolved,automatic])
 const tally=useMemo(()=>{const out={WIN:0,G1:0,G2:0,G3:0,LOSS:0};resolved.forEach(s=>{if(s.mark)out[s.mark]++});return out},[resolved])
 const done=Object.values(tally).reduce((a,b)=>a+b,0), wins=tally.WIN+tally.G1+tally.G2+tally.G3
 const pending=resolved.filter(s=>!s.mark).length
 const digits=Array.from({length:10},(_,n)=>samples.filter(x=>x.digit===n).length)
 const hot=digits.map((n,i)=>({n,i})).sort((a,b)=>b.n-a.n).slice(0,3)
 const cold=digits.map((n,i)=>({n,i})).sort((a,b)=>a.n-b.n).slice(0,3)
 const lastSide=samples.length?parity(samples[samples.length-1].digit):null
 let streak=0;if(lastSide)for(let i=samples.length-1;i>=0&&parity(samples[i].digit)===lastSide;i--)streak++
 const confidenceAverage=signals.length?signals.reduce((a,s)=>a+s.confidence,0)/signals.length:0
 const setMark=(id:string,mark:Mark)=>{setMarks(m=>({...m,[id]:mark}));setSignals(old=>old.map(s=>s.id===id?{...s,mark,automatic:false}:s))}
 const csv='hora,sinal,confianca,classificacao,motivo,resultado\n'+resolved.map(s=>[fmt(s.epoch),s.side,s.confidence,s.level,'"'+s.reasons.join(', ')+'"',s.mark||'AGUARDANDO'].join(',')).join('\n')
 return <><header className="site-header"><div className="shell header-row"><Link className="brand" to="/"><span className="brand-icon"><Activity size={20}/></span><span>Go<span className="brand-accent"> Trade</span></span></Link><nav aria-label="Navegação"><Link to="/">Painel</Link><Link to="/estrategias">Estratégias</Link><Link to="/estrategia-original" className="nav-current">Estratégia Original</Link><Link to="/confluencia-total">Confluência Total</Link></nav><Link className="button button-outline auth-button" to="/"><ArrowLeft size={15}/> Voltar</Link></div></header>
 <main className="shell dashboard original-page">
 <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / MÓDULO INDEPENDENTE</span><h1>Estratégia Original, Matriz de Sinais</h1><p>Leitura do histórico de dígitos :00, :20 e :40. Este módulo não executa operações.</p></div><span className={'market-status '+(market.status==='live'?'is-live':'')}><span className="status-dot"/>{market.status==='live'?'Mercado ao vivo':'A ligar ao mercado'}</span></header>
 <section className="panel original-filters"><h2>Filtros de análise</h2><div className="original-controls"><label><input type="checkbox" checked={filters.s00} onChange={e=>setFilters(f=>({...f,s00:e.target.checked}))}/> SEG :00</label><label><input type="checkbox" checked={filters.s20} onChange={e=>setFilters(f=>({...f,s20:e.target.checked}))}/> SEG :20</label><label><input type="checkbox" checked={filters.s40} onChange={e=>setFilters(f=>({...f,s40:e.target.checked}))}/> SEG :40</label><label><input type="checkbox" checked={filters.allMinutes} onChange={e=>setFilters(f=>({...f,allMinutes:e.target.checked}))}/> Todos os Minutos</label><label>Porcentagem das entradas<select value={filters.exact} onChange={e=>setFilters(f=>({...f,exact:e.target.value}))}><option value="livre">Livre</option><option value="50">50% confiança exata</option><option value="60">60% confiança exata</option><option value="80">80% confiança exata</option></select></label>{filters.exact==='livre'&&<label>Porcentagem livre<input value={custom} onChange={e=>setCustom(e.target.value)} placeholder="Ex.: 65" inputMode="decimal"/></label>}<label>Confiança desejada (%)<input value={filters.desired} onChange={e=>setFilters(f=>({...f,desired:e.target.value}))} placeholder="0 a 100" inputMode="decimal"/></label></div><small>Campo vazio não filtra confiança. Os filtros de horário continuam ativos.</small></section>
 <section className="original-score-grid">{(['WIN','G1','G2','G3','LOSS'] as const).map(k=><article className="panel original-score" key={k}><span>{k}</span><strong>{tally[k]}</strong></article>)}<article className="panel original-score"><span>Assertividade</span><strong>{done?(wins/done*100).toFixed(1):'0.0'}%</strong></article></section>
 <div className="original-stats"><article className="panel"><span>Total de sinais</span><strong>{signals.length}</strong><small>{done} apurados · {pending} aguardando</small></article><article className="panel"><span>Confiança média</span><strong>{confidenceAverage.toFixed(1)}%</strong></article><article className="panel"><span>Sequência atual</span><strong>{streak}x {lastSide||'—'}</strong></article><article className="panel"><span>Feed</span><strong>{samples.length} amostras</strong></article></div>
 <div className="original-two"><section className="panel original-section"><h2>Números quentes (3)</h2><p>{hot.map(x=>x.i+': '+x.n).join(' · ')}</p></section><section className="panel original-section"><h2>Números frios (3)</h2><p>{cold.map(x=>x.i+': '+x.n).join(' · ')}</p></section></div>
 <section className="panel original-section"><h2>Distribuição de dígitos</h2><p className="original-muted">Total de amostras: {samples.length}</p><div className="digit-bars">{digits.map((n,i)=><div key={i}><b>{i}</b><span><i style={{width:(samples.length?n/samples.length*100:0)+'%'}}/></span><small>{n}</small></div>)}</div></section>
 <section className="panel original-section"><h2>Histórico de dígitos</h2><div className="original-ticks">{samples.slice(-100).reverse().map(x=><span key={x.epoch}><b>{x.digit}</b> às {fmt(x.epoch)}</span>)}</div></section>
 <section className="panel original-section"><div className="original-section-head"><div><h2>Matriz de sinais</h2><p className="original-muted">Sinais calculados apenas a partir dos ticks recebidos.</p></div><div className="original-actions"><button className="button button-outline" onClick={()=>download('matriz-sinais.csv',csv,'text/csv;charset=utf-8')}>Exportar CSV</button><button className="button button-outline" onClick={()=>download('matriz-sinais.html','<html><meta charset="utf-8"><h1>Estratégia Original — Matriz de Sinais</h1><pre>'+csv.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></html>','text/html')}>Exportar PDF</button></div></div>
 <div className="original-table-wrap"><table className="original-table"><thead><tr><th>Entrada</th><th>Sinal</th><th>Confiança / motivo</th><th>Marcação</th></tr></thead><tbody>{resolved.slice().reverse().map(s=><tr key={s.id}><td>{fmt(s.epoch)}</td><td><b className={s.side==='PAR'?'even':'odd'}>{s.side}</b></td><td><b>{s.confidence}% · {s.level}</b><small>{s.reasons.join(', ')}</small></td><td><select value={s.mark||''} onChange={e=>{if(e.target.value)setMark(s.id,e.target.value as Mark)}}><option value="">AUTO / Aguardando</option>{(['WIN','G1','G2','G3','LOSS'] as const).map(m=><option key={m}>{m}</option>)}</select></td></tr>)}</tbody></table></div>
 <div className="original-actions"><button className="button button-outline" onClick={()=>setAutomatic(true)}>AUTOMÁTICO</button><button className="button button-outline" onClick={()=>setAutomatic(false)}>MANUAL</button><button className="button button-outline" onClick={()=>{setMarks({});setSignals(old=>old.map(s=>({...s,mark:undefined,automatic:undefined})))}}>Limpar marcas automáticas</button><button className="button button-outline" onClick={()=>download('matriz-sinais.csv',csv,'text/csv;charset=utf-8')}>Exportar CSV</button><label className="original-check"><input type="checkbox" defaultChecked={false}/> CSV automático a cada hora</label><button className="button button-outline" onClick={()=>{if(confirm('Apagar sinais e marcações deste módulo?')){setSignals([]);setMarks({})}}}><RotateCcw size={15}/> Resetar</button></div>
 <div className="original-controls"><label>Pausa após loss (sinais)<input type="number" min="0" value={pauseLoss} onChange={e=>setPauseLoss(e.target.value)}/></label><label>Pausa após gale G1 (sinais)<input type="number" min="0" defaultValue="0"/></label><label>G2<input type="number" min="0" defaultValue="0"/></label><label>G3<input type="number" min="0" defaultValue="0"/></label></div>
 </section>
 </main></>
}

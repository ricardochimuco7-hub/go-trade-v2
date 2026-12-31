import { createFileRoute, Link } from '@tanstack/react-router'
import { Activity, ArrowLeft, BarChart3, Play, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { SYMBOL } from '../lib/deriv'
import { lastDigit, useMarket } from '../lib/use-market'
import { ROBOT_STRATEGIES } from '../lib/strategy-performance'
import { updateVirtualStrategyPerformance } from '../lib/strategy-backtest'

export const Route = createFileRoute('/analise-tecnica-pro')({ component: TechnicalProPage })

type Side = 'PAR' | 'ÍMPAR'
type Vote = Side | 'NEUTRO'
type Indicator = { id: number; name: string; vote: Vote; value: string; weight: number; accuracy: number; correct: number; tested: number }
type Settings = { confidence: number; minimumVotes: number; window: number; pauseLoss: number; pauseG1: number; pauseG2: number; pauseG3: number }
type Signal = { active: string; time: string; side: Side | null; confidence: number; agreeing: number; state: 'LIBERADO' | 'NÃO LIBERADO'; reason: string }
type Backtest = { occurrences: number; sg: number; g1: number; g2: number; g3: number; loss: number; firstAccuracy: number; galeAccuracy: number; indicators: Indicator[] }
const DEFAULTS: Settings = { confidence: 58, minimumVotes: 4, window: 120, pauseLoss: 0, pauseG1: 0, pauseG2: 0, pauseG3: 0 }
const STORAGE_KEY = 'go-trade-analise-tecnica-pro-v1'
const parity = (n: number): Side => n % 2 === 0 ? 'PAR' : 'ÍMPAR'
const opposite = (s: Side): Side => s === 'PAR' ? 'ÍMPAR' : 'PAR'
const pct = (n: number) => n.toFixed(1).replace('.', ',') + '%'

function readSettings(): Settings {
  if (typeof window === 'undefined') return DEFAULTS
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') } } catch { return DEFAULTS }
}
function saveSettings(s: Settings) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch { /* storage unavailable */ } }

function indicatorVotes(history: number[], window: number, accuracies?: number[]): Indicator[] {
  const data = history.slice(-Math.max(20, window))
  const result: Indicator[] = []
  const add = (id: number, name: string, vote: Vote, value: string) => {
    const accuracy = accuracies?.[id - 1] ?? 50
    result.push({ id, name, vote, value, weight: Math.max(0.5, Math.min(1.5, accuracy / 50)), accuracy, correct: 0, tested: 0 })
  }
  const names = ['Frequência de paridade na janela','Sequência atual de paridade','Transição do último dígito','Dígitos quentes e frios','Distribuição dos dígitos 0 a 9','Dígito repetido','Tendência curta contra tendência longa']
  if (data.length < 12) return names.map((name,i)=>({id:i+1,name,vote:'NEUTRO',value:'Aguardando histórico',weight:1,accuracy:50,correct:0,tested:0}))
  const even = data.filter(n=>n%2===0).length, odd = data.length-even
  const gap = Math.abs(even-odd)/data.length*100
  add(1,names[0],gap<2?'NEUTRO':even>odd?'PAR':'ÍMPAR',even+' PAR / '+odd+' ÍMPAR; diferença '+pct(gap))
  const last = parity(data[data.length-1]); let streak=1
  for(let i=data.length-2;i>=0&&parity(data[i])===last;i--) streak++
  add(2,names[1],streak>=3?opposite(last):streak===2?last:'NEUTRO',streak+' '+last+' consecutivos; '+(streak>=3?'reversão':streak===2?'continuação':'sem sequência forte'))
  const digit=data[data.length-1]; let te=0,to=0
  for(let i=0;i<data.length-1;i++) if(data[i]===digit) parity(data[i+1])==='PAR'?te++:to++
  add(3,names[2],te+to>=2&&te!==to?(te>to?'PAR':'ÍMPAR'):'NEUTRO','Dígito '+digit+': '+te+' PAR / '+to+' ÍMPAR em '+(te+to)+' transições')
  const counts=Array.from({length:10},(_,n)=>({digit:n,count:data.filter(x=>x===n).length})).sort((a,b)=>b.count-a.count||a.digit-b.digit)
  const hot=counts.slice(0,3), cold=[...counts].reverse().slice(0,3)
  const hotEven=hot.filter(x=>x.digit%2===0).length, coldEven=cold.filter(x=>x.digit%2===0).length
  const hotVote:Vote=hotEven===1?'NEUTRO':hotEven>1?'PAR':'ÍMPAR'
  const coldVote:Vote=coldEven>1?'PAR':'ÍMPAR'
  add(4,names[3],hotVote===coldVote?hotVote:'NEUTRO','Quentes: '+hot.map(x=>x.digit).join(', ')+'; frios: '+cold.map(x=>x.digit).join(', '))
  add(5,names[4],Math.abs(even-odd)>=2?(even>odd?'PAR':'ÍMPAR'):'NEUTRO','Pares '+even+' ('+pct(even/data.length*100)+'); ímpares '+odd+' ('+pct(odd/data.length*100)+')')
  let re=0,ro=0
  for(let i=1;i<data.length-1;i++) if(data[i]===data[i-1]) parity(data[i+1])==='PAR'?re++:ro++
  add(6,names[5],re+ro>=2&&re!==ro?(re>ro?'PAR':'ÍMPAR'):'NEUTRO',(re+ro)+' casos após repetição: '+re+' PAR / '+ro+' ÍMPAR')
  const short=data.slice(-12), shortEven=short.filter(n=>n%2===0).length/short.length, delta=(shortEven-even/data.length)*100
  add(7,names[6],Math.abs(delta)>=8?(delta>0?'PAR':'ÍMPAR'):'NEUTRO','Diferença da frequência PAR: '+(delta>=0?'+':'')+delta.toFixed(1).replace('.',',')+' p.p. (12 vs '+data.length+')')
  return result
}

function weightedSignal(indicators: Indicator[], settings: Settings): Signal {
  const votes=indicators.filter(x=>x.vote!=='NEUTRO')
  const parWeight=votes.filter(x=>x.vote==='PAR').reduce((s,x)=>s+x.weight,0)
  const oddWeight=votes.filter(x=>x.vote==='ÍMPAR').reduce((s,x)=>s+x.weight,0)
  const total=parWeight+oddWeight
  const side:Side|null=!total||parWeight===oddWeight?null:parWeight>oddWeight?'PAR':'ÍMPAR'
  const agreeing=side?votes.filter(x=>x.vote===side).length:0
  const confidence=side&&total?Math.max(parWeight,oddWeight)/total*100:0
  const reasons:string[]=[]
  if(!side) reasons.push('não há maioria ponderada')
  if(confidence<settings.confidence) reasons.push('confiança '+pct(confidence)+' abaixo da mínima de '+settings.confidence+'%')
  if(agreeing<settings.minimumVotes) reasons.push('só '+agreeing+'/7 indicadores concordam; mínimo '+settings.minimumVotes+'/7')
  const now=new Date(), minute=now.getMinutes(), next=minute<20?20:minute<40?40:60
  now.setMinutes(next,0,0)
  return {active:SYMBOL,time:now.toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit'}),side,confidence,agreeing,state:reasons.length?'NÃO LIBERADO':'LIBERADO',reason:reasons.join(' · ')||'Confiança e concordância mínimas cumpridas.'}
}

function evaluate(history:number[],settings:Settings):Backtest {
  const window=Math.max(20,Math.min(500,settings.window)), hits=Array(7).fill(0), tests=Array(7).fill(0)
  let occurrences=0,sg=0,g1=0,g2=0,g3=0,loss=0,pauseRemaining=0
  const warmup=Math.min(history.length-1,Math.max(20,Math.min(window,60)))
  for(let i=warmup;i<history.length;i++){
    const prior=history.slice(Math.max(0,i-window),i), target=parity(history[i]), votes=indicatorVotes(prior,window)
    const scored=votes.map((v,j)=>({...v,weight:tests[j]?Math.max(.5,Math.min(1.5,hits[j]/tests[j]*2)):1}))
    const signal=weightedSignal(scored,settings)
    // Indicator accuracy and weights use only earlier outcomes, never the tick being predicted.
    votes.forEach((v,j)=>{if(v.vote!=='NEUTRO'){tests[j]++;if(v.vote===target)hits[j]++}})
    if(signal.state!=='LIBERADO'||!signal.side) continue
    if(pauseRemaining>0){pauseRemaining--;continue}
    occurrences++
    if(signal.side===target){sg++;continue}
    let recovered=false, outcomeGale=0
    for(let gale=1;gale<=3&&i+gale<history.length;gale++) if(signal.side===parity(history[i+gale])){
      if(gale===1)g1++;else if(gale===2)g2++;else g3++
      recovered=true;outcomeGale=gale;i+=gale;break
    }
    if(!recovered){loss++;i=Math.min(history.length-1,i+3)}
    pauseRemaining=outcomeGale===1?settings.pauseG1:outcomeGale===2?settings.pauseG2:outcomeGale===3?settings.pauseG3:settings.pauseLoss
  }
  const indicators=indicatorVotes(history,window).map((v,j)=>({...v,correct:hits[j],tested:tests[j],accuracy:tests[j]?hits[j]/tests[j]*100:50,weight:tests[j]?Math.max(.5,Math.min(1.5,hits[j]/tests[j]*2)):1}))
  return {occurrences,sg,g1,g2,g3,loss,firstAccuracy:occurrences?sg/occurrences*100:0,galeAccuracy:occurrences?(sg+g1+g2+g3)/occurrences*100:0,indicators}
}
export function getTechnicalProSignal(history:number[],settings:Settings=DEFAULTS):Signal {
  return weightedSignal(indicatorVotes(history,settings.window),settings)
}
/** Read-only confluence adapter; uses the exact PRO signal and release filters. */
export function getTechnicalProConfluenceVote(history:number[]) {
  const signal = getTechnicalProSignal(history)
  return { side: signal.state === 'LIBERADO' ? signal.side : null, confidence: signal.confidence, time: signal.time, state: signal.state, reason: signal.reason }
}

function TechnicalProPage(){
  const market=useMarket(SYMBOL), digits=useMemo(()=>market.ticks.map(lastDigit),[market.ticks])
  useEffect(() => {
    if (!market.historyReady) return
    for (const strategy of ROBOT_STRATEGIES) {
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 100)
      updateVirtualStrategyPerformance(strategy.id, SYMBOL, market.evaluationTicks, 200)
    }
  }, [market.historyReady, market.ticks])
  const [settings,setSettings]=useState<Settings>(()=>readSettings())
  const [backtest,setBacktest]=useState<Backtest|null>(null),[rounds,setRounds]=useState(0),[notice,setNotice]=useState('')
  const update=(patch:Partial<Settings>)=>{const next={...settings,...patch};setSettings(next);saveSettings(next);setBacktest(null);if(patch.confidence!==undefined)setNotice('Confiança mín. atualizada, escala e filtros recalculados.')}
  const preliminary=useMemo(()=>indicatorVotes(digits,settings.window),[digits,settings.window])
  const indicators=backtest?.indicators??preliminary
  const signal=useMemo(()=>weightedSignal(indicators,settings),[indicators,settings])
  const runBacktest=()=>{setRounds(n=>n+1);setBacktest(evaluate(digits,settings));setNotice('Backtest recalculado com as configurações atuais.')}
  return <>
    <header className="site-header"><div className="shell header-row"><Link className="brand" to="/"><span className="brand-icon"><Activity size={20}/></span><span>Go<span className="brand-accent"> Trade</span></span></Link><nav aria-label="Navegação principal"><Link to="/">Painel</Link><Link to="/estrategias">Estratégias</Link><Link to="/transicao-par-impar">Transição Par/Ímpar</Link><Link to="/analise-tecnica-pro" className="nav-current">Análise Técnica PRO</Link><Link to="/confluencia-total">Confluência Total</Link></nav><Link className="button button-outline auth-button" to="/"><ArrowLeft size={15}/> Voltar</Link></div></header>
    <main className="shell dashboard pro-page">
      <header className="dashboard-heading"><div><span className="strategy-eyebrow">GO TRADE / SINAL INDEPENDENTE</span><h1>Análise Técnica PRO, 7 indicadores sobre o histórico de dígitos</h1><p>Sete leituras em paralelo. O sinal só é liberado quando confiança e concordância atingem os mínimos.</p></div><span className={'market-status '+(market.status==='live'?'is-live':'')}><span className="status-dot"/>{market.status==='live'?'Mercado ao vivo':'A ligar ao mercado'}</span></header>
      <section className="pro-disclaimer">Este bloco não altera a tua estratégia, roda em paralelo, testa 7 leituras técnicas no próprio histórico e só libera entrada quando várias concordam. Backtest honesto: se a assertividade ficar perto de 50%, o mercado está aleatório e o certo é não operar.</section>
      <section className="panel pro-signal"><div><span className="strategy-eyebrow">PRÓXIMA ENTRADA SUGERIDA · {SYMBOL}</span><strong className={signal.side==='PAR'?'even':signal.side==='ÍMPAR'?'odd':''}>{signal.side??'SEM LADO'}</strong><div className="pro-signal-meta"><span>Hora {signal.time}</span><span>Confiança {pct(signal.confidence)}</span><span>{signal.agreeing}/7 concordam</span></div></div><div className={'pro-state '+(signal.state==='LIBERADO'?'is-released':'')}>{signal.state}<small>{signal.reason}</small></div></section>
      <section className="panel pro-config"><div className="pro-heading"><Settings2 size={19}/><div><h2>Configuração da análise</h2><p>Filtros recalculados imediatamente e guardados neste navegador.</p></div></div>
        <label className="pro-slider"><span>Confiança mínima para liberar <b>{settings.confidence}%</b></span><input type="range" min="50" max="95" value={settings.confidence} onChange={e=>update({confidence:Number(e.target.value)})}/></label>
        <label className="pro-slider"><span>Indicadores concordando (mín.) <b>{settings.minimumVotes} de 7</b></span><input type="range" min="1" max="7" value={settings.minimumVotes} onChange={e=>update({minimumVotes:Number(e.target.value)})}/></label>
        <div className="pro-fields"><label>Janela de análise (rodadas)<input type="number" min="20" max="500" value={settings.window} onChange={e=>update({window:Math.max(20,Math.min(500,Number(e.target.value)||20))})}/></label><label>Pausa após LOSS (sinais)<input type="number" min="0" max="100" value={settings.pauseLoss} onChange={e=>update({pauseLoss:Math.max(0,Number(e.target.value)||0)})}/></label><label>Pausa após G1 (sinais)<input type="number" min="0" max="100" value={settings.pauseG1} onChange={e=>update({pauseG1:Math.max(0,Number(e.target.value)||0)})}/></label><label>Pausa após G2 (sinais)<input type="number" min="0" max="100" value={settings.pauseG2} onChange={e=>update({pauseG2:Math.max(0,Number(e.target.value)||0)})}/></label><label>Pausa após G3 (sinais)<input type="number" min="0" max="100" value={settings.pauseG3} onChange={e=>update({pauseG3:Math.max(0,Number(e.target.value)||0)})}/></label></div>
        <p className="pro-hint">Autoajuste de peso: cada indicador recebe peso entre 0,5× e 1,5× conforme a taxa histórica de acerto. O backtest mostra os resultados individuais.</p>{notice&&<p className="pro-notice" role="status">{notice}</p>}
      </section>
      <section className="panel pro-indicators"><div className="pro-heading"><BarChart3 size={19}/><div><h2>Os 7 indicadores</h2><p>Voto, valor observado e peso. NEUTRO não entra na concordância.</p></div></div><div className="pro-indicator-list">{indicators.map(item=><article key={item.id}><span className="pro-number">{String(item.id).padStart(2,'0')}</span><div className="pro-indicator-copy"><strong>{item.name}</strong><small>{item.value}</small></div><span className={'pro-vote '+(item.vote==='PAR'?'even':item.vote==='ÍMPAR'?'odd':'')}>{item.vote}</span><span className="pro-weight">{item.weight.toFixed(2).replace('.',',')}×<small>peso</small></span></article>)}</div></section>
      <section className="panel pro-backtest"><div className="pro-heading"><BarChart3 size={19}/><div><h2>Backtest histórico</h2><p>Teste sequencial: cada previsão usa apenas dígitos anteriores ao resultado avaliado.</p></div></div><button className="button button-primary" type="button" onClick={runBacktest}><Play size={15}/> Rodar análise agora</button><div className="pro-rounds">Rodadas analisadas nesta sessão <strong>{rounds}</strong> · Histórico recebido <strong>{digits.length}</strong> dígitos</div>
        {backtest?<><div className="pro-stats"><article><span>Ocorrências</span><strong>{backtest.occurrences}</strong></article><article><span>SG (1º tiro)</span><strong>{backtest.sg}</strong></article><article><span>G1</span><strong>{backtest.g1}</strong></article><article><span>G2</span><strong>{backtest.g2}</strong></article><article><span>G3</span><strong>{backtest.g3}</strong></article><article><span>LOSS</span><strong>{backtest.loss}</strong></article><article><span>Assertividade 1º tiro</span><strong>{pct(backtest.firstAccuracy)}</strong></article><article><span>Com gale (até G3)</span><strong>{pct(backtest.galeAccuracy)}</strong></article></div><p className="pro-advice">{backtest.occurrences===0?'Ainda não houve sinais liberados no histórico.':backtest.firstAccuracy<=52?'Assertividade no 1º tiro perto de 50%: comportamento compatível com aleatoriedade. O correto é não operar.':'Resultado acima de 50% no histórico: não é garantia. Testa primeiro em conta demo.'}</p><h3>Acerto individual e peso automático</h3><div className="original-table-wrap"><table className="original-table"><thead><tr><th>Indicador</th><th>Testes</th><th>Acertos</th><th>Assertividade</th><th>Peso</th></tr></thead><tbody>{backtest.indicators.map(x=><tr key={x.id}><td>{x.id}. {x.name}</td><td>{x.tested}</td><td>{x.correct}</td><td>{pct(x.accuracy)}</td><td>{x.weight.toFixed(2).replace('.',',')}×</td></tr>)}</tbody></table></div></>:<p className="pro-empty">Carrega em “Rodar análise agora” para calcular ocorrências, SG, G1–G3, LOSS e assertividade no histórico disponível.</p>}
      </section>
      <section className="pro-explain"><p><strong>Contador em tempo real:</strong> {digits.length} dígitos recebidos nesta ligação. O feed atual fornece até 100 ticks; uma janela acima disso usa apenas os dados realmente disponíveis.</p><p><strong>Saída preparada para o Robô (ainda desligada):</strong> a função <code>getTechnicalProSignal(history, settings)</code> devolve ativo, hora, lado, confiança, concordância, estado e motivo. Não está ligada ao motor de operações.</p><p><strong>Último dígito recebido:</strong> {digits.length?digits[digits.length-1]:'—'}</p></section>
    </main>
  </>
}

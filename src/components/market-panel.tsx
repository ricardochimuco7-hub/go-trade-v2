import { Activity, Radio } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { MARKET_SYMBOLS, type MarketSymbol, type Tick } from '../lib/deriv'
import { lastDigit, useMarket } from '../lib/use-market'

const number = (value: number, decimals: number) =>
  value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })

const time = (epoch: number) =>
  new Date(epoch * 1000).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

export function MarketStatus({
  status,
}: {
  status: ReturnType<typeof useMarket>['status']
}) {
  return (
    <span
      className={`market-status ${status === 'live' ? 'is-live' : ''}`}
      role="status"
    >
      <span className="status-dot" />
      {status === 'live'
        ? 'Mercado ao vivo'
        : status === 'retrying'
          ? 'Reconectando mercado'
          : 'Conectando mercado'}
    </span>
  )
}

export function MarketPanel({
  ticks,
  symbol,
  onSymbolChange,
  disabled = false,
}: {
  ticks: Tick[]
  symbol: MarketSymbol
  onSymbolChange: (symbol: MarketSymbol) => void
  disabled?: boolean
}) {
  const selectedMarket = MARKET_SYMBOLS.find((market) => market.symbol === symbol) ?? MARKET_SYMBOLS[7]
  const latest = ticks.at(-1)
  const evens = ticks.filter((tick) => lastDigit(tick) % 2 === 0).length
  const even = ticks.length ? Math.round((evens * 1000) / ticks.length) / 10 : 0

  return (
    <section className="panel market-panel" aria-labelledby="market-heading">
      <header className="panel-heading">
        <div className="panel-title">
          <span className="icon-box">
            <Activity size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 id="market-heading">Mercado</h2>
            <p>{selectedMarket.name}</p>
          </div>
        </div>
        <label className="market-picker">
          <span className="sr-only">Selecionar mercado</span>
          <select
            aria-label="Selecionar mercado de volatilidade"
            value={symbol}
            disabled={disabled}
            onChange={(event) => onSymbolChange(event.target.value as MarketSymbol)}
          >
            {MARKET_SYMBOLS.map((market) => (
              <option key={market.symbol} value={market.symbol}>
                {market.name}
              </option>
            ))}
          </select>
        </label>
        <span className="instrument">{symbol}</span>
      </header>

      <div className="quote">
        <span className="meta-label">Cotação atual</span>
        <strong>{latest ? number(latest.quote, latest.pip_size) : '—'}</strong>
      </div>
      <PriceChart ticks={ticks} symbol={symbol} />

      <div className="market-summary">
        <div className="last-tick">
          <span className="meta-label">Último dígito</span>
          <div>
            <strong>{latest ? lastDigit(latest) : '—'}</strong>
            {latest && (
              <span
                className={`digit-type ${lastDigit(latest) % 2 ? 'odd' : 'even'}`}
              >
                {lastDigit(latest) % 2 ? 'Ímpar' : 'Par'}
              </span>
            )}
          </div>
        </div>
        <div className="distribution">
          <div className="distribution-title">
            <span className="meta-label">Distribuição de dígitos</span>
            <span className="tick-count">
              {ticks.length === 100
                ? 'Últimos 100 ticks'
                : `${ticks.length} / 100 ticks`}
            </span>
          </div>
          <div className="ratio-bar" aria-hidden="true">
            {latest && (
              <>
                <span className="even-bar" style={{ flexGrow: even }} />
                <span className="odd-bar" style={{ flexGrow: 100 - even }} />
              </>
            )}
          </div>
          <div className="ratio-labels">
            <span>
              <i className="even-bar" /> Par{' '}
              <b>{latest ? `${number(even, 1)}%` : '—'}</b>
            </span>
            <span>
              <i className="odd-bar" /> Ímpar{' '}
              <b>{latest ? `${number(100 - even, 1)}%` : '—'}</b>
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

function PriceChart({ ticks, symbol }: { ticks: Tick[]; symbol: MarketSymbol }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const first = ticks[0]
  const last = ticks.at(-1)
  const low = ticks.length ? Math.min(...ticks.map((tick) => tick.quote)) : 0
  const high = ticks.length ? Math.max(...ticks.map((tick) => tick.quote)) : 0
  const padding = Math.max((high - low) * 0.15, 0.01)
  const top = high + padding
  const bottom = low - padding

  useEffect(() => {
    if (!canvas.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    const { width, height } = size
    if (!element || !ctx || !width || !height) return
    const ratio = window.devicePixelRatio || 1
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    ctx.scale(ratio, ratio)
    if (!last) return

    const points = ticks.map((tick, index) => ({
      x: 3 + (index / Math.max(ticks.length - 1, 1)) * (width - 13),
      y: 4 + ((top - tick.quote) / (top - bottom)) * (height - 8),
    }))
    const end = points[points.length - 1]
    const path = new Path2D()
    points.forEach(({ x, y }, index) =>
      index === 0 ? path.moveTo(x, y) : path.lineTo(x, y),
    )
    const fill = new Path2D(path)
    fill.lineTo(end.x, height)
    fill.lineTo(points[0].x, height)
    fill.closePath()
    const gradient = ctx.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, 'rgba(203, 246, 105, .25)')
    gradient.addColorStop(1, 'rgba(203, 246, 105, .015)')
    ctx.fillStyle = gradient
    ctx.fill(fill)
    ctx.strokeStyle = '#c9f368'
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.stroke(path)
    ctx.beginPath()
    ctx.arc(end.x, end.y, 4, 0, Math.PI * 2)
    ctx.fillStyle = '#d9fb8a'
    ctx.fill()
  }, [ticks, size, last, top, bottom])

  return (
    <figure
      className={`chart ${last ? 'chart-has-data' : ''}`}
      aria-label={
        last
          ? `Gráfico das últimas ${ticks.length} cotações de ${symbol}`
          : 'Gráfico sem cotações'
      }
    >
      <div className="chart-body">
        <div className="chart-plot">
          <canvas ref={canvas} aria-hidden="true" />
          {!last && (
            <div className="chart-empty">
              <Radio size={19} aria-hidden="true" /> Aguardando cotações da
              Deriv
            </div>
          )}
        </div>
        <div className="chart-prices" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((mark) => (
            <span key={mark}>
              {last
                ? number(top - ((top - bottom) * mark) / 4, last.pip_size)
                : '—'}
            </span>
          ))}
        </div>
      </div>
      <div className="chart-times" aria-hidden="true">
        {first && last && first !== last && (
          <>
            <span>{time(first.epoch)}</span>
            <span>{time(ticks[Math.floor(ticks.length / 2)].epoch)}</span>
            <span>{time(last.epoch)}</span>
          </>
        )}
      </div>
    </figure>
  )
}

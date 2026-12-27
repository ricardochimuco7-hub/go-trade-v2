import { useEffect, useState } from 'react'

import { MARKET_SOCKET, SYMBOL, readMessage, send, type Tick } from './deriv'

export function useMarket(symbol: string = SYMBOL) {
  const [ticks, setTicks] = useState<Tick[]>([])
  const [status, setStatus] = useState<'connecting' | 'live' | 'retrying'>(
    'connecting',
  )

  useEffect(() => {
    setTicks([])
    setStatus('connecting')
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    let attempts = 0

    function connect() {
      const connection = new WebSocket(MARKET_SOCKET)
      socket = connection
      let history:
        { prices: number[]; times: number[]; precision?: number } | undefined
      let precision: number | undefined
      let series: Tick[] = []
      function armWatchdog() {
        clearTimeout(watchdog)
        watchdog = setTimeout(() => connection.close(), 16_000)
      }

      function update(tick?: Tick) {
        const window = new Map(series.map((sample) => [sample.epoch, sample]))
        const historyPrecision = history?.precision ?? precision
        if (history && historyPrecision !== undefined) {
          const { prices, times } = history
          for (const [index, quote] of prices.entries()) {
            const epoch = times[index]
            if (
              Number.isFinite(quote) &&
              Number.isFinite(epoch) &&
              !window.has(epoch)
            ) {
              window.set(epoch, { epoch, quote, pip_size: historyPrecision })
            }
          }
          history = undefined
        }
        if (tick) window.set(tick.epoch, tick)
        series = [...window.values()]
          .sort((a, b) => a.epoch - b.epoch)
          .slice(-5000)
        if (series.length) setTicks(series)
      }

      armWatchdog()
      connection.onopen = () => {
        send(connection, { ticks: symbol, subscribe: 1, req_id: 1 })
        send(connection, {
          ticks_history: symbol,
          count: 5000,
          end: 'latest',
          style: 'ticks',
          req_id: 2,
        })
      }
      connection.onmessage = ({ data }) => {
        if (disposed) return
        const message = readMessage(data)
        if (message?.error && message.req_id === 1) connection.close()
        if (
          message?.history &&
          Array.isArray(message.history.prices) &&
          Array.isArray(message.history.times)
        ) {
          history = { ...message.history, precision: message.pip_size }
          update()
        }
        const sample = message?.tick
        if (
          !sample ||
          !Number.isFinite(sample.quote) ||
          !Number.isFinite(sample.epoch)
        )
          return
        if (
          Number.isInteger(sample.pip_size) &&
          sample.pip_size >= 0 &&
          sample.pip_size <= 12
        ) {
          precision = sample.pip_size
        }
        if (precision === undefined) return
        attempts = 0
        armWatchdog()
        update({ ...sample, pip_size: precision })
        setStatus('live')
      }
      connection.onerror = () => connection.close()
      connection.onclose = () => {
        clearTimeout(watchdog)
        if (disposed) return
        setStatus('retrying')
        retry = setTimeout(connect, Math.min(20_000, 1000 * 2 ** attempts++))
      }
    }

    connect()
    return () => {
      disposed = true
      clearTimeout(retry)
      clearTimeout(watchdog)
      socket?.close()
    }
  }, [symbol])

  return { ticks, status }
}

export function lastDigit(tick: Tick) {
  return Number(tick.quote.toFixed(tick.pip_size).slice(-1))
}

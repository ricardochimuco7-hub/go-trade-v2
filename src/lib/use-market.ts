import { useEffect, useState } from 'react'

import { MARKET_SOCKET, SYMBOL, readMessage, send, type Tick } from './deriv'

const CACHE_PREFIX = 'go-trade-v2.ticks-8h.'
const EIGHT_HOURS = 8 * 60 * 60

export function useMarket(symbol: string = SYMBOL) {
  const [ticks, setTicks] = useState<Tick[]>([])
  const [status, setStatus] = useState<'connecting' | 'live' | 'retrying'>(
    'connecting',
  )
  const [historyReady, setHistoryReady] = useState(false)

  useEffect(() => {
    let cached: Tick[] = []
    try {
      const stored = localStorage.getItem(CACHE_PREFIX + symbol)
      if (stored) cached = (JSON.parse(stored) as Tick[]).filter((tick) => Number.isFinite(tick.epoch) && tick.epoch >= Math.floor(Date.now() / 1000) - EIGHT_HOURS)
    } catch { cached = [] }
    setTicks(cached)
    const now = Math.floor(Date.now() / 1000)
    const cachedCoversWindow = cached.length > 0 && cached.at(-1)!.epoch - cached[0].epoch >= EIGHT_HOURS - 60
    const cachedIsCurrent = cached.length > 0 && cached.at(-1)!.epoch >= now - 2
    setHistoryReady(cachedCoversWindow && cachedIsCurrent)
    setStatus('connecting')
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined
    let cacheTimer: ReturnType<typeof setTimeout> | undefined
    let currentSeries: Tick[] = [...cached]
    let disposed = false
    let attempts = 0

    function connect() {
      const connection = new WebSocket(MARKET_SOCKET)
      socket = connection
      let history:
        { prices: number[]; times: number[]; precision?: number } | undefined
      let precision: number | undefined
      let series: Tick[] = [...currentSeries]
      const nowEpoch = Math.floor(Date.now() / 1000)
      const latestCachedEpoch = currentSeries.at(-1)?.epoch ?? nowEpoch
      const historyStart = currentSeries.length && latestCachedEpoch - currentSeries[0].epoch >= EIGHT_HOURS - 60
        ? latestCachedEpoch
        : latestCachedEpoch - EIGHT_HOURS
      let historyEnd = 'latest'
      let historyReq = 2
      let previousEarliest = Number.POSITIVE_INFINITY
      if (historyStart > nowEpoch) setHistoryReady(currentSeries.length > 0 && (currentSeries.at(-1)!.epoch - currentSeries[0].epoch >= EIGHT_HOURS - 60))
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
          .filter((sample) => sample.epoch >= Math.floor(Date.now() / 1000) - EIGHT_HOURS)
          .sort((a, b) => a.epoch - b.epoch)
        currentSeries = series
        if (series.length) {
          setTicks(series)
          if (!cacheTimer) {
            cacheTimer = setTimeout(() => {
              cacheTimer = undefined
              try { localStorage.setItem(CACHE_PREFIX + symbol, JSON.stringify(currentSeries)) } catch { /* Cache is optional when storage is full. */ }
            }, 5000)
          }
        }
      }

      armWatchdog()
      connection.onopen = () => {
        send(connection, { ticks: symbol, subscribe: 1, req_id: 1 })
        if (historyStart <= Math.floor(Date.now() / 1000)) {
          send(connection, {
            ticks_history: symbol,
            start: historyStart,
            end: historyEnd,
            count: 5000,
            style: 'ticks',
            req_id: historyReq,
          })
        }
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
          const times = message.history.times.filter(Number.isFinite)
          const earliest = times.length ? Math.min(...times) : 0
          if (earliest > historyStart && earliest < previousEarliest) {
            previousEarliest = earliest
            historyEnd = String(earliest - 1)
            historyReq += 1
            send(connection, {
              ticks_history: symbol,
              start: historyStart,
              end: historyEnd,
              count: 5000,
              style: 'ticks',
              req_id: historyReq,
            })
          } else {
            setHistoryReady(currentSeries.length > 0 && (currentSeries.at(-1)!.epoch - currentSeries[0].epoch >= EIGHT_HOURS - 60))
            clearTimeout(cacheTimer)
            cacheTimer = undefined
            try { localStorage.setItem(CACHE_PREFIX + symbol, JSON.stringify(series)) } catch { /* Cache is optional when storage is full. */ }
          }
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
        clearTimeout(cacheTimer)
        cacheTimer = undefined
        try { if (currentSeries.length) localStorage.setItem(CACHE_PREFIX + symbol, JSON.stringify(currentSeries)) } catch { /* Cache is optional when storage is full. */ }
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
      clearTimeout(cacheTimer)
      try { if (currentSeries.length) localStorage.setItem(CACHE_PREFIX + symbol, JSON.stringify(currentSeries)) } catch { /* Cache is optional when storage is full. */ }
      socket?.close()
    }
  }, [symbol])

  return { ticks, status, historyReady }
}

export function lastDigit(tick: Tick) {
  return Number(tick.quote.toFixed(tick.pip_size).slice(-1))
}

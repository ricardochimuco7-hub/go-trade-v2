import { useEffect, useState } from 'react'

import { MARKET_SOCKET, readMessage, send, type Tick } from './deriv'

export function useMarket(symbol: string) {
  const [ticks, setTicks] = useState<Tick[]>([])
  const [historyReady, setHistoryReady] = useState(false)
  const [evaluationTicks, setEvaluationTicks] = useState<Tick[]>([])
  const [status, setStatus] = useState<'connecting' | 'live' | 'retrying'>(
    'connecting',
  )

  useEffect(() => {
    setTicks([])
    setHistoryReady(false)
    setEvaluationTicks([])
    setStatus('connecting')
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    const historyAbort = new AbortController()
    let attempts = 0

    function connect() {
      const connection = new WebSocket(MARKET_SOCKET)
      socket = connection
      let history:
        { prices: number[]; times: number[]; precision?: number } | undefined
      let precision: number | undefined
      let series: Tick[] = []
      let extendedHistory: Tick[] = []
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
          .slice(-200)
        if (series.length) setTicks(series)
        if (extendedHistory.length && tick) {
          // Keep the rolling six-hour evaluation window ordered without
          // rebuilding and sorting the entire history on every live tick.
          setEvaluationTicks(current => {
            const cutoff = tick.epoch - 6 * 60 * 60
            const recent = current.filter(sample => sample.epoch >= cutoff)
            const last = recent[recent.length - 1]
            if (last && tick.epoch < last.epoch) {
              const combined = new Map(recent.map(sample => [sample.epoch, sample]))
              combined.set(tick.epoch, tick)
              return [...combined.values()].sort((a, b) => a.epoch - b.epoch)
            }
            if (last?.epoch === tick.epoch) {
              return [...recent.slice(0, -1), tick]
            }
            return [...recent, tick]
          })
        }
      }

      armWatchdog()
      connection.onopen = () => {
        send(connection, { ticks: symbol, subscribe: 1, req_id: 1 })
        send(connection, {
          ticks_history: symbol,
          count: 200,
          end: 'latest',
          style: 'ticks',
          req_id: 2,
        })
      }
      connection.onmessage = ({ data }) => {
        if (disposed) return
        const message = readMessage(data)
        if (message?.error && message.req_id === 1) connection.close()
        if (message?.error && message.req_id === 2) {
          // If the initial history request is rejected for this symbol,
          // keep the live feed usable and evaluate against its rolling ticks.
          setEvaluationTicks(series)
          setHistoryReady(true)
        }
        if (
          message?.history &&
          Array.isArray(message.history.prices) &&
          Array.isArray(message.history.times)
        ) {
          history = { ...message.history, precision: message.pip_size }
          update()
          void fetchMarketHistory(symbol, 6, historyAbort.signal).then(historyTicks => {
            if (disposed) return
            extendedHistory = historyTicks
            const combined = new Map(historyTicks.map(sample => [sample.epoch, sample]))
            for (const sample of series) combined.set(sample.epoch, sample)
            setEvaluationTicks([...combined.values()].sort((a, b) => a.epoch - b.epoch))
            setHistoryReady(true)
          }).catch(() => {
            if (disposed) return
            setEvaluationTicks(series)
            setHistoryReady(true)
          })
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
      historyAbort.abort()
      clearTimeout(retry)
      clearTimeout(watchdog)
      socket?.close()
    }
  }, [symbol])

  return { ticks, evaluationTicks: evaluationTicks.length ? evaluationTicks : ticks, status, historyReady }
}

export function lastDigit(tick: Tick) {
  return Number(tick.quote.toFixed(tick.pip_size).slice(-1))
}


/**
 * Loads public tick history in pages, stopping at the requested time boundary.
 * The Deriv public feed may cap each response, so older pages are requested
 * using the oldest returned epoch. Results are deduplicated and sorted.
 */
export async function fetchMarketHistory(symbol: string, hours: number, signal?: AbortSignal) {
  const from = Math.floor(Date.now() / 1000) - Math.max(1, hours) * 3600
  const socket = new WebSocket(MARKET_SOCKET)
  const samples = new Map<number, Tick>()
  let precision: number | undefined
  let requestId = 10
  let finished = false

  return await new Promise<Tick[]>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      if (!finished) {
        finished = true
        socket.close()
        reject(new Error('A Deriv demorou demasiado para devolver o histórico.'))
      }
    }, 60_000)

    const finish = (error?: Error) => {
      if (finished) return
      finished = true
      window.clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
      socket.close()
      const result = [...samples.values()].filter(sample => sample.epoch >= from).sort((a, b) => a.epoch - b.epoch)
      if (error && result.length === 0) reject(error)
      else resolve(result)
    }
    const onAbort = () => finish(new DOMException('Carregamento do histórico cancelado.', 'AbortError'))
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    const requestPage = (end?: number) => {
      const req_id = requestId++
      send(socket, {
        ticks_history: symbol,
        end: end ?? 'latest',
        count: 5000,
        style: 'ticks',
        req_id,
      })
    }

    socket.onopen = () => requestPage()
    socket.onmessage = ({ data }) => {
      const message = readMessage(data)
      if (!message) return
      if (message.error) {
        finish(new Error('A Deriv não permitiu recuperar todo o histórico público.'))
        return
      }
      if (!message.history || !Array.isArray(message.history.times) || !Array.isArray(message.history.prices)) return
      if (Number.isInteger(message.pip_size)) precision = message.pip_size
      if (precision === undefined) {
        finish(new Error('A Deriv não informou a precisão dos preços do histórico.'))
        return
      }
      message.history.times.forEach((epoch, index) => {
        const quote = message.history?.prices[index]
        if (Number.isFinite(epoch) && Number.isFinite(quote)) {
          samples.set(epoch, { epoch, quote: quote as number, pip_size: precision as number })
        }
      })
      const oldest = Math.min(...message.history.times.filter(Number.isFinite))
      if (!Number.isFinite(oldest) || oldest <= from || message.history.times.length === 0) {
        finish()
      } else if (message.history.times.length < 2) {
        finish()
      } else {
        requestPage(oldest - 1)
      }
    }
    socket.onerror = () => finish(new Error('Não foi possível ligar ao histórico público da Deriv.'))
    socket.onclose = () => {
      if (!finished) finish(new Error('A ligação ao histórico da Deriv foi interrompida.'))
    }
  })
}

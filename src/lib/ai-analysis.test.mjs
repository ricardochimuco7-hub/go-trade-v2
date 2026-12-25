import test from 'node:test'
import assert from 'node:assert/strict'

import { analyzeMarket } from './ai-analysis.ts'
import { canProposeNextTrade } from './trading-guards.ts'
import { shouldWatchConfirmedBuy, stopDisposition } from './trading-lifecycle.ts'

function ticksFrom(values) {
  return values.map((quote, index) => ({
    epoch: 1_700_000_000 + index,
    quote,
    pip_size: 2,
  }))
}

test('analysis waits when fewer than 30 valid quotes are available', () => {
  const result = analyzeMarket(ticksFrom(Array.from({ length: 29 }, (_, i) => 100 + i)))
  assert.equal(result.regime, 'dados-insuficientes')
  assert.equal(result.bias, 'AGUARDAR')
  assert.equal(result.rsi, null)
  assert.equal(result.confluence, 0)
})

test('analysis identifies aligned upward technical readings without claiming probability', () => {
  const result = analyzeMarket(ticksFrom(Array.from({ length: 60 }, (_, i) => 100 + i * 0.1)))
  assert.equal(result.regime, 'alta')
  assert.equal(result.bias, 'CALL')
  assert.equal(result.confluence, 2)
  assert.match(result.reasons.join(' '), /não confirma uma vantagem estatística/)
})

test('analysis identifies aligned downward technical readings', () => {
  const result = analyzeMarket(ticksFrom(Array.from({ length: 60 }, (_, i) => 200 - i * 0.1)))
  assert.equal(result.regime, 'baixa')
  assert.equal(result.bias, 'PUT')
  assert.equal(result.confluence, 2)
})

test('analysis recommends waiting in a flat market', () => {
  const result = analyzeMarket(ticksFrom(Array.from({ length: 60 }, () => 100)))
  assert.equal(result.regime, 'lateral')
  assert.equal(result.bias, 'AGUARDAR')
  assert.equal(result.confluence, 0)
})

test('analysis filters non-finite quotes before evaluating sample size', () => {
  const values = [...Array.from({ length: 29 }, (_, i) => 100 + i), Number.NaN]
  const result = analyzeMarket(ticksFrom(values))
  assert.equal(result.regime, 'dados-insuficientes')
  assert.equal(result.bias, 'AGUARDAR')
})

test('analysis always returns three strategy comparisons with finite metrics', () => {
  const result = analyzeMarket(ticksFrom(Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 0.4 + i * 0.01)))
  assert.equal(result.strategies.length, 3)
  assert.ok(result.rsi === null || Number.isFinite(result.rsi))
  assert.ok(result.emaFast === null || Number.isFinite(result.emaFast))
  assert.ok(result.emaSlow === null || Number.isFinite(result.emaSlow))
  assert.ok(result.movement === null || Number.isFinite(result.movement))
})

test('proposal gate allows a configured active session', () => {
  assert.equal(canProposeNextTrade({ mode: 'running', stake: 1 }, false, false, true), true)
})

test('proposal gate blocks immediately after a stop request', () => {
  assert.equal(canProposeNextTrade({ mode: 'running', stake: 1 }, true, false, true), false)
})

test('proposal gate blocks while an order is pending', () => {
  assert.equal(canProposeNextTrade({ mode: 'running', stake: 1 }, false, true, true), false)
})

test('proposal gate blocks when stopping, idle or awaiting review', () => {
  for (const mode of ['stopping', 'idle', 'review']) {
    assert.equal(canProposeNextTrade({ mode, stake: 1 }, false, false, true), false)
  }
})

test('proposal gate blocks without settings or a valid stake', () => {
  assert.equal(canProposeNextTrade({ mode: 'running', stake: 1 }, false, false, false), false)
  assert.equal(canProposeNextTrade({ mode: 'running', stake: null }, false, false, true), false)
})


test('stop discards an unanswered proposal but waits for a sent buy or live contract', () => {
  assert.equal(stopDisposition(undefined), 'stop-now')
  assert.equal(stopDisposition('proposal'), 'stop-now')
  assert.equal(stopDisposition('buy'), 'wait-for-contract')
  assert.equal(stopDisposition('contract'), 'wait-for-contract')
})

test('a confirmed buy remains tracked after a stop request', () => {
  assert.equal(shouldWatchConfirmedBuy('running'), true)
  assert.equal(shouldWatchConfirmedBuy('stopping'), true)
  assert.equal(shouldWatchConfirmedBuy('idle'), false)
  assert.equal(shouldWatchConfirmedBuy('review'), false)
})

test('a late confirmed buy must be followed by contract settlement, not another proposal', () => {
  const mode = 'stopping'
  const buyConfirmed = true
  const shouldSubscribe = buyConfirmed && shouldWatchConfirmedBuy(mode)
  const mayStartAnotherSessionTrade = canProposeNextTrade(
    { mode, stake: 1 },
    true,
    false,
    true,
  )
  assert.equal(shouldSubscribe, true)
  assert.equal(mayStartAnotherSessionTrade, false)
})

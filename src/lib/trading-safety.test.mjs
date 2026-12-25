import test from 'node:test'
import assert from 'node:assert/strict'

import { canProposeNextTrade } from './trading-guards.ts'
import { shouldWatchConfirmedBuy, stopDisposition } from './trading-lifecycle.ts'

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

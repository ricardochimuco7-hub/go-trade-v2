import test from 'node:test'
import assert from 'node:assert/strict'

import { shouldWatchConfirmedBuy, stopDisposition } from './trading-lifecycle.ts'

test('stopping discards an unanswered proposal immediately', () => {
  assert.equal(stopDisposition('proposal'), 'stop-now')
  assert.equal(stopDisposition(undefined), 'stop-now')
})

test('stopping keeps tracking a buy or live contract', () => {
  assert.equal(stopDisposition('buy'), 'wait-for-contract')
  assert.equal(stopDisposition('contract'), 'wait-for-contract')
})

test('a confirmed buy is tracked while running or stopping', () => {
  assert.equal(shouldWatchConfirmedBuy('running'), true)
  assert.equal(shouldWatchConfirmedBuy('stopping'), true)
})

test('a confirmed buy is not newly tracked in idle or review mode', () => {
  assert.equal(shouldWatchConfirmedBuy('idle'), false)
  assert.equal(shouldWatchConfirmedBuy('review'), false)
})

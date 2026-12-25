import test from 'node:test'
import assert from 'node:assert/strict'

import { canProposeNextTrade } from './trading-guards.ts'

const running = { mode: 'running', stake: 1 }

test('allows a proposal only for an active configured session', () => {
  assert.equal(canProposeNextTrade(running, false, false, true), true)
})

test('blocks proposals after a stop request or while an order is pending', () => {
  assert.equal(canProposeNextTrade(running, true, false, true), false)
  assert.equal(canProposeNextTrade(running, false, true, true), false)
})

test('blocks proposals without settings, stake, or running mode', () => {
  assert.equal(canProposeNextTrade(running, false, false, false), false)
  assert.equal(canProposeNextTrade({ mode: 'running', stake: null }, false, false, true), false)
  assert.equal(canProposeNextTrade({ mode: 'stopping', stake: 1 }, false, false, true), false)
  assert.equal(canProposeNextTrade({ mode: 'idle', stake: 1 }, false, false, true), false)
})

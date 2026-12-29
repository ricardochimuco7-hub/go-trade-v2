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


test('two Gales means initial stake plus Gale 1 and Gale 2', async () => {
  const { nextMartingaleStep } = await import('./trading-guards.ts')
  assert.equal(nextMartingaleStep(1, 2, -1), 2)
  assert.equal(nextMartingaleStep(2, 2, -1), 3)
  assert.equal(nextMartingaleStep(3, 2, -1), 1)
})

test('Martingale win or break-even resets to the initial level', async () => {
  const { nextMartingaleStep } = await import('./trading-guards.ts')
  assert.equal(nextMartingaleStep(2, 2, 0.5), 1)
  assert.equal(nextMartingaleStep(3, 2, 0), 1)
})

test('Martingale respects the configured number of Gales', async () => {
  const { nextMartingaleStep } = await import('./trading-guards.ts')
  assert.equal(nextMartingaleStep(1, 0, -1), 1)
  assert.equal(nextMartingaleStep(2, 4, -1), 3)
})

test('Martingale win resets the next entry before a later loss', async () => {
  const { nextMartingaleStep } = await import('./trading-guards.ts')
  let step = 1
  step = nextMartingaleStep(step, 2, 0.30)
  assert.equal(step, 1)
  step = nextMartingaleStep(step, 2, -0.77)
  assert.equal(step, 2)
})

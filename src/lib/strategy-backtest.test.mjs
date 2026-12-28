import test from 'node:test'
import assert from 'node:assert/strict'

import { backtestStrategies } from './strategy-backtest.ts'

const strategy = {
  id: 'even-2',
  name: '2 pares → Ímpar',
  triggerParity: 'even',
  sequenceLength: 2,
  contract: 'DIGITODD',
  enabled: true,
}

const ticks = [2, 4, 5, 2, 4, 6].map((digit, epoch) => ({
  epoch,
  quote: digit,
  pip_size: 0,
}))

test('Martingale cycle accuracy counts a cycle as successful after any hit within its levels', () => {
  const [result] = backtestStrategies(ticks, [strategy], 2)
  assert.equal(result.operations, 1)
  assert.equal(result.cycles, 1)
  assert.equal(result.wins, 1)
  assert.equal(result.losses, 0)
  assert.equal(result.accuracy, 100)
})

test('one-level cycles count each signal independently as a win or loss', () => {
  const [result] = backtestStrategies(ticks, [strategy], 1)
  assert.equal(result.cycles, 2)
  assert.equal(result.wins, 1)
  assert.equal(result.losses, 1)
  assert.equal(result.accuracy, 50)
})


test('a gale uses the immediately following tick in the original contract direction', () => {
  const galeTicks = [2, 4, 6, 5].map((digit, epoch) => ({
    epoch,
    quote: digit,
    pip_size: 0,
  }))
  const [result] = backtestStrategies(galeTicks, [strategy], 2)
  assert.equal(result.operations, 2)
  assert.equal(result.cycles, 1)
  assert.equal(result.wins, 1)
  assert.equal(result.losses, 0)
  assert.equal(result.accuracy, 100)
})

test('incomplete trailing Martingale cycles are excluded from the percentage', () => {
  const [result] = backtestStrategies(ticks, [strategy], 3)
  assert.equal(result.operations, 1)
  assert.equal(result.cycles, 1)
  assert.equal(result.wins, 1)
  assert.equal(result.losses, 0)
  assert.equal(result.accuracy, 100)
})

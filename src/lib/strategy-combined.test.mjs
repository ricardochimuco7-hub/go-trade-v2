import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_STRATEGIES, getStrategySignals } from './strategy-config.ts'

test('3 and 4 tick parity rules can both remain enabled for even and odd runs', () => {
  const enabled = DEFAULT_STRATEGIES.filter((strategy) => strategy.id !== 'confluence-2h-8h')

  assert.deepEqual(getStrategySignals('even', 3, enabled), [
    { strategyId: 'even-3', type: 'DIGITODD' },
  ])
  assert.deepEqual(getStrategySignals('even', 4, enabled), [
    { strategyId: 'even-4', type: 'DIGITODD' },
  ])
  assert.deepEqual(getStrategySignals('odd', 3, enabled), [
    { strategyId: 'odd-3', type: 'DIGITEVEN' },
  ])
  assert.deepEqual(getStrategySignals('odd', 4, enabled), [
    { strategyId: 'odd-4', type: 'DIGITEVEN' },
  ])
})

test('disabling one rule does not disable the other threshold or direction', () => {
  const enabled = DEFAULT_STRATEGIES
    .filter((strategy) => strategy.id !== 'confluence-2h-8h')
    .map((strategy) => ({ ...strategy, enabled: strategy.id !== 'even-3' }))

  assert.deepEqual(getStrategySignals('even', 3, enabled), [])
  assert.deepEqual(getStrategySignals('even', 4, enabled), [
    { strategyId: 'even-4', type: 'DIGITODD' },
  ])
  assert.deepEqual(getStrategySignals('odd', 3, enabled), [
    { strategyId: 'odd-3', type: 'DIGITEVEN' },
  ])
})

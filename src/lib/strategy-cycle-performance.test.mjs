import test from 'node:test'
import assert from 'node:assert/strict'

import { recordStrategyCycleResult, readStrategyCyclePerformance } from './strategy-cycle-performance.ts'

function withStorage(run) {
  const previous = globalThis.localStorage
  const data = new Map()
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
  }
  try { run() } finally {
    if (previous === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previous
  }
}

test('cycle accuracy counts a recovered Martingale sequence as one win', () => {
  withStorage(() => {
    // The contract-by-contract losses are intentionally not recorded here.
    // Only the final recovered cycle result is sent to the strategy metric.
    recordStrategyCycleResult('demo', 'even-3', 'cycle-1', 0.5)
    const stats = readStrategyCyclePerformance('demo', 'even-3')
    assert.deepEqual(stats, { wins: 1, losses: 0, neutral: 0, completed: 1, accuracy: 100 })
  })
})

test('cycle accuracy records a fully exhausted recovery as one loss', () => {
  withStorage(() => {
    recordStrategyCycleResult('demo', 'even-3', 'cycle-2', -7)
    const stats = readStrategyCyclePerformance('demo', 'even-3')
    assert.deepEqual(stats, { wins: 0, losses: 1, neutral: 0, completed: 1, accuracy: 0 })
  })
})

test('cycle result is idempotent and separated by strategy and account', () => {
  withStorage(() => {
    recordStrategyCycleResult('demo', 'even-3', 'same-cycle', 1)
    recordStrategyCycleResult('demo', 'even-3', 'same-cycle', -1)
    recordStrategyCycleResult('demo', 'odd-3', 'same-cycle', -1)
    recordStrategyCycleResult('real', 'even-3', 'same-cycle', -1)
    assert.equal(readStrategyCyclePerformance('demo', 'even-3').wins, 1)
    assert.equal(readStrategyCyclePerformance('demo', 'even-3').completed, 1)
    assert.equal(readStrategyCyclePerformance('demo', 'odd-3').losses, 1)
    assert.equal(readStrategyCyclePerformance('real', 'even-3').losses, 1)
  })
})

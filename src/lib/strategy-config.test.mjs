import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_STRATEGIES,
  calculatePerformance,
  getStrategySignals,
  validateStrategy,
} from './strategy-config.ts'

test('built-in parity strategies can be selected independently or together', () => {
  const onlyThree = DEFAULT_STRATEGIES.map((item) => ({ ...item, enabled: item.id === 'even-3' }))
  assert.deepEqual(getStrategySignals('even', 3, onlyThree), [{ strategyId: 'even-3', type: 'DIGITODD' }])
  assert.deepEqual(getStrategySignals('odd', 3, onlyThree), [])
  const together = DEFAULT_STRATEGIES.map((item) => ({ ...item, enabled: item.id === 'even-3' || item.id === 'odd-3' }))
  assert.equal(getStrategySignals('even', 3, together).length, 1)
  assert.equal(getStrategySignals('odd', 3, together).length, 1)
})

test('custom parity rules accept sequence lengths from two to ten', () => {
  const custom = { id: 'even-5', name: '5 pares → Ímpar', triggerParity: 'even', sequenceLength: 5, contract: 'DIGITODD', enabled: true }
  assert.equal(validateStrategy(custom, DEFAULT_STRATEGIES), '')
  assert.equal(getStrategySignals('even', 5, [custom])[0]?.strategyId, 'even-5')
})

test('custom strategy validation rejects invalid and duplicate rules', () => {
  const duplicate = { id: 'another-even-3', name: 'Outra', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITODD', enabled: true }
  assert.match(validateStrategy(duplicate, DEFAULT_STRATEGIES), /Já existe/)
  assert.match(validateStrategy({ ...duplicate, sequenceLength: 11 }, []), /entre 2 e 10/)
  assert.match(validateStrategy({ ...duplicate, sequenceLength: 5, contract: 'DIGITEVEN' }, []), /paridade oposta/)
})

test('accuracy uses completed wins and losses only and has no invented zero-trade percentage', () => {
  assert.deepEqual(calculatePerformance(0, 0), { wins: 0, losses: 0, neutral: 0, completed: 0, accuracy: null })
  assert.deepEqual(calculatePerformance(3, 1), { wins: 3, losses: 1, neutral: 0, completed: 4, accuracy: 75 })
  assert.equal(calculatePerformance(3, 1, 1).accuracy, 60)
})


test('combined Even/Odd strategy is an additional built-in and maps both parities', () => {
  const strategy = DEFAULT_STRATEGIES.find((item) => item.id === 'evenodd-4')
  assert.ok(strategy)
  assert.equal(strategy.sequenceLength, 4)
  assert.equal(strategy.enabled, true)
  assert.deepEqual(getStrategySignals('even', 4, [strategy]), [{ strategyId: 'evenodd-4', type: 'DIGITODD' }])
  assert.deepEqual(getStrategySignals('odd', 4, [strategy]), [{ strategyId: 'evenodd-4', type: 'DIGITEVEN' }])
})

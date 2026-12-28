import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_STRATEGIES,
  ensureAtLeastOneParityStrategy,
  calculatePerformance,
  getStrategySignals,
  validateStrategy,
  readStrategies,
  saveStrategies,
  readRecoveryMode,
  saveRecoveryMode,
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

test('at least one sequence parity strategy stays active when saved choices are all off', () => {
  const disabled = DEFAULT_STRATEGIES.map((item) => ({ ...item, enabled: false }))
  const safe = ensureAtLeastOneParityStrategy(disabled)
  assert.equal(safe.some((item) => item.enabled && item.kind !== 'confluence' && item.id !== 'confluence-2h-8h'), true)
  assert.equal(safe.find((item) => item.id === 'even-3')?.enabled, true)
  assert.equal(safe.find((item) => item.id === 'confluence-2h-8h')?.enabled, false)
})

test('confluence alone is supplemented with an active parity sequence strategy', () => {
  const confluence = DEFAULT_STRATEGIES.find((item) => item.id === 'confluence-2h-8h')
  assert.ok(confluence)
  const safe = ensureAtLeastOneParityStrategy([confluence])
  assert.equal(safe.some((item) => item.enabled && item.kind !== 'confluence' && item.id !== 'confluence-2h-8h'), true)
})


test('confluence is enabled by default and existing saved settings are migrated once', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  try {
    storage.setItem('go-trade-v2.supabase-session', JSON.stringify({ user: { id: 'test-user' } }))
    const key = (name) => `go-trade-v2.user.test-user.${name}`
    const saved = DEFAULT_STRATEGIES.map((item) =>
      item.id === 'confluence-2h-8h' ? { ...item, enabled: false } : item,
    )
    storage.setItem(key('go-trade-v2.strategies.v1'), JSON.stringify(saved))
    const migrated = readStrategies()
    assert.equal(migrated.find((item) => item.id === 'confluence-2h-8h')?.enabled, true)
    assert.equal(storage.getItem(key('go-trade-v2.confluence-enable-migration.v1')), 'done')

    const userChoice = migrated.map((item) =>
      item.id === 'confluence-2h-8h' ? { ...item, enabled: false } : item,
    )
    saveStrategies(userChoice)
    assert.equal(readStrategies().find((item) => item.id === 'confluence-2h-8h')?.enabled, false)
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
    else delete globalThis.localStorage
  }
})


test('normal and recovery operation models are stored and legacy gale settings migrate to recovery', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  try {
    assert.equal(readRecoveryMode(), 'recovery')
    storage.setItem('go-trade-v2.recovery-mode.v1', 'confirmed')
    assert.equal(readRecoveryMode(), 'recovery')
    saveRecoveryMode('normal')
    assert.equal(readRecoveryMode(), 'normal')
    saveRecoveryMode('recovery')
    assert.equal(readRecoveryMode(), 'recovery')
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
    else delete globalThis.localStorage
  }
})

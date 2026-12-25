import test from 'node:test'
import assert from 'node:assert/strict'
import { selectFreshAiContract } from './ai-execution.ts'

test('AI execution accepts a fresh CALL signal', () => {
  assert.deepEqual(selectFreshAiContract('CALL', 101, 100), { type: 'CALL', epoch: 101 })
})

test('AI execution accepts a fresh PUT signal', () => {
  assert.deepEqual(selectFreshAiContract('PUT', 102, 100), { type: 'PUT', epoch: 102 })
})

test('AI execution waits when analysis has no direction', () => {
  assert.equal(selectFreshAiContract('AGUARDAR', 101, 100), null)
})

test('AI execution rejects a repeated or old tick', () => {
  assert.equal(selectFreshAiContract('CALL', 100, 100), null)
  assert.equal(selectFreshAiContract('PUT', 99, 100), null)
})

test('AI execution rejects invalid tick epochs', () => {
  assert.equal(selectFreshAiContract('CALL', Number.NaN, 0), null)
  assert.equal(selectFreshAiContract('PUT', Number.POSITIVE_INFINITY, 0), null)
})

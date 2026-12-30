import test from 'node:test'
import assert from 'node:assert/strict'
import { optimizeParityStrategies } from './strategy-optimizer.ts'

test('optimizer keeps the newest chronological segment for validation', () => {
  const ticks = Array.from({ length: 500 }, (_, epoch) => ({
    epoch,
    quote: epoch % 2 === 0 ? 100.02 : 100.03,
    pip_size: 2,
  }))
  const report = optimizeParityStrategies(ticks)
  assert.equal(report.sampleTicks, 500)
  assert.equal(report.trainTicks, 350)
  assert.equal(report.validationTicks, 150)
  assert.ok(report.candidates.every(candidate => candidate.validation.cycles >= 10))
})

test('optimizer refuses to report a winner on a small sample', () => {
  const ticks = Array.from({ length: 100 }, (_, epoch) => ({
    epoch,
    quote: 100.02,
    pip_size: 2,
  }))
  const report = optimizeParityStrategies(ticks)
  assert.equal(report.status, 'insufficient-data')
  assert.equal(report.best, null)
})

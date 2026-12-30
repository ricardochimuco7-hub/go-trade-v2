import test from 'node:test'
import assert from 'node:assert/strict'
import { optimizeParityStrategies } from './strategy-optimizer.ts'

function makeTicks(count) {
  return Array.from({ length: count }, (_, epoch) => ({
    epoch, quote: epoch % 4 === 3 ? 100.03 : 100.02, pip_size: 2,
  }))
}

test('optimizer reserves newest 30% and evaluates both confluence filters', () => {
  const report = optimizeParityStrategies(makeTicks(800))
  assert.equal(report.sampleTicks, 800)
  assert.equal(report.trainTicks, 560)
  assert.equal(report.validationTicks, 240)
  assert.ok(report.candidates.length > 0)
  assert.ok(report.candidates.every(candidate => candidate.validation.cycles >= 10))
  assert.ok(['none', 'legacy', 'ticks', 'both'].every(filter =>
    report.candidates.some(candidate => candidate.filter === filter)))
  assert.ok(report.best)
})

test('optimizer refuses to report a winner on a small sample', () => {
  const report = optimizeParityStrategies(makeTicks(100))
  assert.equal(report.status, 'insufficient-data')
  assert.equal(report.best, null)
})

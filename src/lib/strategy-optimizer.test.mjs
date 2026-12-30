import test from 'node:test'
import assert from 'node:assert/strict'
import { optimizeParityStrategies } from './strategy-optimizer.ts'

function makeTicks(count) {
  // Three even ticks followed by eight odd ticks: both parities are present,
  // while the odd target remains the historical majority for filter tests.
  return Array.from({ length: count }, (_, epoch) => ({
    epoch, quote: epoch % 11 < 3 ? 100.02 : 100.03, pip_size: 2,
  }))
}

test('optimizer reserves newest 30% and reports only fully validated candidates', () => {
  const report = optimizeParityStrategies(makeTicks(2000))
  assert.equal(report.sampleTicks, 2000)
  assert.equal(report.trainTicks, 1400)
  assert.equal(report.validationTicks, 600)
  assert.ok(report.candidates.length > 0)
  assert.ok(report.candidates.every(candidate => candidate.validation.cycles >= 10))
  assert.ok(report.candidates.every(candidate =>
    ['none', 'legacy', 'ticks', 'both'].includes(candidate.filter)))
  assert.ok(report.candidates.every(candidate =>
    candidate.validation.accuracy !== null &&
    candidate.validation.wins + candidate.validation.losses === candidate.validation.cycles))
  assert.ok(report.best)
  assert.equal(report.best, report.candidates[0])
})

test('optimizer refuses to report a winner on a small sample', () => {
  const report = optimizeParityStrategies(makeTicks(100))
  assert.equal(report.status, 'insufficient-data')
  assert.equal(report.best, null)
})

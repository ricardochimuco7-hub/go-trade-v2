import test from 'node:test'
import assert from 'node:assert/strict'

import { analyzeConfluence, getConfluenceTradeSignal } from './confluence-strategy.ts'

const now = 1_800_000_000
const ticks = Array.from({ length: 40 }, (_, index) => ({
  epoch: now - 40 + index,
  quote: 100.07,
  pip_size: 2,
}))

test('same most-frequent digit across six windows creates a 6/6 confluence', () => {
  const result = analyzeConfluence(ticks, now)
  assert.equal(result.dominantDigit, 7)
  assert.equal(result.digitAgreement, 6)
  assert.equal(result.windows.length, 6)
  assert.equal(result.windows[0].ticks, 40)
  assert.equal(result.windows[0].digitPercentages[7], 100)
})

test('matches and differs signals use the confirmed dominant digit as barrier', () => {
  const result = analyzeConfluence(ticks, now)
  assert.deepEqual(getConfluenceTradeSignal(result, 'matches'), {
    type: 'DIGITMATCH', barrier: 7, epoch: now - 1,
  })
  assert.deepEqual(getConfluenceTradeSignal(result, 'differs'), {
    type: 'DIGITDIFF', barrier: 7, epoch: now - 1,
  })
})

test('parity mode only signals when one parity dominates in at least four windows', () => {
  const result = analyzeConfluence(ticks, now)
  assert.deepEqual(getConfluenceTradeSignal(result, 'parity'), {
    type: 'DIGITODD', epoch: now - 1,
  })
})

test('empty or tied data never creates a confluence signal', () => {
  const empty = analyzeConfluence([], now)
  assert.equal(empty.dominantDigit, null)
  assert.equal(getConfluenceTradeSignal(empty, 'matches'), null)
  const tied = analyzeConfluence([
    { epoch: now - 2, quote: 10.01, pip_size: 2 },
    { epoch: now - 1, quote: 10.02, pip_size: 2 },
  ], now)
  assert.equal(tied.dominantDigit, null)
  assert.equal(getConfluenceTradeSignal(tied, 'differs'), null)
})

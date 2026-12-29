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


test('minimum confluence strength is enforced at 4/6, 5/6 and 6/6', () => {
  const fourOfSix = { ...analyzeConfluence(ticks, now), digitAgreement: 4 }
  assert.ok(getConfluenceTradeSignal(fourOfSix, 'parity', 4))
  assert.equal(getConfluenceTradeSignal(fourOfSix, 'parity', 5), null)
  assert.equal(getConfluenceTradeSignal(fourOfSix, 'parity', 6), null)
  const sixOfSix = analyzeConfluence(ticks, now)
  assert.ok(getConfluenceTradeSignal(sixOfSix, 'parity', 6))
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

test('a digit repeated as the window leader in exactly four of six windows is a valid signal', () => {
  const sample = []
  const add = (count, digit, start) => {
    for (let index = 0; index < count; index += 1) {
      sample.push({ epoch: start - index, quote: 100 + digit / 100, pip_size: 2 })
    }
  }
  add(100, 7, now - 1000)
  sample.push({ epoch: now - 1, quote: 100.07, pip_size: 2 })
  add(200, 8, now - 2 * 3600 - 10)
  add(300, 7, now - 3 * 3600 - 10)
  add(400, 8, now - 4 * 3600 - 10)
  add(500, 7, now - 5 * 3600 - 10)
  add(600, 7, now - 6 * 3600 - 10)
  const result = analyzeConfluence(sample, now)
  assert.equal(result.dominantDigit, 7)
  assert.equal(result.digitAgreement, 4)
  assert.equal(getConfluenceTradeSignal(result, 'matches')?.barrier, 7)
})

test('fresh confluence confirmation does not lock the robot to one parity', async () => {
  const { hasFreshConfluenceConfirmation } = await import('./confluence-strategy.ts')
  const evenBias = { type: 'DIGITEVEN', epoch: 100 }
  assert.equal(hasFreshConfluenceConfirmation(evenBias, 99), true)
  assert.equal(hasFreshConfluenceConfirmation(evenBias, 100), false)
  const oddBias = { type: 'DIGITODD', epoch: 101 }
  assert.equal(hasFreshConfluenceConfirmation(oddBias, 100), true)
})

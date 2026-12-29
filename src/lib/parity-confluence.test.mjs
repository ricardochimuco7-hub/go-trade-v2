import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeParityConfluence, passesParityConfluence, requiredParityConfluence } from './parity-confluence.ts'

function quotesFromParities(parities) {
  return parities.map((parity, index) => 100 + ((parity === 'even' ? 2 : 1) / 100) + index / 1_000_000)
}

test('six criteria use 1000, 500, 100, 20 ticks, strict six-tick alternation and opposing run', () => {
  const parities = Array.from({ length: 1000 }, () => 'even')
  parities.splice(-6, 6, 'even', 'odd', 'even', 'odd', 'even', 'odd')
  const result = analyzeParityConfluence(quotesFromParities(parities), 2, 'DIGITEVEN')
  assert.equal(result.availableTicks, 1000)
  assert.equal(result.checks.last1000, true)
  assert.equal(result.checks.last500, true)
  assert.equal(result.checks.last100, true)
  assert.equal(result.checks.last20, true)
  assert.equal(result.checks.alternating6, true)
  assert.equal(result.checks.opposingRunUnder6, true)
  assert.equal(result.strength, 6)
})

test('three-tick trigger requires 4/6 and four-tick trigger requires 5/6', () => {
  assert.equal(requiredParityConfluence(3), 4)
  assert.equal(requiredParityConfluence(4), 5)
  const parities = Array.from({ length: 1000 }, () => 'even')
  parities.splice(-4, 4, 'odd', 'odd', 'odd', 'odd')
  const result = analyzeParityConfluence(quotesFromParities(parities), 2, 'DIGITEVEN')
  assert.equal(result.checks.opposingRunUnder6, true)
  assert.equal(result.checks.alternating6, false)
  assert.equal(result.strength, 5)
  assert.equal(passesParityConfluence(result, 3), true)
  assert.equal(passesParityConfluence(result, 4), true)
})

test('six opposing ticks fail the opposing-run criterion', () => {
  const parities = Array.from({ length: 1000 }, () => 'even')
  parities.splice(-6, 6, ...Array.from({ length: 6 }, () => 'odd'))
  const result = analyzeParityConfluence(quotesFromParities(parities), 2, 'DIGITEVEN')
  assert.equal(result.checks.opposingRunUnder6, false)
})

test('insufficient history does not fabricate long-window majorities', () => {
  const result = analyzeParityConfluence(quotesFromParities(['even', 'odd', 'even']), 2, 'DIGITEVEN')
  assert.equal(result.checks.last1000, false)
  assert.equal(result.checks.last500, false)
  assert.equal(result.checks.last100, false)
  assert.equal(result.checks.last20, false)
  assert.equal(result.strength, 0)
})

test('alternation is strict and supports only the parity opposite the last tick', () => {
  const sequence = Array.from({ length: 1000 }, () => 'even')
  sequence.splice(-6, 6, 'even', 'odd', 'even', 'odd', 'even', 'odd')
  const evenEntry = analyzeParityConfluence(quotesFromParities(sequence), 2, 'DIGITEVEN')
  const oddEntry = analyzeParityConfluence(quotesFromParities(sequence), 2, 'DIGITODD')
  assert.equal(evenEntry.checks.alternating6, true)
  assert.equal(oddEntry.checks.alternating6, false)
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { getLastDigit, getParityStreak, getSequenceSignal } from './parity-strategy.ts'

test('three consecutive even digits signal ODD', () => {
  assert.equal(getSequenceSignal([2, 4, 6]), 'DIGITODD')
})

test('three consecutive odd digits signal EVEN', () => {
  assert.equal(getSequenceSignal([1, 3, 9]), 'DIGITEVEN')
})

test('four consecutive even digits signal ODD', () => {
  assert.equal(getSequenceSignal([2, 4, 6, 8]), 'DIGITODD')
})

test('four consecutive odd digits signal EVEN', () => {
  assert.equal(getSequenceSignal([1, 3, 5, 7]), 'DIGITEVEN')
})

test('no signal is generated for shorter or longer streaks', () => {
  assert.equal(getSequenceSignal([2]), null)
  assert.equal(getSequenceSignal([2, 4]), null)
  assert.equal(getSequenceSignal([2, 4, 6, 8, 0]), null)
})

test('a change of parity resets the consecutive streak', () => {
  assert.equal(getParityStreak([2, 4, 6, 3, 5]), 2)
  assert.equal(getSequenceSignal([2, 4, 6, 3, 5]), null)
})

test('last digit respects the quote precision', () => {
  assert.equal(getLastDigit(123.46, 2), 6)
  assert.equal(getLastDigit(123.4, 1), 4)
  assert.equal(getLastDigit(123, 0), 3)
  assert.equal(getLastDigit(Number.NaN, 2), null)
})

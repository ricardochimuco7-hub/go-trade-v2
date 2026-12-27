import test from 'node:test'
import assert from 'node:assert/strict'

import { getEvenOddSignal, getSequenceSignal, isParityRunChange } from './parity-strategy.ts'

test('three consecutive even digits signal ODD', () => {
  assert.equal(getSequenceSignal('even', 3), 'DIGITODD')
})

test('three consecutive odd digits signal EVEN', () => {
  assert.equal(getSequenceSignal('odd', 3), 'DIGITEVEN')
})

test('four consecutive even digits signal ODD', () => {
  assert.equal(getSequenceSignal('even', 4), 'DIGITODD')
})

test('four consecutive odd digits signal EVEN', () => {
  assert.equal(getSequenceSignal('odd', 4), 'DIGITEVEN')
})

test('other streak lengths do not signal', () => {
  assert.equal(getSequenceSignal('even', 1), null)
  assert.equal(getSequenceSignal('odd', 2), null)
  assert.equal(getSequenceSignal('even', 5), null)
})

test('a parity change invalidates pending signals from the previous run', () => {
  assert.equal(isParityRunChange('even', 'odd'), true)
  assert.equal(isParityRunChange('odd', 'even'), true)
  assert.equal(isParityRunChange('even', 'even'), false)
  assert.equal(isParityRunChange('odd', 'odd'), false)
  assert.equal(isParityRunChange(null, 'even'), false)
})


test('six odd last digits signal DIGITEVEN', () => {
  assert.equal(getEvenOddSignal([1, 3, 5, 7, 9, 1]), 'DIGITEVEN')
})

test('six even last digits signal DIGITODD', () => {
  assert.equal(getEvenOddSignal([0, 2, 4, 6, 8, 0]), 'DIGITODD')
})

test('mixed or incomplete windows do not signal', () => {
  assert.equal(getEvenOddSignal([1, 3, 5, 7, 9]), null)
  assert.equal(getEvenOddSignal([1, 3, 5, 7, 8, 1]), null)
})

import test from 'node:test'
import assert from 'node:assert/strict'

import { nextMartingaleStep } from './trading-guards.ts'

test('IA Híbrida: ciclo de recuperação tem exatamente três operações', () => {
  const stakes = [0.35]
  let step = 1
  for (let operation = 1; operation <= 3; operation += 1) {
    step = nextMartingaleStep(step, 2, -1)
    if (operation < 3) stakes.push(Math.round(0.35 * 2.2 ** (step - 1) * 100) / 100)
  }

  assert.deepEqual(stakes, [0.35, 0.77, 1.69])
  assert.equal(step, 1, 'a terceira perda encerra o ciclo e reinicia o próximo na stake inicial')
})

test('IA Híbrida: qualquer vitória reinicia imediatamente na stake inicial', () => {
  assert.equal(nextMartingaleStep(1, 2, 0.5), 1)
  assert.equal(nextMartingaleStep(2, 2, 0.5), 1)
  assert.equal(nextMartingaleStep(3, 2, 0.5), 1)
})

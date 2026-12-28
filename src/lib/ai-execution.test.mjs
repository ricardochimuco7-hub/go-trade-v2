import test from 'node:test'
import assert from 'node:assert/strict'
import { selectFreshAiContract } from './ai-execution.ts'

test('IA seleciona DIGITMATCH para um sinal novo com barreira válida', () => {
  assert.deepEqual(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 7, epoch: 200 }, 199), {
    type: 'DIGITMATCH', barrier: 7, epoch: 200,
  })
})

test('IA não reutiliza uma projeção já consumida', () => {
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 7, epoch: 200 }, 200), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 7, epoch: 199 }, 200), null)
})

test('IA aguarda quando não existe sinal validado', () => {
  assert.equal(selectFreshAiContract(null, 0), null)
})

test('IA rejeita barreiras fora do intervalo de dígitos', () => {
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: -1, epoch: 201 }, 200), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 10, epoch: 201 }, 200), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 2.5, epoch: 201 }, 200), null)
})

test('IA rejeita épocas inválidas ou repetidas', () => {
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 2, epoch: 0 }, 0), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 2, epoch: Number.NaN }, 0), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 2, epoch: Number.POSITIVE_INFINITY }, 0), null)
})

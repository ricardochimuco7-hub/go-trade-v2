import test from 'node:test'
import assert from 'node:assert/strict'
import { selectFreshAiContract } from './ai-execution.ts'

test('IA seleciona PAR quando a projeção válida indica paridade par', () => {
  assert.deepEqual(selectFreshAiContract({ type: 'DIGITEVEN', symbol: 'R_100', epoch: 200 }, 199), {
    type: 'DIGITEVEN', epoch: 200,
  })
})

test('IA seleciona ÍMPAR quando a projeção válida indica paridade ímpar', () => {
  assert.deepEqual(selectFreshAiContract({ type: 'DIGITODD', symbol: 'R_100', epoch: 201 }, 200), {
    type: 'DIGITODD', epoch: 201,
  })
})

test('IA não reutiliza uma projeção já consumida', () => {
  assert.equal(selectFreshAiContract({ type: 'DIGITEVEN', symbol: 'R_100', epoch: 200 }, 200), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITODD', symbol: 'R_100', epoch: 199 }, 200), null)
})

test('IA aguarda quando não existe sinal validado ou a direção não é PAR/ÍMPAR', () => {
  assert.equal(selectFreshAiContract(null, 0), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITMATCH', symbol: 'R_100', barrier: 7, epoch: 201 }, 200), null)
})

test('IA não consome um sinal novo durante a recuperação', () => {
  const recoverySignal = { type: 'DIGITODD', symbol: 'R_100', epoch: 202 };
  assert.deepEqual(selectFreshAiContract(recoverySignal, 200), { type: 'DIGITODD', epoch: 202 });
  // The trading session must leave this epoch available until a fresh entry is actually bought.
  assert.equal(selectFreshAiContract(recoverySignal, 200)?.epoch, 202);
});

test('IA rejeita épocas inválidas ou repetidas', () => {
  assert.equal(selectFreshAiContract({ type: 'DIGITEVEN', symbol: 'R_100', epoch: 0 }, 0), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITODD', symbol: 'R_100', epoch: Number.NaN }, 0), null)
  assert.equal(selectFreshAiContract({ type: 'DIGITEVEN', symbol: 'R_100', epoch: Number.POSITIVE_INFINITY }, 0), null)
})

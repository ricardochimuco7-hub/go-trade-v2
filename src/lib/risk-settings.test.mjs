import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_RISK_SETTINGS, readRiskSettings } from './risk-settings.ts'

test('risk defaults match the agreed Go Trade session limits', () => {
  assert.deepEqual(DEFAULT_RISK_SETTINGS, {
    initial: '0,35',
    multiplier: '2,2',
    maxSteps: '7',
    maxStake: '5,00',
    maxLosses: '3',
    target: '2,00',
    limit: '4,00',
  })
})

test('risk settings fall back to defaults when browser storage is unavailable', () => {
  assert.deepEqual(readRiskSettings(), DEFAULT_RISK_SETTINGS)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
const { canPyramid } = await import('../../server/spec/exit-ladder.mjs')
const { computeTechnicalScore } = await import('../../server/spec/technical-score.mjs')
const { validateConfig, getValue } = await import('../../server/spec/config.mjs')
const { classifyBreakoutState } = await import('../../server/spec/breakout-lifecycle.mjs')

test('canPyramid rejects a negative or non-finite current risk (Codex 2026-12-19)', () => {
  assert.throws(() => canPyramid({ initialRiskUsd: 100, currentRiskUsd: -100, addRiskUsd: 50 }), /currentRiskUsd/)
  assert.throws(() => canPyramid({ initialRiskUsd: 100, currentRiskUsd: NaN, addRiskUsd: 10 }), /currentRiskUsd/)
  assert.equal(canPyramid({ initialRiskUsd: 100, currentRiskUsd: 40, addRiskUsd: 50 }).allowed, true)
})

test('negative RVOL is invalid input, never a known zero that keeps full coverage', () => {
  const input = { family: 'PRICE', lineQuality: 'CONFIRMED', structure: 'REVERSAL_CONFIRMED', breakState: 'CONFIRMED',
    rsi: { type: 'NONE', offsetBars: 0 }, rvol: -1.2, sweep: { kind: 'NONE', major: false, weakReaction: false } }
  assert.throws(() => computeTechnicalScore(input), /rvol/)
})

test('a config entry whose value is undefined is malformed: reported and never returned', () => {
  const cfg = { 'risk.base': { value: undefined, status: 'PROV', version: '1', approved_at: null, approved_by: null } }
  const errors = validateConfig(cfg)
  assert.ok(errors.some((e) => e.includes('risk.base')))
  assert.throws(() => getValue(cfg, 'risk.base', 'paper'), /risk\.base/)
})

test('closed-bar classification validates the timeframe like the open-bar path', () => {
  assert.throws(() => classifyBreakoutState({ tf: '2h', direction: 'UP', linePrice: 100, atr: 2, price: 103, tfBarClosed: true, tfClose: 103 }), /tf|timeframe/i)
  assert.equal(classifyBreakoutState({ tf: '4h', direction: 'UP', linePrice: 100, atr: 2, price: 103, tfBarClosed: true, tfClose: 103 }), 'CONFIRMED')
})

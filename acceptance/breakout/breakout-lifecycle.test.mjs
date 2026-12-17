import { test } from 'node:test'
import assert from 'node:assert/strict'
const { confirmTimeframeFor, classifyBreakoutState, breakStateMultiplier } = await import('../../server/spec/breakout-lifecycle.mjs')

test('confirmation timeframe: 1H and 4H -> 15m, 1D -> 1h, 1W -> 4h, 15m uses its own close', () => {
  assert.equal(confirmTimeframeFor('1h'), '15m')
  assert.equal(confirmTimeframeFor('4h'), '15m')
  assert.equal(confirmTimeframeFor('1d'), '1h')
  assert.equal(confirmTimeframeFor('1w'), '4h')
  assert.equal(confirmTimeframeFor('15m'), null)
})

const up = { tf: '4h', direction: 'UP', linePrice: 100, atr: 2 }

test('NEAR when price within 0.5 ATR of the line, NONE further away', () => {
  assert.equal(classifyBreakoutState({ ...up, price: 99.2, tfBarClosed: false, confirmTfClose: null }), 'NEAR')
  assert.equal(classifyBreakoutState({ ...up, price: 98.9, tfBarClosed: false, confirmTfClose: null }), 'NONE')
})

test('open bar beyond the line without a confirming close is INTRABAR (BRK-001)', () => {
  assert.equal(classifyBreakoutState({ ...up, price: 101, tfBarClosed: false, confirmTfClose: 99.8 }), 'INTRABAR')
  assert.equal(classifyBreakoutState({ ...up, price: 101, tfBarClosed: false, confirmTfClose: null }), 'INTRABAR')
})

test('open bar plus a confirm-TF close beyond the line is EARLY_CONFIRMED (BRK-002)', () => {
  assert.equal(classifyBreakoutState({ ...up, price: 101, tfBarClosed: false, confirmTfClose: 100.4 }), 'EARLY_CONFIRMED')
})

test('closed TF bar beyond the line is CONFIRMED; back inside after INTRABAR/EARLY is FAILED (BRK-003)', () => {
  assert.equal(classifyBreakoutState({ ...up, price: 101, tfBarClosed: true, tfClose: 100.6 }), 'CONFIRMED')
  assert.equal(classifyBreakoutState({ ...up, price: 99.5, tfBarClosed: true, tfClose: 99.5, previousState: 'EARLY_CONFIRMED' }), 'FAILED')
  assert.equal(classifyBreakoutState({ ...up, price: 99.5, tfBarClosed: true, tfClose: 99.5, previousState: 'INTRABAR' }), 'FAILED')
})

test('DOWN direction mirrors UP', () => {
  const dn = { tf: '1h', direction: 'DOWN', linePrice: 100, atr: 2 }
  assert.equal(classifyBreakoutState({ ...dn, price: 99, tfBarClosed: false, confirmTfClose: 99.6 }), 'EARLY_CONFIRMED')
  assert.equal(classifyBreakoutState({ ...dn, price: 99, tfBarClosed: true, tfClose: 99.2 }), 'CONFIRMED')
})

test('15m breakouts have no EARLY state: only their own close confirms', () => {
  const m = { tf: '15m', direction: 'UP', linePrice: 100, atr: 1 }
  assert.equal(classifyBreakoutState({ ...m, price: 100.5, tfBarClosed: false, confirmTfClose: 100.5 }), 'INTRABAR')
  assert.equal(classifyBreakoutState({ ...m, price: 100.5, tfBarClosed: true, tfClose: 100.5 }), 'CONFIRMED')
})

test('multipliers: CONFIRMED 1.0, EARLY_CONFIRMED 0.85, others not tradable (0)', () => {
  assert.equal(breakStateMultiplier('CONFIRMED'), 1)
  assert.equal(breakStateMultiplier('EARLY_CONFIRMED'), 0.85)
  for (const s of ['NONE', 'NEAR', 'INTRABAR', 'FAILED']) assert.equal(breakStateMultiplier(s), 0)
})

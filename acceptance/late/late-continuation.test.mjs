import { test } from 'node:test'
import assert from 'node:assert/strict'
const { evaluateLateContinuation } = await import('../../server/spec/late-continuation.mjs')

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
const base = { tf: '1d', side: 'LONG', breakBarIndex: 100, currentBarIndex: 107, breakPrice: 10, currentPrice: 12, stop: 11, t2: 14 }

test('remaining return and R/R are measured from the current price to T2 (LATE-001)', () => {
  const r = evaluateLateContinuation(base)
  near(r.remainingReturnPct, (14 - 12) / 12 * 100)
  near(r.rr, 2)
  assert.equal(r.eligible, true)
  assert.equal(r.label, 'LATE_CONTINUATION')
})

test('freshness = max(0.5, 1 - barsSinceBreak/35), counted from the first CONFIRMED break bar', () => {
  near(evaluateLateContinuation(base).freshness, 1 - 7 / 35)
  near(evaluateLateContinuation({ ...base, currentBarIndex: 200 }).freshness, 0.5)
})

test('LATE thresholds: 4h/1d/1w >= 10%, 1h >= 6%, 15m >= 3%; R/R >= 1.5', () => {
  assert.equal(evaluateLateContinuation({ ...base, t2: 13.1 }).eligible, false) // 9.17%
  assert.equal(evaluateLateContinuation({ ...base, tf: '1h', stop: 11.6, t2: 12.8 }).eligible, true) // 6.67%, rr 2
  assert.equal(evaluateLateContinuation({ ...base, tf: '1h', stop: 11.6, t2: 12.6 }).eligible, false) // 5%
})

test('R/R below 1.5 is extended, not an entry', () => {
  const r = evaluateLateContinuation({ ...base, stop: 10.5, t2: 13.5 })
  // remaining 12.5%, rr = 1.5/1.5 = 1.0
  assert.equal(r.eligible, false)
  assert.equal(r.label, 'EXTENDED_NOT_ENTRY')
})

test('SHORT mirrors LONG', () => {
  const r = evaluateLateContinuation({ ...base, side: 'SHORT', breakPrice: 14, currentPrice: 12, stop: 13, t2: 10 })
  near(r.remainingReturnPct, (12 - 10) / 12 * 100)
  near(r.rr, 2)
  assert.equal(r.eligible, true)
})

test('reports original break and detection context', () => {
  const r = evaluateLateContinuation(base)
  assert.equal(r.barsSinceBreak, 7)
  assert.equal(r.breakPrice, 10)
  assert.equal(r.currentPrice, 12)
})

test('validation: unknown tf, bar order and stop side throw; T2 on the wrong side is ineligible', () => {
  assert.throws(() => evaluateLateContinuation({ ...base, tf: '2h' }), /tf/)
  assert.throws(() => evaluateLateContinuation({ ...base, currentBarIndex: base.breakBarIndex - 1 }), /BarIndex/)
  assert.throws(() => evaluateLateContinuation({ ...base, stop: base.currentPrice + 1 }), /stop/)
  const r = evaluateLateContinuation({ ...base, t2: base.currentPrice - 1 })
  assert.equal(r.eligible, false)
  assert.equal(r.label, 'EXTENDED_NOT_ENTRY')
})

test('freshness does not gate eligibility; thresholds are exported once', async () => {
  const old = evaluateLateContinuation({ ...base, currentBarIndex: base.breakBarIndex + 500 })
  assert.equal(old.freshness, 0.5)
  assert.equal(old.eligible, evaluateLateContinuation(base).eligible)
  const m = await import('../../server/spec/late-continuation.mjs')
  assert.deepEqual({ ...m.LATE_REMAINING_MIN }, { '15m': 3, '1h': 6, '4h': 10, '1d': 10, '1w': 10 })
  assert.equal(m.LATE_MIN_RR, 1.5)
})

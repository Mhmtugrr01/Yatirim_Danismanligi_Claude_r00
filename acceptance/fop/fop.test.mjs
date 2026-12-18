import { test } from 'node:test'
import assert from 'node:assert/strict'
const { computeFop, strategicBonus, isEligible, TF_WEIGHT } = await import('../../server/spec/fop.mjs')

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
const base = { tp: 80, tf: '1d', strategic: { onList: false, skp: null }, nestedTfCount: 1, macroScore: 0, rr: 2, akd: 0,
  penalties: { counterTrend: false, late: 0, lowCoverage: false } }

test('TF weights', () => {
  assert.deepEqual(TF_WEIGHT, { '1w': 1, '1d': 0.92, '4h': 0.82, '1h': 0.7, '15m': 0.55 })
})

test('strategic bonus: 0 off-list or SKP<60; 5 at 60; 15 at 100; clamped', () => {
  assert.equal(strategicBonus({ onList: false, skp: 95 }), 0)
  assert.equal(strategicBonus({ onList: true, skp: 59 }), 0)
  near(strategicBonus({ onList: true, skp: 60 }), 5)
  near(strategicBonus({ onList: true, skp: 80 }), 10)
  near(strategicBonus({ onList: true, skp: 100 }), 15)
})

test('FÖP = TP*W + SB + NB + 0.8*MP + RRB + AKD - penalties', () => {
  const r = computeFop({ ...base, tp: 92, tf: '4h', strategic: { onList: true, skp: 100 }, nestedTfCount: 2, macroScore: 5, rr: 4, akd: 3 })
  // 92*0.82=75.44 + 15 + 5 + 4 + min(7, 2*(4-2)=4) + 3 = 106.44 raw
  near(r.raw, 106.44)
  near(r.value, 100)
})

test('same TP: strategic candidate ranks higher by exactly SB (FOP-002)', () => {
  const a = computeFop(base)
  const b = computeFop({ ...base, strategic: { onList: true, skp: 80 } })
  near(b.raw - a.raw, 10)
})

test('nested bonus 2 TF -> 5, 3+ TF -> 10; macro clamped to +-10 before x0.8; AKD clamped to +-5; RRB capped at 7', () => {
  near(computeFop({ ...base, nestedTfCount: 3 }).raw - computeFop(base).raw, 10)
  near(computeFop({ ...base, macroScore: 25 }).raw - computeFop(base).raw, 8)
  near(computeFop({ ...base, akd: -9 }).raw - computeFop(base).raw, -5)
  near(computeFop({ ...base, rr: 10 }).raw - computeFop(base).raw, 7)
})

test('penalties: counter-trend 10, late 0..10, low coverage 5; value clamped at 0', () => {
  near(computeFop({ ...base, penalties: { counterTrend: true, late: 4, lowCoverage: true } }).raw, 80 * 0.92 - 19)
  near(computeFop({ ...base, tp: 0, penalties: { counterTrend: true, late: 10, lowCoverage: true } }).value, 0)
})

const ok = { tp: 70, breakState: 'CONFIRMED', riskPerUnit: 2, remainingReturnPct: 20, tf: '1d', rr: 2.5, isLate: false, dataQuality: 'LIVE_VALIDATED', riskVeto: false }

test('eligibility gates: TP>=50, EARLY or CONFIRMED, risk>0, TF remaining-return, R/R, data quality, veto', () => {
  assert.equal(isEligible(ok).eligible, true)
  assert.equal(isEligible({ ...ok, tp: 49.9 }).eligible, false)
  assert.equal(isEligible({ ...ok, breakState: 'INTRABAR' }).eligible, false)
  assert.equal(isEligible({ ...ok, breakState: 'EARLY_CONFIRMED' }).eligible, true)
  assert.equal(isEligible({ ...ok, riskPerUnit: 0 }).eligible, false)
  assert.equal(isEligible({ ...ok, remainingReturnPct: 14 }).eligible, false) // 1d needs 15
  assert.equal(isEligible({ ...ok, tf: '15m', remainingReturnPct: 3 }).eligible, true)
  assert.equal(isEligible({ ...ok, rr: 1.9 }).eligible, false)
  assert.equal(isEligible({ ...ok, dataQuality: 'ANOMALY' }).eligible, false)
  assert.equal(isEligible({ ...ok, dataQuality: 'HALT' }).eligible, false)
  assert.equal(isEligible({ ...ok, riskVeto: true }).eligible, false)
})

test('late continuation uses LATE thresholds (>=10% on 4h/1d/1w) and R/R>=1.5', () => {
  assert.equal(isEligible({ ...ok, isLate: true, remainingReturnPct: 11, rr: 1.6 }).eligible, true)
  assert.equal(isEligible({ ...ok, isLate: true, remainingReturnPct: 9, rr: 1.6 }).eligible, false)
  assert.equal(isEligible({ ...ok, isLate: true, remainingReturnPct: 11, rr: 1.4 }).eligible, false)
})

test('a strategic SKP of 100 cannot make TP 48 eligible (FOP-001)', () => {
  assert.equal(isEligible({ ...ok, tp: 48 }).eligible, false)
  assert.ok(isEligible({ ...ok, tp: 48 }).reasons.length > 0)
})

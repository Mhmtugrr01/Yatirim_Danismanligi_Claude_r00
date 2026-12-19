import { test } from 'node:test'
import assert from 'node:assert/strict'
const { evaluateLateContinuation } = await import('../../server/spec/late-continuation.mjs')

const base = { tf: '1d', side: 'LONG', breakBarIndex: 100, currentBarIndex: 107, breakPrice: 10, currentPrice: 12, stop: 11, t2: 14 }

test('a continuation needs price beyond the broken level: LONG back below the break is not LATE (Codex 2026-12-18)', () => {
  const r = evaluateLateContinuation({ ...base, breakPrice: 100, currentPrice: 80, stop: 79, t2: 100 })
  assert.equal(r.eligible, false)
  assert.equal(r.label, 'EXTENDED_NOT_ENTRY')
  assert.ok(r.reasons.includes('PRICE_NOT_BEYOND_BREAK'))
})

test('SHORT mirror: price back above the broken level is not LATE', () => {
  const r = evaluateLateContinuation({ ...base, side: 'SHORT', breakPrice: 80, currentPrice: 100, stop: 101, t2: 80 })
  assert.equal(r.eligible, false)
  assert.ok(r.reasons.includes('PRICE_NOT_BEYOND_BREAK'))
})

test('a valid continuation still qualifies and reports no reasons', () => {
  const r = evaluateLateContinuation(base)
  assert.equal(r.eligible, true)
  assert.deepEqual(r.reasons, [])
})

test('every ineligible result names why', () => {
  const r = evaluateLateContinuation({ ...base, t2: 13.1 })
  assert.equal(r.eligible, false)
  assert.ok(r.reasons.includes('REMAINING_RETURN_BELOW_LATE_MIN'))
  const q = evaluateLateContinuation({ ...base, stop: 11.5, t2: 12.6 })
  assert.ok(q.reasons.includes('RR_BELOW_LATE_MIN'))
})

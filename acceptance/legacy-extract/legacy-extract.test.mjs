import { test } from 'node:test'
import assert from 'node:assert/strict'
const { bridgeEvidenceFromLegacy } = await import('../../server/spec/legacy-extract.mjs')

const V = (value) => ({ status: 'VALID', value })
const U = (value) => ({ status: 'UNAVAILABLE', value })
const evidences = {
  rsiBreakout: V({ trendlineBreakDetected: true }),
  rsiDivergence: V({ divergenceDetected: true, divergenceType: 'BULLISH' }),
  liquiditySweep: V({ sweepDetected: true, quality: 'TRUE_WICK_SWEEP', reactionConfirmed: true, isMajorEqualSweep: false }),
  volumeChange: V({ volumeRatio: 2.3, passed: true }),
}
const base = { evidences, lineConfirmed: true, breakState: 'CONFIRMED', structure: 'BOS_ONLY', rsiOffsetBars: 0 }

test('valid legacy evidence becomes bridge evidence field by field', () => {
  const e = bridgeEvidenceFromLegacy(base)
  assert.deepEqual(e, {
    lineConfirmed: true, structure: 'BOS_ONLY', breakState: 'CONFIRMED',
    rsi: { trendlineBreakDetected: true, divergenceDetected: true, divergenceType: 'BULLISH', offsetBars: 0 },
    rvol: 2.3,
    sweep: { sweepDetected: true, quality: 'TRUE_WICK_SWEEP', isMajorEqualSweep: false, reactionConfirmed: true },
  })
})

test('UNAVAILABLE evidence becomes null (unavailable), never a zero score', () => {
  const e = bridgeEvidenceFromLegacy({ ...base, evidences: {
    rsiBreakout: U({ trendlineBreakDetected: false }), rsiDivergence: U({ divergenceDetected: false, divergenceType: 'NONE' }),
    liquiditySweep: U({ sweepDetected: false, quality: 'NONE' }), volumeChange: U({ volumeRatio: 0, passed: false }) } })
  assert.equal(e.rsi, null)
  assert.equal(e.sweep, null)
  assert.equal(e.rvol, null)
})

test('one RSI engine valid is enough; the other side counts as not detected', () => {
  const e = bridgeEvidenceFromLegacy({ ...base, evidences: { ...evidences, rsiDivergence: U({ divergenceDetected: false, divergenceType: 'NONE' }) } })
  assert.deepEqual(e.rsi, { trendlineBreakDetected: true, divergenceDetected: false, divergenceType: 'NONE', offsetBars: 0 })
})

test('missing reaction flag is conservative (weak reaction); missing major flag is false', () => {
  const e = bridgeEvidenceFromLegacy({ ...base, evidences: { ...evidences, liquiditySweep: V({ sweepDetected: true, quality: 'REAL_WICK' }) } })
  assert.equal(e.sweep.reactionConfirmed, false)
  assert.equal(e.sweep.isMajorEqualSweep, false)
})

test('an unknown sweep quality is unavailable, not a crash of the scan', () => {
  const e = bridgeEvidenceFromLegacy({ ...base, evidences: { ...evidences, liquiditySweep: V({ sweepDetected: true, quality: 'WEAK' }) } })
  assert.equal(e.sweep, null)
})

test('validation names the field', () => {
  assert.throws(() => bridgeEvidenceFromLegacy({ ...base, structure: undefined }), /structure/)
  assert.throws(() => bridgeEvidenceFromLegacy({ ...base, breakState: 'INTRABAR' }), /breakState/)
  assert.throws(() => bridgeEvidenceFromLegacy({ ...base, rsiOffsetBars: 0.5 }), /rsiOffsetBars/)
  assert.throws(() => bridgeEvidenceFromLegacy({ ...base, evidences: null }), /evidences/)
})

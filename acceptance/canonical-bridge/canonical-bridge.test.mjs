import { test } from 'node:test'
import assert from 'node:assert/strict'
const { techInputFromEvidence, specTechScore, specRankItem } = await import('../../server/spec/canonical-bridge.mjs')

const full = {
  lineConfirmed: true, structure: 'REVERSAL_CONFIRMED', breakState: 'CONFIRMED',
  rsi: { trendlineBreakDetected: true, divergenceDetected: true, divergenceType: 'REGULAR_BULLISH', offsetBars: 0 },
  rvol: 2.1,
  sweep: { sweepDetected: true, quality: 'REAL_WICK', isMajorEqualSweep: false, reactionConfirmed: true },
}

test('full evidence maps to the PRICE family and scores 100 (confluence x1.10, capped)', () => {
  const t = specTechScore(full)
  assert.equal(t.score, 100)
  assert.equal(t.components.rsi, 20)
  assert.equal(t.lowCoverage, false)
})

test('missing RSI, volume and sweep evidence are unavailable, never zero-filled or rescaled', () => {
  const t = specTechScore({ ...full, rsi: null, rvol: null, sweep: null })
  assert.equal(t.score, 50)
  assert.equal(t.components.rsi, null)
  assert.equal(t.components.volume, null)
  assert.equal(t.components.sweep, null)
  assert.equal(t.lowCoverage, true)
})

test('RSI mapping: line+regular -> BOTH, line -> LINE_BREAK, regular -> REGULAR_DIV, hidden -> HIDDEN_DIV, nothing -> NONE', () => {
  const m = (rsi) => techInputFromEvidence({ ...full, rsi: { offsetBars: 0, ...rsi } }).rsi.type
  assert.equal(m({ trendlineBreakDetected: true, divergenceDetected: true, divergenceType: 'REGULAR_BEARISH' }), 'BOTH')
  assert.equal(m({ trendlineBreakDetected: true, divergenceDetected: false, divergenceType: 'NONE' }), 'LINE_BREAK')
  assert.equal(m({ trendlineBreakDetected: false, divergenceDetected: true, divergenceType: 'REGULAR_BULLISH' }), 'REGULAR_DIV')
  assert.equal(m({ trendlineBreakDetected: false, divergenceDetected: true, divergenceType: 'HIDDEN_BULLISH' }), 'HIDDEN_DIV')
  assert.equal(m({ trendlineBreakDetected: false, divergenceDetected: false, divergenceType: 'NONE' }), 'NONE')
})

test('sweep mapping: not detected -> NONE; REAL_WICK/STRUCTURAL kept; no confirmed reaction -> weakReaction', () => {
  const s = (sw) => techInputFromEvidence({ ...full, sweep: sw }).sweep
  assert.equal(s({ sweepDetected: false, quality: 'NONE', isMajorEqualSweep: false, reactionConfirmed: false }).kind, 'NONE')
  const w = s({ sweepDetected: true, quality: 'REAL_WICK', isMajorEqualSweep: true, reactionConfirmed: false })
  assert.deepEqual(w, { kind: 'REAL_WICK', major: true, weakReaction: true })
  assert.equal(s({ sweepDetected: true, quality: 'STRUCTURAL', isMajorEqualSweep: false, reactionConfirmed: true }).kind, 'STRUCTURAL')
  assert.throws(() => s({ sweepDetected: true, quality: 'MAYBE', isMajorEqualSweep: false, reactionConfirmed: true }), /quality/)
})

test('provisional line and an unknown divergence type are handled explicitly', () => {
  assert.equal(techInputFromEvidence({ ...full, lineConfirmed: false }).lineQuality, 'PROVISIONAL')
  assert.throws(() => techInputFromEvidence({ ...full, rsi: { ...full.rsi, trendlineBreakDetected: false, divergenceType: 'WEIRD' } }), /divergenceType/)
  assert.throws(() => techInputFromEvidence({ ...full, structure: undefined }), /structure/)
})

const ctx = { candidateId: 'c1', symbol: 'NVDA', tf: '4h', breakState: 'CONFIRMED', rr: 3, remainingReturnPct: 12, riskPerUnit: 2, macroScore: null, akd: null,
  nestedTfCount: 1, strategic: { onList: false, skp: null }, isLate: false, latePenalty: 0, counterTrend: false, dataQuality: 'OK', riskVeto: false }

test('rank item: FOP from the spec score; missing macro = low-coverage penalty, not an invented value', () => {
  const r = specRankItem({ ...ctx, tech: specTechScore(full) })
  assert.equal(r.fopValue, 79) // 100*0.82 + rr bonus 2 - low coverage 5
  assert.equal(r.eligible, true)
  assert.equal(r.tp, 100)
  const m = specRankItem({ ...ctx, macroScore: 5, tech: specTechScore(full) })
  assert.equal(m.fopValue, 88) // 82 + 2 + 0.8*5
})

test('rank item eligibility uses the spec gates (TP >= 50, R/R >= 2, remaining >= TF minimum)', () => {
  const low = specRankItem({ ...ctx, tech: specTechScore({ ...full, lineConfirmed: false, structure: 'LINE_BREAK_ONLY', breakState: 'EARLY_CONFIRMED', rsi: null, rvol: null, sweep: null }) })
  assert.equal(low.eligible, false)
  assert.ok(low.reasons.includes('TP_BELOW_50'))
  const rr = specRankItem({ ...ctx, rr: 1.9, tech: specTechScore(full) })
  assert.ok(rr.reasons.includes('RR_BELOW_MIN'))
  assert.equal(rr.candidateId, 'c1')
  assert.equal(rr.symbol, 'NVDA')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
const { computeTechnicalScore } = await import('../../server/spec/technical-score.mjs')

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
const strong = {
  family: 'PRICE', lineQuality: 'CONFIRMED', structure: 'REVERSAL_CONFIRMED', breakState: 'CONFIRMED',
  rsi: { type: 'BOTH', offsetBars: 0 }, rvol: 2.5, sweep: { kind: 'REAL_WICK', major: false, weakReaction: false },
}

test('A+ price-led setup: 50+20+15+15 with confluence capped at 100', () => {
  const r = computeTechnicalScore(strong)
  near(r.score, 100)
  assert.equal(r.confluence, true)
  assert.equal(r.band, 'A_PLUS')
  assert.equal(r.eligible, true)
  near(r.coverage, 1)
})

test('weak structure needs confirmation: 50*0.7*0.75*0.85 + 12 + 9 = 43.31, not eligible', () => {
  const r = computeTechnicalScore({
    family: 'PRICE', lineQuality: 'PROVISIONAL', structure: 'LINE_BREAK_ONLY', breakState: 'EARLY_CONFIRMED',
    rsi: { type: 'REGULAR_DIV', offsetBars: -3 }, rvol: 1.6, sweep: { kind: 'NONE', major: false, weakReaction: false },
  })
  near(r.components.price, 22.3125)
  near(r.components.rsi, 12)
  near(r.components.volume, 9)
  near(r.components.sweep, 0)
  near(r.score, 43.31)
  assert.equal(r.confluence, false)
  assert.equal(r.eligible, false)
  assert.equal(r.band, 'NONE')
})

test('missing volume is UNKNOWN: no rescaling, coverage drops (A2)', () => {
  const r = computeTechnicalScore({ ...strong, rsi: { type: 'NONE', offsetBars: 0 }, rvol: null, sweep: { kind: 'NONE', major: false, weakReaction: false } })
  near(r.score, 50)
  near(r.availableWeight, 85)
  near(r.coverage, 0.85)
  assert.equal(r.components.volume, null)
  assert.equal(r.eligible, true)
  assert.equal(r.band, 'WATCH')
})

test('coverage below 70% is flagged LOW_COVERAGE', () => {
  const r = computeTechnicalScore({ ...strong, rsi: { type: 'UNKNOWN', offsetBars: 0 }, rvol: null, sweep: { kind: 'UNKNOWN', major: false, weakReaction: false } })
  near(r.availableWeight, 50)
  assert.equal(r.lowCoverage, true)
})

test('RSI offset multipliers: 0..-2 full, <=-3 x0.6, +1 x0.7, +2 or beyond window zero', () => {
  const rsiAt = (offsetBars) => computeTechnicalScore({ ...strong, rsi: { type: 'LINE_BREAK', offsetBars } }).components.rsi
  near(rsiAt(-2), 20)
  near(rsiAt(-4), 12)
  near(rsiAt(1), 14)
  near(rsiAt(2), 0)
})

test('hidden divergence 12, RSI reclaim 8, both RSI events count once (20)', () => {
  const rsi = (type) => computeTechnicalScore({ ...strong, rsi: { type, offsetBars: 0 } }).components.rsi
  near(rsi('HIDDEN_DIV'), 12)
  near(rsi('RECLAIM'), 8)
  near(rsi('BOTH'), 20)
})

test('sweep: weak reaction halves, structural low gives 5, major cannot exceed 15', () => {
  const sw = (sweep) => computeTechnicalScore({ ...strong, sweep }).components.sweep
  near(sw({ kind: 'REAL_WICK', major: false, weakReaction: true }), 7.5)
  near(sw({ kind: 'STRUCTURAL', major: false, weakReaction: false }), 5)
  near(sw({ kind: 'REAL_WICK', major: true, weakReaction: false }), 15)
})

test('volume bands: rvol>=2 -> 15, >=1.5 -> 9, below -> 0', () => {
  const v = (rvol) => computeTechnicalScore({ ...strong, rvol }).components.volume
  near(v(2), 15); near(v(1.5), 9); near(v(1.49), 0)
})

test('RSI-led family 40/40/10/10', () => {
  const r = computeTechnicalScore({
    family: 'RSI', breakState: 'CONFIRMED', rsiLineConfirmed: true, priceConfirmation: 'BOS',
    rvol: 2.0, sweep: { kind: 'REAL_WICK', major: false, weakReaction: true },
  })
  near(r.components.rsi, 40)
  near(r.components.price, 40)
  near(r.components.volume, 10)
  near(r.components.sweep, 5)
  near(r.score, 95)
  assert.equal(r.band, 'A_PLUS')
})

test('missing or invalid required inputs throw; nothing is silently defaulted', () => {
  const { rvol, ...noRvol } = strong
  assert.throws(() => computeTechnicalScore(noRvol), /rvol/)            // undefined is not null
  assert.throws(() => computeTechnicalScore({ ...strong, sweep: undefined }), /sweep/)
  assert.throws(() => computeTechnicalScore({ ...strong, lineQuality: 'toString' }), /lineQuality/)
  assert.throws(() => computeTechnicalScore({ ...strong, sweep: { ...strong.sweep, kind: 'constructor' } }), /sweep/)
  assert.throws(() => computeTechnicalScore({ ...strong, rsi: { type: 'LINE_BREAK', offsetBars: 0.5 } }), /offsetBars/)
  assert.throws(() => computeTechnicalScore({ ...strong, rsi: { type: 'LINE_BREAK', offsetBars: Infinity } }), /offsetBars/)
  assert.throws(() => computeTechnicalScore({ family: 'RSI', rsiLineConfirmed: false, priceConfirmation: 'BOS', rvol: 2, sweep: strong.sweep }), /breakState/)
  assert.throws(() => computeTechnicalScore({ ...strong, family: 'X' }), /family/)
})

test('earned is the exact unrounded sum; only score is rounded half-up to 2 decimals', () => {
  const r = computeTechnicalScore({
    family: 'PRICE', lineQuality: 'PROVISIONAL', structure: 'LINE_BREAK_ONLY', breakState: 'EARLY_CONFIRMED',
    rsi: { type: 'REGULAR_DIV', offsetBars: -3 }, rvol: 1.6, sweep: { kind: 'NONE', major: false, weakReaction: false },
  })
  near(r.earned, 43.3125)
  near(r.score, 43.31)
  // 50*1*0.75*0.85 = 31.875 ; +0 +9 = 40.875 -> 40.88 (half-up, not banker's or float-down)
  const h = computeTechnicalScore({ ...strong, structure: 'LINE_BREAK_ONLY', breakState: 'EARLY_CONFIRMED', rsi: { type: 'NONE', offsetBars: 0 }, rvol: 1.5, sweep: { kind: 'NONE', major: false, weakReaction: false } })
  assert.equal(h.score, 40.88)
})

test('weakReaction halves only REAL_WICK; STRUCTURAL stays 5 (PRICE) / 3 (RSI)', () => {
  near(computeTechnicalScore({ ...strong, sweep: { kind: 'STRUCTURAL', major: false, weakReaction: true } }).components.sweep, 5)
  const rsiFam = { family: 'RSI', breakState: 'CONFIRMED', rsiLineConfirmed: true, priceConfirmation: 'BOS', rvol: 2.0 }
  near(computeTechnicalScore({ ...rsiFam, sweep: { kind: 'STRUCTURAL', major: false, weakReaction: true } }).components.sweep, 3)
})

test('bands: 50-64 WATCH, 65-79 OPPORTUNITY, 80-89 STRONG, 90+ A_PLUS', () => {
  const base = { ...strong, rsi: { type: 'NONE', offsetBars: 0 }, sweep: { kind: 'NONE', major: false, weakReaction: false } }
  assert.equal(computeTechnicalScore({ ...base, rvol: 2 }).band, 'OPPORTUNITY') // 65
  assert.equal(computeTechnicalScore({ ...base, rvol: 2, rsi: { type: 'RECLAIM', offsetBars: 0 } }).band, 'OPPORTUNITY') // 73
  assert.equal(computeTechnicalScore({ ...base, rvol: 2, rsi: { type: 'LINE_BREAK', offsetBars: 0 } }).band, 'STRONG') // 85
})

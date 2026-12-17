import assert from 'node:assert';
import {
  calculateCanonicalOpportunityScore,
  CANONICAL_ELIGIBILITY_THRESHOLD
} from '../server/geometry/canonical-score';
import type { CanonicalCandle, ForensicNumericEvidence } from '../server/geometry/types';

const T = 1700000000000;
const HOUR = 3600000;

const ledgerEntry: any = {
  eventId: 'evt-score-b',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  lineId: 'line-b',
  direction: 'UP',
  state: 'CONFIRMED',
  firstTouchTime: T,
  lastUpdateTime: T + 4 * HOUR,
  piercePrice: 62500,
  pierceTime: T + 4 * HOUR,
  confirmedPrice: 62300,
  confirmedTime: T + 4 * HOUR,
  retestPrice: null,
  retestTime: null,
  invalidationPrice: 61000,
  failureReason: null,
  h1ConfirmationState: 'CONFIRMED',
  m15ConfirmationState: 'CONFIRMED',
  m15VolumeRatio: 1.6,
  m15PenetrationAtr: 1.2,
  retestCount: 1,
  maxFavorableExcursion: 62500,
  maxAdverseExcursion: 61700,
  eventPayload: {}
};

const envelopeLine: any = {
  id: 'line-b',
  lineId: 'line-b',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  direction: 'RESISTANCE'
};

const anchorCandle: CanonicalCandle = {
  time: T + 4 * HOUR,
  open: 61800,
  high: 62500,
  low: 61700,
  close: 62300,
  volume: 1500
};

const candidate: any = { ledgerEntry, envelopeLine, anchorCandle };

const rsiEvidence: ForensicNumericEvidence<any> = {
  value: {
    rsiValue: 60,
    divergenceDetected: true,
    divergenceType: 'BULLISH',
    trendlineBreakDetected: true,
    trendlineBreakType: 'BULLISH'
  },
  source: 'TEST_RSI',
  sourceTime: T + 4 * HOUR,
  timeframe: '4h',
  sourceType: 'RSI_ENGINE',
  snapshotId: 'rsi-b',
  calculationVersion: 'test',
  status: 'VALID'
};

const sweepEvidence: ForensicNumericEvidence<any> = {
  value: {
    sweepDetected: true,
    sweptLevel: 61000,
    wickPrice: 60900,
    quality: 'REAL_WICK',
    reactionConfirmed: true
  },
  source: 'TEST_SWEEP',
  sourceTime: T + 4 * HOUR,
  timeframe: '4h',
  sourceType: 'SWEEP_ENGINE',
  snapshotId: 'sweep-b',
  calculationVersion: 'test',
  status: 'VALID'
};

const macroEvidence: ForensicNumericEvidence<any> = {
  value: { alignedMacroIndices: ['DXY'], totalChecked: 1, passed: true },
  source: 'TEST_MACRO',
  sourceTime: T + 4 * HOUR,
  timeframe: '1d',
  sourceType: 'MACRO_FEED',
  snapshotId: 'macro-b',
  calculationVersion: 'test',
  status: 'VALID'
};

const h1Candles: CanonicalCandle[] = Array.from({ length: 21 }, (_, i) => ({
  time: T + i * HOUR,
  open: 60000 + i,
  high: 60100 + i,
  low: 59900 + i,
  close: 60050 + i,
  volume: i === 20 ? 3000 : 1000
}));

const score = calculateCanonicalOpportunityScore(candidate, {
  customRsiEvidence: rsiEvidence,
  sweepEvidence,
  macroEvidence,
  h1Candles,
  mtfApproved: true
});

assert.equal(CANONICAL_ELIGIBILITY_THRESHOLD, 68, 'D-02 eligibility threshold must be 68');
assert.deepEqual((score as any).componentWeights, [45, 30, 10, 15, 15, 10, 5, 5], 'C-13=B weights');
assert.equal((score as any).naNormalized, true, 'N/A normalization must be enabled');
assert.equal(score.components.priceBreakout, 45, 'price breakout = 45');
assert.equal((score.components as any).rsi, 30, 'combined RSI = 30 (not 40+25)');
assert.equal(score.components.liquiditySweep, 10, 'sweep = 10');
assert.equal(score.components.volumeChange, 15, 'volume = 15');
assert.equal((score.components as any).macro, 15, 'macro = 15 when evidence VALID and passed');
assert.equal((score.components as any).mtf, 5, 'MTF = 5 when approved');
assert.equal((score as any).availableWeight, 120, 'available weight = 45+30+10+15+15+5');
assert.equal((score as any).earnedPoints, 120, 'earned points = 120');
assert.equal(score.overallScore, 135, 'N/A normalized score = 135');
assert.equal(score.isEligible, true, 'hard gate + threshold 68 -> eligible');

const withoutExtras = calculateCanonicalOpportunityScore(candidate, {
  customRsiEvidence: rsiEvidence
});
assert.equal((withoutExtras as any).availableWeight, 90, 'price 45 + RSI 30 + ledger volume 15 available; N/A weights dropped');
assert.equal(withoutExtras.overallScore, 135, 'earned 90 / available 90 -> 135');
assert.equal((withoutExtras as any).componentAvailability.macro, false, 'macro N/A');
assert.equal((withoutExtras as any).componentAvailability.exhaustion, false, 'exhaustion N/A');
assert.equal((withoutExtras as any).componentAvailability.srFib, false, 'S/R+Fib N/A');

console.log('✅ CANONICAL SCORE B TESTS PASSED');

import assert from 'node:assert';
import { canonicalOpportunityToSignalOpportunity } from '../server/geometry/canonical-scan-pipeline';

const canonical: any = {
  candidateId: 'cand-test',
  symbol: 'BTCUSDT',
  name: 'Bitcoin',
  timeframe: '4h',
  direction: 'LONG',
  entryPrice: 100,
  currentPrice: 101,
  stopPrice: 95,
  t1Price: 105,
  t2Price: 110,
  t3Price: 120,
  overallScore: 80,
  t2RemainingPotentialPct: 12,
  t2RiskRewardRatio: 2,
  mtfApproved: true,
  isCounterTrend: false,
  m15Confirmed: true,
  h1Confirmed: true,
  priceBreakoutConfirmed: true,
  scoreComponents: {
    priceBreakout: 45,
    rsiBreakout: 0,
    rsiDivergence: 25,
    liquiditySweep: 10,
    volumeChange: 15
  },
  scoreEvidences: {
    priceBreakout: { value: { confirmedPrice: 100, passed: true }, sourceTime: 1 },
    rsiBreakout: { value: { rsiValue: 38.4, trendlineBreakDetected: false } },
    rsiDivergence: { value: { divergenceDetected: true, divergenceType: 'BULLISH' } },
    liquiditySweep: {
      value: { sweepDetected: true, sweptLevel: 97, wickPrice: 96.5, reactionConfirmed: true },
      sourceTime: 2
    },
    volumeChange: { value: { volumeRatio: 1.8, passed: true } }
  },
  stopResult: { sourceType: 'CONFIRMED_OPPOSING_PIVOT' },
  targetsResult: { valid: true },
  mtfResult: {},
  createdAt: 1000,
  confirmedAt: 2000
};

const mapped: any = canonicalOpportunityToSignalOpportunity(canonical, 'crypto');

// No hardcoded RSI / volume / sweep values.
assert.equal(mapped.quantDetails.h4Rsi, 38.4);
assert.equal(mapped.quantDetails.volumeSurgeRatio, 1.8);
assert.equal(mapped.quantDetails.sweepLevel, 97);
assert.equal(mapped.quantDetails.divergenceType, 'BULLISH');
assert.equal(mapped.quantDetails.chochLevel, 100);

// visual_data must exist and carry the same canonical evidence.
assert.ok(mapped.visual_data, 'visual_data must be present');
assert.equal(mapped.visual_data.bos.detected, true);
assert.equal(mapped.visual_data.bos.level, 100);
assert.equal(mapped.visual_data.sweep.detected, true);
assert.equal(mapped.visual_data.sweep.sweptLevel, 97);
assert.equal(mapped.visual_data.sweep.sweepWickPrice, 96.5);
assert.equal(mapped.visual_data.fvg.detected, false);
assert.equal(mapped.visual_data.invalidationLevel, 95);

// Criteria reflect the real score components, not "all true".
assert.equal(mapped.coreCriteriaMet.bodyStructureBreak, true);
assert.equal(mapped.coreCriteriaMet.rsiDivergenceOrTrendbreak, true);
assert.equal(mapped.coreCriteriaMet.liquiditySweep, true);
assert.equal(mapped.coreCriteriaMet.fvgZoneConfirmed, false);

console.log('✅ CANONICAL MAPPING TESTS PASSED (no hardcoded quant values)');

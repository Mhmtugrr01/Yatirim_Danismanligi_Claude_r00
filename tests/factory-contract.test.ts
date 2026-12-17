/**
 * FACTORY CONTRACT TESTS
 * Run: npx tsx tests/factory-contract.test.ts
 *
 * These tests verify the non-negotiable rules:
 * - missing data is UNAVAILABLE, never a number
 * - scenario probabilities are frequencies with a stated sample
 * - audit catches invalid stops and out-of-range scores
 * - memory is append-only and calibration is computed from pairs
 * - no Math.random in the factory decision path
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { makePoint } from '../server/factory/data';
import { bucketize } from '../server/factory/scenarios';
import { auditSignals, auditCodeFallbacks } from '../server/factory/audit';
import {
  appendRecord,
  resolvePrediction,
  getCalibration,
  readRecords,
  resolveDuePredictions
} from '../server/factory/memory';
import { buildCausalReport } from '../server/factory/causal';
import { computePaperPerformance } from '../server/factory/paper';

process.env.FACTORY_LLM = '0';

function fakeDataset(signal: any): any {
  return {
    generatedAt: Date.now(),
    points: [],
    macro: {},
    market: {},
    counts: {},
    signals: { all: [signal], active: [signal], curatedTop10: [signal], closed: [] },
    performance: {
      totalHistoricalSignals: 1,
      activeSignalsCount: 1,
      closedSignalsCount: 0,
      winCount: 0,
      lossCount: 0,
      actualWinRatePercent: 0,
      profitFactor: 0,
      averageRiskReward: 0,
      averageHoldDurationHours: 0,
      assetTypeBreakdown: {
        crypto: { count: 0, winRate: 0 },
        us_stock: { count: 0, winRate: 0 },
        bist: { count: 0, winRate: 0 },
        commodity: { count: 0, winRate: 0 }
      }
    },
    correlations: [],
    gaps: []
  };
}

function signal(overrides: Record<string, any> = {}): any {
  return {
    id: 'sig-test',
    symbol: 'TESTUSDT',
    name: 'Test',
    assetType: 'crypto',
    direction: 'LONG',
    entryZone: { min: 100, max: 101, currentPrice: 100 },
    invalidationLevel: 95,
    targets: {
      t1: { price: 105, percentage: 5, rr: 1.5, allocation: 30 },
      t2: { price: 110, percentage: 10, rr: 2, allocation: 30 },
      t3: { price: 120, percentage: 20, rr: 3, allocation: 40 }
    },
    overallScore: 80,
    status: 'ACTIVE',
    isCuratedTop10: true,
    createdAt: Date.now(),
    visual_data: {
      timeframe: '4h',
      bos: { detected: true, level: 99, breakTime: Date.now(), breakPrice: 100, direction: 'LONG', isBodyClose: true },
      sweep: { detected: true, sweptLevel: 98, sweepWickPrice: 97, type: 'BULLISH', sweepTime: Date.now(), isMajorEqualSweep: false, reactionConfirmed: true },
      fvg: { detected: true, top: 101, bottom: 100, midpoint: 100.5 }
    },
    canonicalEvidence: { eventId: 'evt-1', lineId: 'line-1' },
    coreCriteriaMet: {},
    quantDetails: {},
    macroConfirmation: {},
    fundamentalVeto: {},
    historicalSimilarity: {},
    executiveSummaryTr: '',
    orchestratorSynthesis: '',
    ...overrides
  };
}

async function main() {
  // 1. Missing data is UNAVAILABLE, never a fabricated number.
  const missing = makePoint('X', 'Test', null, '%', 'test', 'PRIMARY', Date.now(), 1000);
  assert.equal(missing.status, 'UNAVAILABLE');
  assert.equal(missing.value, null);

  // 2. Scenario probabilities are frequencies over a real sample.
  const bucket = bucketize([-20, -10, 0, 6, 8]);
  assert.ok(bucket);
  assert.equal(bucket!.sample, 5);
  assert.equal(bucket!.tail, 0.2);
  assert.equal(bucket!.bear, 0.2);
  assert.equal(bucket!.base, 0.2);
  assert.equal(bucket!.bull, 0.4);

  // 3. Audit catches a LONG stop above entry and an out-of-range score.
  const bad = signal({ invalidationLevel: 105, overallScore: 200 });
  const findings = auditSignals(fakeDataset(bad));
  assert.ok(findings.some((f) => f.severity === 'CRITICAL' && f.claim.includes('stop')));
  assert.ok(findings.some((f) => f.severity === 'CRITICAL' && f.claim.includes('skor')));

  // 4. The synthetic *0.8 / *0.9 stop fallback is gone from the breakout engine.
  const codeFindings = auditCodeFallbacks();
  const forbidden = codeFindings.filter(
    (f) => f.file === 'server/geometry/breakout-engine.ts' && (f.claim.includes('*0.8') || f.claim.includes('*0.9'))
  );
  assert.equal(forbidden.length, 0);

  // 5. Append-only memory + calibration from paired outcomes.
  const tmp = path.join(os.tmpdir(), `olympus-factory-test-${Date.now()}.jsonl`);
  process.env.OLYMPUS_FACTORY_MEMORY_PATH = tmp;
  try {
    const pred = appendRecord('PREDICTION', {
      scenario: 'BULL',
      probability: 0.7,
      horizonBars: 20,
      subject: 'S&P 500'
    });
    resolvePrediction(pred.id, 10, 'test outcome');
    const records = readRecords();
    const original = records.find((r) => r.id === pred.id);
    assert.ok(original);
    assert.equal(original!.payload.probability, 0.7);
    const cal = getCalibration();
    assert.equal(cal.resolved, 1);
    assert.equal(cal.directionalAccuracy, 100);
    assert.equal(cal.brierScore, 0.09);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
    delete process.env.OLYMPUS_FACTORY_MEMORY_PATH;
  }

  // 6. Automatic prediction resolution advances calibration.
  const tmpAuto = path.join(os.tmpdir(), `olympus-factory-auto-${Date.now()}.jsonl`);
  process.env.OLYMPUS_FACTORY_MEMORY_PATH = tmpAuto;
  try {
    const entryTime = Date.now() - 30 * 86400000;
    const due = entryTime + 20 * 86400000;
    appendRecord('PREDICTION', {
      scenario: 'BULL',
      probability: 0.7,
      horizonBars: 20,
      subject: 'S&P 500',
      entryPrice: 100,
      entryTime
    });
    const provider = async () => [
      { time: entryTime, open: 100, high: 101, low: 99, close: 100, volume: 1 },
      { time: due + 1, open: 109, high: 111, low: 108, close: 110, volume: 1 }
    ];
    const resolvedCount = await resolveDuePredictions(provider as any);
    assert.equal(resolvedCount, 1);
    const cal = getCalibration();
    assert.equal(cal.resolved, 1);
    assert.equal(cal.directionalAccuracy, 100);
    assert.equal(cal.brierScore, 0.09);
  } finally {
    try {
      fs.unlinkSync(tmpAuto);
    } catch {
      // ignore
    }
    delete process.env.OLYMPUS_FACTORY_MEMORY_PATH;
  }

  // 7. Causal consistency flags a flipped expected transmission.
  const causal = buildCausalReport({
    correlations: [{ pair: 'SPX/DXY', value: 0.5 }]
  } as any);
  const dxySpx = causal.links.find((l) => l.from === 'DXY' && l.to === 'SPX');
  assert.equal(dxySpx?.status, 'BROKEN');
  assert.equal(causal.consistencyScore, 0);

  // 8. Paper portfolio compares equal-weight Top-10 with SPX.
  const now = Date.now();
  const paper = await computePaperPerformance(
    {
      signals: {
        curatedTop10: [
          {
            symbol: 'BTCUSDT',
            direction: 'LONG',
            initialPrice: 100,
            currentPrice: 110,
            status: 'ACTIVE',
            entryZone: { currentPrice: 100 }
          }
        ],
        all: [{ createdAt: now - 10 * 86400000 }]
      }
    } as any,
    async () => [
      { time: now - 10 * 86400000, open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { time: now, open: 105, high: 105, low: 105, close: 105, volume: 1 }
    ]
  );
  assert.equal(paper.equityReturnPct, 10);
  assert.equal(paper.benchmarkReturnPct, 5);
  assert.equal(paper.alphaPct, 5);

  // 9. No Math.random in the factory decision path.
  const factoryDir = path.join(process.cwd(), 'server', 'factory');
  for (const file of fs.readdirSync(factoryDir)) {
    if (!file.endsWith('.ts')) continue;
    const text = fs.readFileSync(path.join(factoryDir, file), 'utf8');
    assert.ok(!/Math\.random/.test(text), `${file} contains Math.random`);
  }

  console.log('✅ FACTORY CONTRACT TESTS PASSED');
  console.log('   - missing data never becomes a number');
  console.log('   - scenario probabilities have a real sample');
  console.log('   - audit catches invalid stop / out-of-range score');
  console.log('   - synthetic stop fallback removed');
  console.log('   - memory append-only + calibration computed');
  console.log('   - no Math.random in decision path');
}

main().catch((err) => {
  console.error('❌ FACTORY CONTRACT TESTS FAILED');
  console.error(err);
  process.exit(1);
});

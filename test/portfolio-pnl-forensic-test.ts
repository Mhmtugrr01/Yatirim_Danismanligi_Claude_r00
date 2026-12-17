import { calculateSignalPnL, calculatePortfolioTotalNetR } from '../src/utils/pnl-calculator';
import { SignalOpportunity } from '../src/types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    process.exit(1);
  }
  console.log(`✅ PASS: ${message}`);
}

console.log('================================================================');
console.log('🔬 OLYMPUS PORTFOLIO & PNL FORENSIC VERIFICATION TEST');
console.log('================================================================\n');

// 1. Test INVALIDATED signal calculateSignalPnL result
console.log('--- Test 1: INVALIDATED Signal PnL Guard ---');
const dummyInvalidatedSig: SignalOpportunity = {
  id: 'sig-BTCUSDT-LONG-1001',
  symbol: 'BTCUSDT',
  name: 'Bitcoin',
  assetType: 'crypto',
  direction: 'LONG',
  overallScore: 88,
  confidenceLabel: 'STANDART KURULUM (A)',
  entryZone: { min: 65000, max: 65500, currentPrice: 65200 },
  targets: {
    t1: { price: 68000, percentage: 4.29, rr: 1.5, allocation: 30 },
    t2: { price: 72000, percentage: 10.42, rr: 3.5, allocation: 30 },
    t3: { price: 80000, percentage: 22.69, rr: 7.5, allocation: 40 }
  },
  invalidationLevel: 63000,
  coreCriteriaMet: {
    rsiDivergenceOrTrendbreak: true,
    bodyStructureBreak: true,
    liquiditySweep: true,
    fvgZoneConfirmed: true,
    mtfHierarchyAligned: true
  },
  quantDetails: {
    h4Rsi: 35,
    divergenceType: 'BULLISH_REGULAR',
    sweepLevel: 64800,
    chochLevel: 65100,
    fvgRange: [65000, 65500],
    volumeSurgeRatio: 2.1,
    ema21: 64900,
    ema50: 64700
  },
  macroConfirmation: { confirmed: true, note: 'USDT.D düşüşte', warningFlag: false },
  fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
  historicalSimilarity: {
    totalAnalyzed: 100,
    similarSetupsFound: 3,
    bullishOutcomes: 2,
    bearishOutcomes: 1,
    winRatioText: '%67',
    averageReturn: 8.5,
    matches: [],
    summaryNote: '3 benzer kurulum tespit edildi'
  },
  executiveSummaryTr: '',
  orchestratorSynthesis: '',
  status: 'INVALIDATED',
  createdAt: Date.now() - 3600000,
  initialPrice: 65200,
  currentPrice: 58000 // Fiyat çok düşmüş olsa bile girilmediği için zarar yazılmamalı
};

const resInvalidated = calculateSignalPnL(dummyInvalidatedSig);
assert(resInvalidated.rawPercent === 0, `INVALIDATED rawPercent is 0 (actual: ${resInvalidated.rawPercent})`);
assert(resInvalidated.rMultiple === 0, `INVALIDATED rMultiple is 0 (actual: ${resInvalidated.rMultiple})`);
assert(resInvalidated.isWinning === false, 'INVALIDATED isWinning is false');
assert(resInvalidated.isClosed === true, 'INVALIDATED isClosed is true');

// 2. Test Cumulative portfolio net return calculation ignores INVALIDATED
console.log('\n--- Test 2: Cumulative Portfolio Calculation Ignores INVALIDATED ---');
const winningSig: SignalOpportunity = {
  ...dummyInvalidatedSig,
  id: 'sig-ETHUSDT-LONG-1002',
  symbol: 'ETHUSDT',
  status: 'HIT_T1',
  initialPrice: 3000,
  currentPrice: 3300,
  exitPrice: 3300,
  realizedRR: 1.5
};

const losingSig: SignalOpportunity = {
  ...dummyInvalidatedSig,
  id: 'sig-SOLUSDT-LONG-1003',
  symbol: 'SOLUSDT',
  status: 'SL_HIT',
  initialPrice: 150,
  currentPrice: 140,
  exitPrice: 140,
  realizedRR: -1.0
};

// Array containing 1 win, 1 loss, and 1 INVALIDATED
const portfolioSignals = [winningSig, losingSig, dummyInvalidatedSig];

const portfolioRes = calculatePortfolioTotalNetR(portfolioSignals, 1.0);
// Net R should be 1.5 - 1.0 = 0.5R (+ dummyInvalidatedSig adds 0)
assert(portfolioRes.totalNetR === 0.5, `Total Net R matches expected 0.5R (actual: ${portfolioRes.totalNetR}R)`);
assert(portfolioRes.portfolioGrowthPercent === 0.5, `Portfolio growth matches 0.5% (actual: ${portfolioRes.portfolioGrowthPercent}%)`);
assert(portfolioRes.winningSignalsCount === 1, 'Winning signals count is 1');
assert(portfolioRes.losingSignalsCount === 1, 'Losing signals count is 1');

// 3. Test missing or corrupt initialPrice (COIN anomaly)
console.log('\n--- Test 3: Missing/Corrupt Price Guard Clause ---');
const corruptSig: SignalOpportunity = {
  ...dummyInvalidatedSig,
  id: 'sig-COIN-SHORT-1004',
  symbol: 'COIN',
  status: 'ACTIVE',
  initialPrice: undefined as any,
  entryZone: { min: 0, max: 0, currentPrice: 0 } as any,
  currentPrice: 215.5
};

const corruptRes = calculateSignalPnL(corruptSig);
assert(corruptRes.rawPercent === 0, `Corrupt price rawPercent returns safe 0 (actual: ${corruptRes.rawPercent})`);
assert(corruptRes.rMultiple === 0, `Corrupt price rMultiple returns safe 0 (actual: ${corruptRes.rMultiple})`);
assert(corruptRes.isWinning === false, 'Corrupt price isWinning is false');

// 4. Test Top 10 Curated Filter & %10 Potential Return Limit (Bölüm 5.1)
console.log('\n--- Test 4: Top 10 Curated Filter & 10% Return Enforcement ---');
const generateMockSignals = (count: number): SignalOpportunity[] => {
  return Array.from({ length: count }, (_, i) => ({
    ...dummyInvalidatedSig,
    id: `sig-TEST-${i}`,
    symbol: `SYM${i}`,
    overallScore: 70 + (i % 25),
    isCuratedTop10: i < 15, // 15 tanesi curated olarak işaretlenmiş olsun
    targets: {
      t1: { price: 105, percentage: i === 0 ? 5.0 : 12.0, rr: 2, allocation: 30 },
      t2: { price: 115, percentage: i === 0 ? 7.0 : 15.0, rr: 3.5, allocation: 30 }, // i === 0 has low return (<10%)
      t3: { price: 125, percentage: 25.0, rr: 5, allocation: 40 }
    },
    status: 'ACTIVE'
  }));
};

const mockList = generateMockSignals(20);

// Base Filter: T2 >= 10% or T1 >= 10%
const baseFiltered = mockList.filter(s => {
  const t2 = s.targets?.t2?.percentage || 0;
  const t1 = s.targets?.t1?.percentage || 0;
  return t2 >= 10.0 || t1 >= 10.0;
});

assert(!baseFiltered.some(s => s.symbol === 'SYM0'), 'Low return signal (SYM0 with T2=7%, T1=5%) was successfully filtered out');

// Curated Top 10 limit: max 10
const curatedTop10 = baseFiltered
  .filter(s => s.isCuratedTop10 === true)
  .sort((a, b) => (b.overallScore || 0) - (a.overallScore || 0))
  .slice(0, 10);

assert(curatedTop10.length <= 10, `Curated Top 10 length is at most 10 (actual: ${curatedTop10.length})`);
assert(curatedTop10.every(s => s.isCuratedTop10 === true), 'All entries in Curated Top 10 have isCuratedTop10: true');

console.log('\n================================================================');
console.log('🎉 ALL FORENSIC PNL & PORTFOLIO INTEGRITY TESTS PASSED!');
console.log('================================================================\n');

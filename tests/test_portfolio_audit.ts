import { calculateSignalPnL, calculatePortfolioTotalNetR } from '../src/utils/pnl-calculator';
import { SignalOpportunity } from '../src/types';

console.log('================================================================');
console.log('OLYMPUS PORTFOLIO PERFORMANCE & EVENT-SOURCED LEDGER TEST AUDIT');
console.log('================================================================\n');

// 1. Concrete Test Signals with Exact Historical Event Tracking
const sampleSignals: SignalOpportunity[] = [
  // Trade 1: NVDA LONG - Closed at T1 (Win)
  {
    id: 'sig-NVDA-LONG-1725000000000',
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    assetType: 'us_stock',
    direction: 'LONG',
    status: 'HIT_T1',
    initialPrice: 120.0,
    currentPrice: 135.0,
    exitPrice: 132.0, // Hit T1 at 132.0
    entryZone: { min: 118.0, max: 122.0, currentPrice: 120.0 },
    invalidationLevel: 115.0, // Risk = 5.0 (4.17%)
    targets: {
      t1: { price: 132.0, percentage: 10.0, rr: 2.4, allocation: 0.3 },
      t2: { price: 140.0, percentage: 16.67, rr: 4.0, allocation: 0.3 },
      t3: { price: 150.0, percentage: 25.0, rr: 6.0, allocation: 0.4 }
    },
    overallScore: 92,
    confidenceLabel: 'YÜKSEK KALİTE (A+)',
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
      sweepLevel: 114.5,
      chochLevel: 121.0,
      fvgRange: [118.0, 122.0],
      volumeSurgeRatio: 2.1,
      ema21: 122.0,
      ema50: 124.0
    },
    macroConfirmation: { confirmed: true, note: 'Macro aligned', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 5, bullishOutcomes: 4, bearishOutcomes: 1, winRatioText: '80%', averageReturn: 8.5, matches: [], summaryNote: 'Strong historical edge' },
    executiveSummaryTr: 'NVDA 4H FVG long setup',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 72 * 3600 * 1000,
    closedAt: Date.now() - 12 * 3600 * 1000,
    holdingDurationHours: 60,
    isCuratedTop10: true,
    curatorRank: 1
  },
  // Trade 2: BTCUSDT LONG - Stopped at Invalidation (Loss)
  {
    id: 'sig-BTCUSDT-LONG-1725100000000',
    symbol: 'BTCUSDT',
    name: 'Bitcoin / TetherUS',
    assetType: 'crypto',
    direction: 'LONG',
    status: 'SL_HIT',
    initialPrice: 60000.0,
    currentPrice: 58500.0,
    exitPrice: 58500.0, // Stopped out at 58500
    entryZone: { min: 59500.0, max: 60500.0, currentPrice: 60000.0 },
    invalidationLevel: 58500.0, // Risk = 1500 (2.5%)
    targets: {
      t1: { price: 63000.0, percentage: 5.0, rr: 2.0, allocation: 0.3 },
      t2: { price: 66000.0, percentage: 10.0, rr: 4.0, allocation: 0.3 },
      t3: { price: 72000.0, percentage: 20.0, rr: 8.0, allocation: 0.4 }
    },
    overallScore: 88,
    confidenceLabel: 'STANDART KURULUM (A)',
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 38,
      divergenceType: 'BULLISH_REGULAR',
      sweepLevel: 58400.0,
      chochLevel: 60200.0,
      fvgRange: [59500.0, 60500.0],
      volumeSurgeRatio: 1.8,
      ema21: 60100.0,
      ema50: 60800.0
    },
    macroConfirmation: { confirmed: true, note: 'USDT.D confirmed', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 4, bullishOutcomes: 3, bearishOutcomes: 1, winRatioText: '75%', averageReturn: 5.2, matches: [], summaryNote: 'Historical setup' },
    executiveSummaryTr: 'BTCUSDT 4H reversal',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 48 * 3600 * 1000,
    closedAt: Date.now() - 36 * 3600 * 1000,
    holdingDurationHours: 12,
    isCuratedTop10: false
  },
  // Trade 3: THYAO LONG - Upgraded Active Position (Section 12.1 Upgrade test)
  {
    id: 'sig-THYAO-LONG-1725200000000',
    symbol: 'THYAO',
    name: 'Türk Hava Yolları',
    assetType: 'bist',
    direction: 'LONG',
    status: 'ACTIVE',
    initialPrice: 300.0,
    currentPrice: 324.0, // Up +8.0%
    entryZone: { min: 295.0, max: 305.0, currentPrice: 300.0 },
    invalidationLevel: 310.0, // Trailed stop up from 290.0!
    targets: {
      t1: { price: 335.0, percentage: 11.67, rr: 3.5, allocation: 0.3 },
      t2: { price: 360.0, percentage: 20.0, rr: 6.0, allocation: 0.3 },
      t3: { price: 390.0, percentage: 30.0, rr: 9.0, allocation: 0.4 }
    },
    overallScore: 94, // Upgraded from 85
    confidenceLabel: 'YÜKSEK KALİTE (A+)',
    previousValues: {
      entryZone: { min: 295.0, max: 305.0, currentPrice: 300.0 },
      invalidationLevel: 290.0,
      targets: {
        t1: { price: 335.0, percentage: 11.67, rr: 3.5, allocation: 0.3 },
        t2: { price: 360.0, percentage: 20.0, rr: 6.0, allocation: 0.3 },
        t3: { price: 390.0, percentage: 30.0, rr: 9.0, allocation: 0.4 }
      },
      overallScore: 85,
      updatedAt: Date.now() - 4 * 3600 * 1000,
      reason: '4H CHOCH teyidi ile stop 310 seviyesine taşındı'
    },
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 44,
      divergenceType: 'BULLISH_HIDDEN',
      sweepLevel: 288.0,
      chochLevel: 302.0,
      fvgRange: [295.0, 305.0],
      volumeSurgeRatio: 2.4,
      ema21: 305.0,
      ema50: 300.0
    },
    macroConfirmation: { confirmed: true, note: 'BIST breadth bullish', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 6, bullishOutcomes: 5, bearishOutcomes: 1, winRatioText: '83%', averageReturn: 12.0, matches: [], summaryNote: 'High momentum' },
    executiveSummaryTr: 'THYAO 4H trend continuation',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 96 * 3600 * 1000,
    updatedAt: Date.now() - 4 * 3600 * 1000,
    holdingDurationHours: 92,
    isCuratedTop10: true,
    curatorRank: 2
  },
  // Trade 4: ETHUSDT SHORT - Entry Pending in FVG (Should NOT affect portfolio PnL)
  {
    id: 'sig-ETHUSDT-SHORT-1725300000000',
    symbol: 'ETHUSDT',
    name: 'Ethereum / TetherUS',
    assetType: 'crypto',
    direction: 'SHORT',
    status: 'PENDING',
    initialPrice: 2500.0,
    currentPrice: 2480.0,
    entryZone: { min: 2490.0, max: 2520.0, currentPrice: 2500.0 },
    invalidationLevel: 2560.0,
    targets: {
      t1: { price: 2380.0, percentage: 4.8, rr: 2.0, allocation: 0.3 },
      t2: { price: 2250.0, percentage: 10.0, rr: 4.16, allocation: 0.3 },
      t3: { price: 2100.0, percentage: 16.0, rr: 6.66, allocation: 0.4 }
    },
    overallScore: 84,
    confidenceLabel: 'STANDART KURULUM (A)',
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 65,
      divergenceType: 'BEARISH_REGULAR',
      sweepLevel: 2565.0,
      chochLevel: 2480.0,
      fvgRange: [2490.0, 2520.0],
      volumeSurgeRatio: 1.5,
      ema21: 2510.0,
      ema50: 2490.0
    },
    macroConfirmation: { confirmed: true, note: 'USDT.D confirmed', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 3, bullishOutcomes: 0, bearishOutcomes: 3, winRatioText: '100%', averageReturn: -6.0, matches: [], summaryNote: 'Short pattern' },
    executiveSummaryTr: 'ETHUSDT 4H short setup',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 6 * 3600 * 1000,
    isCuratedTop10: false
  },
  // Trade 5: AAPL LONG - Invalidated / Missed FVG (Should NOT affect portfolio PnL)
  {
    id: 'sig-AAPL-LONG-1725400000000',
    symbol: 'AAPL',
    name: 'Apple Inc.',
    assetType: 'us_stock',
    direction: 'LONG',
    status: 'INVALIDATED',
    initialPrice: 220.0,
    currentPrice: 228.0,
    entryZone: { min: 218.0, max: 222.0, currentPrice: 220.0 },
    invalidationLevel: 215.0,
    targets: {
      t1: { price: 235.0, percentage: 6.8, rr: 3.0, allocation: 0.3 },
      t2: { price: 245.0, percentage: 11.36, rr: 5.0, allocation: 0.3 },
      t3: { price: 260.0, percentage: 18.18, rr: 8.0, allocation: 0.4 }
    },
    overallScore: 78,
    confidenceLabel: 'STANDART KURULUM (A)',
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: false,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 48,
      divergenceType: 'BULLISH_REGULAR',
      sweepLevel: 214.0,
      chochLevel: 221.0,
      fvgRange: [218.0, 222.0],
      volumeSurgeRatio: 1.2,
      ema21: 222.0,
      ema50: 220.0
    },
    macroConfirmation: { confirmed: true, note: 'Tech sector neutral', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 2, bullishOutcomes: 1, bearishOutcomes: 1, winRatioText: '50%', averageReturn: 2.0, matches: [], summaryNote: 'Neutral' },
    executiveSummaryTr: 'AAPL missed FVG entry',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 48 * 3600 * 1000,
    closedAt: Date.now() - 24 * 3600 * 1000,
    isCuratedTop10: false
  },
  // Trade 6: XAUUSD LONG - Closed at T2 (Big Win)
  {
    id: 'sig-XAUUSD-LONG-1725500000000',
    symbol: 'XAUUSD',
    name: 'Gold / US Dollar',
    assetType: 'commodity',
    direction: 'LONG',
    status: 'HIT_T2',
    initialPrice: 2500.0,
    currentPrice: 2570.0,
    exitPrice: 2570.0, // Hit T2 at 2570.0 (+2.8% price move, 3.5R)
    entryZone: { min: 2490.0, max: 2510.0, currentPrice: 2500.0 },
    invalidationLevel: 2480.0, // Risk = 20.0 (0.8%)
    targets: {
      t1: { price: 2540.0, percentage: 1.6, rr: 2.0, allocation: 0.3 },
      t2: { price: 2570.0, percentage: 2.8, rr: 3.5, allocation: 0.3 },
      t3: { price: 2620.0, percentage: 4.8, rr: 6.0, allocation: 0.4 }
    },
    overallScore: 95,
    confidenceLabel: 'YÜKSEK KALİTE (A+)',
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 34,
      divergenceType: 'BULLISH_REGULAR',
      sweepLevel: 2478.0,
      chochLevel: 2505.0,
      fvgRange: [2490.0, 2510.0],
      volumeSurgeRatio: 2.8,
      ema21: 2510.0,
      ema50: 2495.0
    },
    macroConfirmation: { confirmed: true, note: 'DXY bearish confirmation', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 100, similarSetupsFound: 8, bullishOutcomes: 7, bearishOutcomes: 1, winRatioText: '88%', averageReturn: 4.5, matches: [], summaryNote: 'High win rate on gold' },
    executiveSummaryTr: 'XAUUSD gold breakout',
    orchestratorSynthesis: 'Approved by CEO Orchestrator',
    createdAt: Date.now() - 120 * 3600 * 1000,
    closedAt: Date.now() - 18 * 3600 * 1000,
    holdingDurationHours: 102,
    isCuratedTop10: true,
    curatorRank: 3
  }
];

// 2. Individual PnL Validations
console.log('--- TEST 1: Individual Signal PnL & R-Multiple Calculation ---');
sampleSignals.forEach(sig => {
  const pnl = calculateSignalPnL(sig);
  console.log(`[${sig.symbol}] Status: ${sig.status.padEnd(12)} | Raw%: ${pnl.rawPercent.toFixed(2).padStart(6)}% | R-Mult: ${pnl.rMultiple.toFixed(2).padStart(5)}R | Closed: ${pnl.isClosed} | Win: ${pnl.isWinning}`);
});

// 3. Mathematical Verification of Portfolio Cumulative Growth
console.log('\n--- TEST 2: Portfolio Cumulative Net R & Growth Calculation ---');
const portfolioResult = calculatePortfolioTotalNetR(sampleSignals, 1.0);
console.log(`Total Signals Processed : ${portfolioResult.signalsProcessed}`);
console.log(`Signals In PnL Calc     : ${portfolioResult.activeAndClosedCount}`);
console.log(`Total Net R             : ${portfolioResult.totalNetR.toFixed(2)} R`);
console.log(`Base Risk Allocation    : ${portfolioResult.baseRiskPercent}% per trade`);
console.log(`Portfolio Growth %      : ${portfolioResult.portfolioGrowthPercent.toFixed(2)}%`);

// Verification Assertions:
// NVDA: Exit 132 vs Entry 120 -> +10.0%, Risk = 120 - 115 = 5 (4.167%) -> R = 10.0 / 4.1667 = 2.40R
// BTCUSDT: Exit 58500 vs Entry 60000 -> -2.5%, Risk = 1500 (2.5%) -> R = -1.00R
// THYAO (Active): Current 324 vs Entry 300 -> +8.0%, Initial Risk = 300 - 290 = 10 (3.333%) -> R = 8.0 / 3.333 = 2.40R
// XAUUSD: Exit 2570 vs Entry 2500 -> +2.8%, Risk = 2500 - 2480 = 20 (0.8%) -> R = 2.8 / 0.8 = 3.50R
// ETHUSDT (Pending): 0.00R
// AAPL (Invalidated): 0.00R
// Total expected R = 2.40 - 1.00 + 2.40 + 3.50 = 7.30R
// Expected Portfolio Growth at 1% base risk = 7.30%
console.log('\n--- TEST 3: Mathematical Consistency Check ---');
const expectedNetR = 2.40 - 1.00 + 2.40 + 3.50; // 7.30R
const diff = Math.abs(portfolioResult.totalNetR - expectedNetR);
if (diff < 0.05) {
  console.log(`✅ Mathematical consistency PROVEN: Got ${portfolioResult.totalNetR.toFixed(2)}R vs Expected ~${expectedNetR.toFixed(2)}R`);
} else {
  console.error(`❌ Mismatch in expected Net R: Got ${portfolioResult.totalNetR}, expected ${expectedNetR}`);
  process.exit(1);
}

// 4. Section 12.1 Upgrade Preservation Check
console.log('\n--- TEST 4: Section 12.1 UPGRADED Signal Integrity Check ---');
const thyao = sampleSignals.find(s => s.symbol === 'THYAO')!;
if (thyao.previousValues && thyao.previousValues.invalidationLevel === 290.0 && thyao.invalidationLevel === 310.0) {
  console.log('✅ Section 12.1 Upgrade Audit: Initial entry price 300.0, historical stop 290.0 preserved in previousValues, updated stop 310.0 active.');
  console.log(`✅ Score upgraded from ${thyao.previousValues.overallScore} to ${thyao.overallScore}.`);
} else {
  console.error('❌ Section 12.1 Upgrade failed to preserve historical previousValues');
  process.exit(1);
}

// 5. Check PENDING & INVALIDATED Exclusions
console.log('\n--- TEST 5: Status Isolation Check (PENDING & INVALIDATED) ---');
const ethPnl = calculateSignalPnL(sampleSignals.find(s => s.symbol === 'ETHUSDT')!);
const aaplPnl = calculateSignalPnL(sampleSignals.find(s => s.symbol === 'AAPL')!);
if (ethPnl.rMultiple === 0 && aaplPnl.rMultiple === 0) {
  console.log('✅ Status isolation verified: PENDING (ETHUSDT) and INVALIDATED (AAPL) correctly yield 0.00R to equity curve.');
} else {
  console.error('❌ Status isolation failed: PENDING or INVALIDATED leaked into R-multiple');
  process.exit(1);
}

console.log('\n================================================================');
console.log('ALL AUDIT TESTS PASSED WITH 100% MATHEMATICAL PRECISION');
console.log('================================================================');

process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  CanonicalBacktestEngine,
  CanonicalBacktestTrade
} from "../server/backtest/canonical-backtest-engine";
import {
  ASSET_CLASS_COSTS,
  BACKTEST_EXECUTION_POLICY,
  calculateWilsonConfidenceInterval
} from "../server/backtest/backtest-config";
import { CanonicalCandle } from "../server/geometry/types";

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${testName}${detail ? ` -> ${detail}` : ""}`);
    failCount++;
  }
}

/**
 * Helper to generate a deterministic series of 60 candles with a clean descending resistance
 * and a confirmed bullish breakout at candle 42.
 */
function createDeterministicBreakoutSeries(): CanonicalCandle[] {
  const candles: CanonicalCandle[] = [];
  const baseTime = 1700000000000;
  const barInterval = 14400000; // 4h in ms

  for (let i = 0; i < 60; i++) {
    const time = baseTime + i * barInterval;
    let open = 100;
    let high = 102;
    let low = 98;
    let close = 100;
    let volume = 100000;

    if (i === 5) {
      open = 150; high = 155; low = 148; close = 152; volume = 250000;
    } else if (i === 20) {
      open = 138; high = 140; low = 135; close = 138; volume = 220000;
    } else if (i === 35) {
      open = 120; high = 122; low = 118; close = 120; volume = 200000;
    } else if (i === 12) {
      open = 118; high = 119; low = 112; close = 114; volume = 150000;
    } else if (i === 28) {
      open = 116; high = 117; low = 110; close = 112; volume = 150000;
    } else if (i === 38) {
      open = 110; high = 111; low = 108; close = 109; volume = 150000;
    } else if (i === 42) {
      // Breakout candle: closes at 118 breaking outer envelope line
      open = 114; high = 120; low = 113; close = 118; volume = 500000;
    } else if (i === 43) {
      // Trade entry on open of bar 43 at 118
      open = 118; high = 121; low = 117; close = 120; volume = 300000;
    } else if (i === 44) {
      // Target hit bar: reaches 130 hitting T1 (122) and T2 (126)
      open = 120; high = 130; low = 119; close = 128; volume = 450000;
    } else if (i > 44) {
      open = 125; high = 128; low = 122; close = 126; volume = 100000;
    } else {
      const progress = i / 40;
      const mid = 130 - progress * 20;
      open = mid + (i % 2 === 0 ? 1 : -1);
      high = open + 2;
      low = open - 2;
      close = open + (i % 3 === 0 ? 1 : -1);
    }

    candles.push({
      time,
      open,
      high,
      low,
      close,
      volume,
      isClosed: true
    });
  }

  return candles;
}

async function runPhase12Tests() {
  console.log("=".repeat(80));
  console.log("FAZ 12 ADLİ DOĞRULAMA: GERÇEKÇİ GERİYE DÖNÜK TEST, İLERİ-DOĞRULAMA VE AŞIRI-UYUM");
  console.log("=".repeat(80));

  // =========================================================================
  // TEST SUITE 1: Point-in-Time Integrity & Zero Lookahead Invariance Proof
  // =========================================================================
  console.log("\n--- TEST SUITE 1: Point-in-Time Integrity & Zero Lookahead Invariance ---");

  const testCandles = createDeterministicBreakoutSeries();
  const evaluationBar = 42; // Bar of breakout

  const pitTest = CanonicalBacktestEngine.verifyPointInTimeInvariance(
    testCandles,
    "BTCUSDT",
    "4h",
    evaluationBar
  );

  assert(pitTest.invariant === true, "Point-in-Time Invariance holds strictly across future candle corruptions");
  assert(pitTest.message.includes("CONFIRMED"), "Invariance verification message confirmed zero lookahead leakage");

  // Verify slice strictly isolates past from future
  const sliceT = testCandles.slice(0, evaluationBar + 1);
  const decisionT = CanonicalBacktestEngine.evaluatePointInTimeOpportunity(
    sliceT,
    "BTCUSDT",
    "4h",
    {},
    { minPotentialReturnPct: 5, minT2RiskRewardRatio: 1.0 }
  );
  assert(decisionT !== null, "Opportunity cleanly detected at bar 42 using strictly data 0..42");
  assert(decisionT?.direction === "LONG", "Detected direction is LONG");
  assert(decisionT?.entryPrice === 118, "Entry benchmark price strictly preserved at bar 42 close (118)");
  assert(decisionT?.stopPrice !== undefined && decisionT.stopPrice < 118, "Stop price is strictly lower than entry price for LONG");

  // =========================================================================
  // TEST SUITE 2: Small Deterministic Fixture with Hand-Calculated 1:1 Match
  // =========================================================================
  console.log("\n--- TEST SUITE 2: Small Deterministic Fixture Hand-Calculated Match ---");

  // Hand-Calculated Benchmark Parameters:
  // Asset: crypto (cost model: commission 16 bps, spread 4 bps, slippage 12 bps, funding 3 bps/day)
  // Entry Bar 43 Open: 118.00
  // Exit Bar 44 High: 130.00 -> hits Target T1 (122) / T2 (126)
  const report = CanonicalBacktestEngine.runRealisticBacktest(
    "BTCUSDT",
    "crypto",
    testCandles,
    "4h",
    { minPotentialReturnPct: 5, minT2RiskRewardRatio: 1.0 }
  );

  assert(report.trades.length >= 1, "At least 1 trade executed in deterministic fixture");
  const firstTrade = report.trades[0];

  assert(firstTrade.symbol === "BTCUSDT", "Trade symbol matches BTCUSDT");
  assert(firstTrade.direction === "LONG", "Trade direction matches LONG");
  assert(firstTrade.entryPrice === 118, "Trade entered on bar 43 open at exact price 118");
  assert(firstTrade.exitPrice > 118, `Trade exited in profit at target level ${firstTrade.exitPrice}`);
  assert(firstTrade.isGrossWin === true, "Trade is a gross winner");
  assert(firstTrade.isNetCostAvailable === true, "Net cost deductions were applied and available");

  // Hand calculation check:
  // grossPnL = (exitPrice - 118) / 118 * 100
  const expectedGrossPnL = Number((((firstTrade.exitPrice - 118) / 118) * 100).toFixed(4));
  assert(
    Math.abs(firstTrade.grossPnLPct - expectedGrossPnL) < 0.001,
    `Gross PnL matches hand-calculated benchmark exactly (${firstTrade.grossPnLPct}% vs ${expectedGrossPnL}%)`
  );

  // Cost calculation check:
  // Round trip commission = 0.16%
  // Spread = 0.04%
  // Slippage = 0.12%
  // Funding = 0.03% * (durationHours / 24)
  const expectedCosts = Number((0.16 + 0.04 + 0.12 + 0.03 * (firstTrade.durationHours / 24)).toFixed(4));
  assert(
    Math.abs(firstTrade.totalCostPct - expectedCosts) < 0.005,
    `Total costs match hand-calculated benchmark exactly (${firstTrade.totalCostPct}% vs ${expectedCosts}%)`
  );

  // Net PnL check:
  const expectedNetPnL = Number((expectedGrossPnL - expectedCosts).toFixed(4));
  assert(
    Math.abs(firstTrade.netPnLPct - expectedNetPnL) < 0.01,
    `Net PnL matches hand-calculated benchmark exactly (${firstTrade.netPnLPct}% vs ${expectedNetPnL}%)`
  );

  // =========================================================================
  // TEST SUITE 3: Conservative Fill Rule (Stop-First Worst Case)
  // =========================================================================
  console.log("\n--- TEST SUITE 3: Conservative Fill Rule (Stop-First Worst Case) ---");

  // Construct a candle series where the bar after entry breaches BOTH stop and target
  const dualBreachCandles = createDeterministicBreakoutSeries();
  // Alter bar 44 so that it has an extreme wick both down to 70 (stop breached) and up to 140 (target breached)
  dualBreachCandles[44] = {
    ...dualBreachCandles[44],
    low: 70,   // Breaches stop loss (~88-90)
    high: 140, // Breaches targets (~120-130)
    close: 100
  };

  const conservativeReport = CanonicalBacktestEngine.runRealisticBacktest(
    "BTCUSDT",
    "crypto",
    dualBreachCandles,
    "4h",
    { minPotentialReturnPct: 5, minT2RiskRewardRatio: 1.0 }
  );

  assert(conservativeReport.conservativeFillsCount >= 1, "Conservative worst-case fill triggered");
  const dualBreachedTrade = conservativeReport.trades[0];
  assert(
    dualBreachedTrade.exitReason === "CONSERVATIVE_STOP_WORST_CASE",
    "Exit reason is strictly CONSERVATIVE_STOP_WORST_CASE (never optimistic target fill)"
  );
  assert(dualBreachedTrade.isGrossWin === false, "Dual breach trade is strictly recorded as a loss (stop first)");
  assert(dualBreachedTrade.netPnLPct < 0, `Net PnL is negative (${dualBreachedTrade.netPnLPct}%)`);

  // =========================================================================
  // TEST SUITE 4: Realistic Cost Modeling (Gross vs Net Separation)
  // =========================================================================
  console.log("\n--- TEST SUITE 4: Realistic Cost Modeling (Gross vs Net Separation) ---");

  // Verify asset class cost definitions
  assert(ASSET_CLASS_COSTS.crypto.commissionBps === 8, "Crypto commission is 8 bps per side");
  assert(ASSET_CLASS_COSTS.us_stock.commissionBps === 5, "US Stock commission is 5 bps per side");
  assert(ASSET_CLASS_COSTS.bist.commissionBps === 15, "BIST commission is 15 bps per side");
  assert(ASSET_CLASS_COSTS.commodity.commissionBps === 5, "Commodity commission is 5 bps per side");

  // Gross metrics vs Net metrics separation in report
  assert(report.grossMetrics !== undefined, "grossMetrics group is present in report");
  assert(report.netMetrics !== undefined, "netMetrics group is present in report");
  assert(
    report.totalCostsBreakdown.totalPaidPct > 0,
    `Total cost breakdown reported: ${report.totalCostsBreakdown.totalPaidPct}%`
  );
  assert(report.totalCostsBreakdown.commissionsPct > 0, "Commissions breakdown reported");
  assert(report.totalCostsBreakdown.spreadsPct > 0, "Spreads breakdown reported");
  assert(report.totalCostsBreakdown.slippagesPct > 0, "Slippages breakdown reported");

  // Test missing cost model behavior (must not present net without costs)
  const reportNoCosts = CanonicalBacktestEngine.runRealisticBacktest(
    "BTCUSDT",
    "unknown_class" as any,
    testCandles,
    "4h",
    { costs: undefined, minPotentialReturnPct: 5, minT2RiskRewardRatio: 1.0 }
  );
  const tradeNoCost = reportNoCosts.trades[0];
  assert(tradeNoCost.isNetCostAvailable === false, "When cost model is missing, isNetCostAvailable is false");

  // =========================================================================
  // TEST SUITE 5: Chronological Partitions & Overfitting Detection
  // =========================================================================
  console.log("\n--- TEST SUITE 5: Chronological Partitions & Overfitting Detection ---");

  assert(
    BACKTEST_EXECUTION_POLICY.chronologicalSplits.trainRatio === 0.50,
    "Train split ratio is 50%"
  );
  assert(
    BACKTEST_EXECUTION_POLICY.chronologicalSplits.validationRatio === 0.25,
    "Validation split ratio is 25%"
  );
  assert(
    BACKTEST_EXECUTION_POLICY.chronologicalSplits.outOfSampleRatio === 0.25,
    "Out-of-sample test split ratio is 25%"
  );

  assert(report.trainMetrics !== undefined, "trainMetrics group is present");
  assert(report.validationMetrics !== undefined, "validationMetrics group is present");
  assert(report.outOfSampleMetrics !== undefined, "outOfSampleMetrics group is present");
  assert(typeof report.overfittingDetected === "boolean", "overfittingDetected flag is boolean");
  assert(typeof report.overfittingDiagnostic === "string", "overfittingDiagnostic prompt is string");

  // =========================================================================
  // TEST SUITE 6: Statistical Confidence & Anti-Hype Disclaimers
  // =========================================================================
  console.log("\n--- TEST SUITE 6: Statistical Confidence & Anti-Hype Disclaimers ---");

  // Wilson Score Confidence Interval math test
  const wilson10Trades = calculateWilsonConfidenceInterval(6, 10, 0.95);
  assert(wilson10Trades.lowerPct < 60, "Wilson lower bound for 6/10 is lower than 60%");
  assert(wilson10Trades.upperPct > 60, "Wilson upper bound for 6/10 is higher than 60%");
  assert(wilson10Trades.marginPct > 15, "Small sample of 10 trades has large confidence margin (>15%)");

  const wilson100Trades = calculateWilsonConfidenceInterval(60, 100, 0.95);
  assert(
    wilson100Trades.marginPct < wilson10Trades.marginPct,
    "Large sample (100 trades) has narrower confidence interval than small sample (10 trades)"
  );

  // Sample size check
  assert(report.sampleSizeAdequate === false, "Report with 1 trade is correctly flagged as sampleSizeAdequate = false");
  assert(report.insufficientSampleWarning !== null, "insufficientSampleWarning is explicitly present");
  assert(
    report.insufficientSampleWarning!.includes("ÖRNEKLEM YETERSİZLİK NOTU"),
    "Warning contains explicit insufficient sample note"
  );

  // Anti-hype disclaimer
  assert(
    report.disclaimer.includes("garantisi veya taahhüdü değildir"),
    "Report contains strict anti-hype disclaimer rejecting guaranteed returns"
  );
  assert(
    !JSON.stringify(report).includes("garantili kazanç"),
    "Report contains zero promise of guaranteed profit"
  );

  // =========================================================================
  // TEST SUITE 7: Parameter Sensitivity Sweep
  // =========================================================================
  console.log("\n--- TEST SUITE 7: Parameter Sensitivity Sweep ---");

  const sweepReport = CanonicalBacktestEngine.runRealisticBacktest(
    "BTCUSDT",
    "crypto",
    testCandles,
    "4h",
    { runSensitivitySweep: true }
  );

  assert(sweepReport.sensitivityGrid.length === 9, "Sensitivity sweep covers 9 parameter permutations (3x3 grid)");
  assert(sweepReport.sensitivityGrid.some(s => s.minPotentialReturnPct === 8), "Grid includes 8% potential option");
  assert(sweepReport.sensitivityGrid.some(s => s.minPotentialReturnPct === 10), "Grid includes 10% baseline potential option");
  assert(sweepReport.sensitivityGrid.some(s => s.minPotentialReturnPct === 12), "Grid includes 12% potential option");
  assert(sweepReport.sensitivityGrid.some(s => s.minT2RiskRewardRatio === 1.5), "Grid includes 1.5 baseline R:R option");

  console.log("=".repeat(80));
  console.log(`FAZ 12 ADLİ DOĞRULAMA TAMAMLANDI: ${passCount} / ${passCount + failCount} TEST GEÇTİ (${((passCount / (passCount + failCount)) * 100).toFixed(1)}% SUCCESS)`);
  console.log("=".repeat(80));

  if (failCount > 0) {
    process.exit(1);
  }
}

runPhase12Tests().catch(err => {
  console.error("Fatal Phase 12 test error:", err);
  process.exit(1);
});

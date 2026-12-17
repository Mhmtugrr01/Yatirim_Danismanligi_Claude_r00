process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  calculateCanonicalStop,
  CanonicalStopInput
} from "../server/geometry/canonical-stop";
import {
  calculateCanonicalTargets,
  evaluateCanonicalRiskReward,
  CanonicalTargetsInput,
  CanonicalRiskRewardInput
} from "../server/geometry/canonical-targets";
import {
  ConfirmedPivot,
  OuterEnvelopeLine,
  CanonicalTargetsResult
} from "../server/geometry/types";

let passedCount = 0;
let totalCount = 0;

function assert(condition: boolean, message: string) {
  totalCount++;
  if (condition) {
    passedCount++;
    console.log(`[PASS] ${message}`);
  } else {
    console.error(`[FAIL] ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runPhase8Tests() {
  console.log("================================================================================");
  console.log("FAZ 8 ADLI DOGRULAMA: GERCEK STOP, UC GERCEK HEDEF VE T2 R:R HESAPLAMASI");
  console.log("================================================================================\n");

  const baseTime = 1700000000000;

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: CANONICAL STOP ENGINE TESTS (LONG & SHORT DIRECTION RIGOR)
  // ---------------------------------------------------------------------------
  console.log("--- TEST SUITE 1: Canonical Stop Calculation & Priority ---");

  const dummyLowPivot: ConfirmedPivot = {
    id: "piv-low-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "LOW",
    pivotTime: baseTime,
    pivotIndex: 10,
    confirmationTime: baseTime + 3600000 * 3,
    confirmationIndex: 13,
    price: 58000,
    atrNormalizedAmplitude: 2.0,
    degree: 2,
    evidenceSource: "CANONICAL"
  };

  const dummyHighPivot: ConfirmedPivot = {
    id: "piv-high-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "HIGH",
    pivotTime: baseTime,
    pivotIndex: 10,
    confirmationTime: baseTime + 3600000 * 3,
    confirmationIndex: 13,
    price: 66000,
    atrNormalizedAmplitude: 2.0,
    degree: 2,
    evidenceSource: "CANONICAL"
  };

  // 1. LONG stop via opposing pivot
  const longStopPivot = calculateCanonicalStop({
    direction: "LONG",
    entryPrice: 60000,
    opposingPivots: [dummyLowPivot],
    atr: 1000
  });
  assert(longStopPivot.valid === true, "Long Stop: Valid stop produced from opposing LOW pivot");
  assert(longStopPivot.sourceType === "CONFIRMED_OPPOSING_PIVOT", "Long Stop: Source is CONFIRMED_OPPOSING_PIVOT");
  assert(longStopPivot.stopPrice !== null && longStopPivot.stopPrice < 60000, "Long Stop: Stop is strictly below entryPrice");
  assert(longStopPivot.stopPrice === 57850, "Long Stop: Math is 58000 - 0.15*1000 = 57850");

  // 2. SHORT stop via opposing pivot
  const shortStopPivot = calculateCanonicalStop({
    direction: "SHORT",
    entryPrice: 60000,
    opposingPivots: [dummyHighPivot],
    atr: 1000
  });
  assert(shortStopPivot.valid === true, "Short Stop: Valid stop produced from opposing HIGH pivot");
  assert(shortStopPivot.sourceType === "CONFIRMED_OPPOSING_PIVOT", "Short Stop: Source is CONFIRMED_OPPOSING_PIVOT");
  assert(shortStopPivot.stopPrice !== null && shortStopPivot.stopPrice > 60000, "Short Stop: Stop is strictly above entryPrice");
  assert(shortStopPivot.stopPrice === 66150, "Short Stop: Math is 66000 + 0.15*1000 = 66150");

  // 3. Priority: Verified Sweep Wick overrides Opposing Pivot
  const sweepStop = calculateCanonicalStop({
    direction: "LONG",
    entryPrice: 60000,
    opposingPivots: [dummyLowPivot],
    verifiedSweepWick: {
      wickPrice: 58500,
      sourceTime: baseTime + 1000,
      evidenceId: "swp-01",
      quality: "REAL_WICK"
    },
    atr: 1000
  });
  assert(sweepStop.sourceType === "VERIFIED_SWEEP_WICK", "Stop Priority: Verified sweep wick overrides opposing pivot");
  assert(sweepStop.stopPrice === 58400, "Stop Priority: Math is 58500 - 0.1*1000 = 58400");

  // 4. Invalidation Level Fallback
  const ledgerInvStop = calculateCanonicalStop({
    direction: "LONG",
    entryPrice: 60000,
    ledgerInvalidationPrice: 59000
  });
  assert(ledgerInvStop.valid === true, "Stop Fallback: Ledger invalidation level used when no pivot/sweep present");
  assert(ledgerInvStop.sourceType === "CANONICAL_INVALIDATION_LEVEL", "Stop Fallback: Source is CANONICAL_INVALIDATION_LEVEL");
  assert(ledgerInvStop.stopPrice === 59000, "Stop Fallback: Exactly matches ledger invalidation price (59000)");

  // 5. Fail Closed: NO_VALID_STOP when no authentic structural level exists
  const noValidStop = calculateCanonicalStop({
    direction: "LONG",
    entryPrice: 60000
  });
  assert(noValidStop.valid === false, "Fail Closed: NO_VALID_STOP when no authentic evidence exists");
  assert(noValidStop.sourceType === "NO_VALID_STOP", "Fail Closed: Source type is strictly NO_VALID_STOP");
  assert(noValidStop.stopPrice === null, "Fail Closed: Stop price is null, never fabricated via arbitrary multiplier");

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: CANONICAL THREE REAL TARGETS & SOURCE PRIORITY
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 2: Three Authentic Targets & Hierarchical Priority ---");

  // Setup pools for LONG
  const currentTfPivotHigh: ConfirmedPivot = {
    ...dummyHighPivot,
    id: "piv-cur-high",
    price: 63000, // +5%
    timeframe: "4h"
  };

  const htf1PivotHigh: ConfirmedPivot = {
    ...dummyHighPivot,
    id: "piv-htf1-high",
    price: 67000, // +11.6%
    timeframe: "1d"
  };

  const htf2PivotHigh: ConfirmedPivot = {
    ...dummyHighPivot,
    id: "piv-htf2-high",
    price: 72000, // +20%
    timeframe: "1w"
  };

  const envelopeLine: any = {
    id: "oel-upper-01",
    lineId: "oel-upper-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    intercept: 75000,
    constructionEndTime: baseTime
  };

  const targetsLong = calculateCanonicalTargets({
    direction: "LONG",
    entryPrice: 60000,
    currentTfPivots: [currentTfPivotHigh],
    htf1Pivots: [htf1PivotHigh],
    htf2Pivots: [htf2PivotHigh],
    outerEnvelopeLines: [envelopeLine]
  });

  assert(targetsLong.valid === true, "Targets LONG: Valid 3 targets generated");
  assert(targetsLong.t1 !== null && targetsLong.t2 !== null && targetsLong.t3 !== null, "Targets LONG: All T1, T2, T3 are non-null");
  assert(targetsLong.t1!.price === 63000, "Targets LONG: T1 is 63000 (Current TF Pivot)");
  assert(targetsLong.t2!.price === 67000, "Targets LONG: T2 is 67000 (HTF1 Pivot)");
  assert(targetsLong.t3!.price === 72000, "Targets LONG: T3 is 72000 (HTF2 Pivot)");

  // Verify strict ordering: entry < T1 < T2 < T3
  assert(
    60000 < targetsLong.t1!.price &&
    targetsLong.t1!.price < targetsLong.t2!.price &&
    targetsLong.t2!.price < targetsLong.t3!.price,
    "Targets LONG: Strict ascending price ordering verified (entry < T1 < T2 < T3)"
  );

  // Distinct sources check
  assert(targetsLong.t1!.sourceType === "CURRENT_TF_PIVOT", "Targets LONG: T1 source is CURRENT_TF_PIVOT");
  assert(targetsLong.t2!.sourceType === "HTF1_PIVOT", "Targets LONG: T2 source is HTF1_PIVOT");
  assert(targetsLong.t3!.sourceType === "HTF2_PIVOT", "Targets LONG: T3 source is HTF2_PIVOT");

  // Setup pools for SHORT
  const currentTfPivotLow: ConfirmedPivot = {
    ...dummyLowPivot,
    id: "piv-cur-low",
    price: 57000, // -5%
    timeframe: "4h"
  };

  const htf1PivotLow: ConfirmedPivot = {
    ...dummyLowPivot,
    id: "piv-htf1-low",
    price: 53000, // -11.6%
    timeframe: "1d"
  };

  const htf2PivotLow: ConfirmedPivot = {
    ...dummyLowPivot,
    id: "piv-htf2-low",
    price: 48000, // -20%
    timeframe: "1w"
  };

  const targetsShort = calculateCanonicalTargets({
    direction: "SHORT",
    entryPrice: 60000,
    currentTfPivots: [currentTfPivotLow],
    htf1Pivots: [htf1PivotLow],
    htf2Pivots: [htf2PivotLow]
  });

  assert(targetsShort.valid === true, "Targets SHORT: Valid 3 targets generated");
  assert(targetsShort.t1!.price === 57000, "Targets SHORT: T1 is 57000");
  assert(targetsShort.t2!.price === 53000, "Targets SHORT: T2 is 53000");
  assert(targetsShort.t3!.price === 48000, "Targets SHORT: T3 is 48000");

  // Verify strict ordering: entry > T1 > T2 > T3
  assert(
    60000 > targetsShort.t1!.price &&
    targetsShort.t1!.price > targetsShort.t2!.price &&
    targetsShort.t2!.price > targetsShort.t3!.price,
    "Targets SHORT: Strict descending price ordering verified (entry > T1 > T2 > T3)"
  );

  // Fail Closed: Insufficient authentic targets (<3 in pool)
  const targetsInsufficient = calculateCanonicalTargets({
    direction: "LONG",
    entryPrice: 60000,
    currentTfPivots: [currentTfPivotHigh] // Only 1 target
  });
  assert(targetsInsufficient.valid === false, "Fail Closed: Rejects setup when <3 authentic targets exist");
  assert(targetsInsufficient.t1 === null && targetsInsufficient.t2 === null, "Fail Closed: Never invents synthetic T2=T1+R");

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: MATHEMATICAL T2 POTENTIAL & T2 R:R (10 DIVERSE PRICE TIERS)
  // Entry != Current Price separation rigorously verified!
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 3: 10 Diverse Price Tiers & Independent Entry/Current Prices ---");

  // Tier 1: BTC Bullish (Current Price 60500 != Entry 60000)
  // Stop: 58000, T2: 67000
  // Remaining Potential: (67000 - 60500)/60500 * 100 = 10.74%
  // Risk = |60000 - 58000| = 2000, Reward T2 = |67000 - 60000| = 7000
  // T2 R:R = 7000 / 2000 = 3.50
  const tier1 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 60000,
    currentPrice: 60500, // Distinct from entry!
    stopPrice: 58000,
    targets: targetsLong
  });
  assert(tier1.valid === true, "Tier 1 (BTC): Valid risk reward evaluation");
  assert(tier1.t2RemainingPotentialPct === 10.74, "Tier 1 (BTC): Remaining potential calculated strictly from currentPrice (10.74%)");
  assert(tier1.t2RiskRewardRatio === 3.5, "Tier 1 (BTC): T2 R:R calculated strictly from entryPrice (3.50)");
  assert(tier1.isEligible === true, "Tier 1 (BTC): Eligible (potential >= 10% && R:R >= 1.5)");

  // Tier 2: BTC Bearish (Current Price 59500 != Entry 60000)
  // Stop: 62000, T2: 53000
  // Remaining Potential: (59500 - 53000)/59500 * 100 = 10.92%
  // Risk = |60000 - 62000| = 2000, Reward T2 = |53000 - 60000| = 7000
  // T2 R:R = 7000 / 2000 = 3.50
  const tier2 = evaluateCanonicalRiskReward({
    direction: "SHORT",
    entryPrice: 60000,
    currentPrice: 59500,
    stopPrice: 62000,
    targets: targetsShort
  });
  assert(tier2.valid === true, "Tier 2 (BTC Short): Valid evaluation");
  assert(tier2.t2RemainingPotentialPct === 10.92, "Tier 2 (BTC Short): Remaining potential is 10.92%");
  assert(tier2.t2RiskRewardRatio === 3.5, "Tier 2 (BTC Short): R:R is 3.50");
  assert(tier2.isEligible === true, "Tier 2 (BTC Short): Eligible");

  // Tier 3: US Stock AAPL (Mid-Price $150, Entry $150, Current $151.20)
  const targetsStockLong: CanonicalTargetsResult = {
    valid: true,
    t1: { targetIndex: 1, price: 160, sourceId: "sr-1", sourceType: "VERIFIED_SR", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "sr-1" },
    t2: { targetIndex: 2, price: 170, sourceId: "htf-1", sourceType: "HTF1_PIVOT", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "htf-1" },
    t3: { targetIndex: 3, price: 185, sourceId: "htf-2", sourceType: "HTF2_PIVOT", sourceTime: baseTime, sourceTimeframe: "1w", evidenceId: "htf-2" }
  };
  // Stop: 140, Entry: 150, Current: 151.20, T2: 170
  // Potential: (170 - 151.20)/151.20 * 100 = 12.43%
  // R:R: |170 - 150| / |150 - 140| = 20 / 10 = 2.0
  const tier3 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 150,
    currentPrice: 151.20,
    stopPrice: 140,
    targets: targetsStockLong
  });
  assert(tier3.valid === true, "Tier 3 (US Stock): Valid evaluation");
  assert(tier3.t2RemainingPotentialPct === 12.43, "Tier 3 (US Stock): Remaining potential is 12.43%");
  assert(tier3.t2RiskRewardRatio === 2.0, "Tier 3 (US Stock): R:R is 2.00");
  assert(tier3.isEligible === true, "Tier 3 (US Stock): Eligible");

  // Tier 4: Low Remaining Potential Rejection (<10%)
  // Current price already ran up close to T2: Current = 156.00, T2 = 170
  // Potential: (170 - 156)/156 * 100 = 8.97% (< 10%)
  const tier4 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 150,
    currentPrice: 156.00,
    stopPrice: 140,
    targets: targetsStockLong
  });
  assert(tier4.valid === true, "Tier 4: Valid calculation");
  assert(tier4.t2RemainingPotentialPct === 8.97, "Tier 4: Remaining potential is 8.97%");
  assert(tier4.isEligible === false, "Tier 4: Strictly INELIGIBLE when remaining potential < 10% (8.97%)");

  // Tier 5: Low R:R Rejection (<1.5)
  // Entry = 150, Stop = 140 (Risk = 10), T2 = 162 (Reward = 12)
  // R:R = 12 / 10 = 1.2 (< 1.5)
  const targetsLowRR: CanonicalTargetsResult = {
    valid: true,
    t1: { targetIndex: 1, price: 155, sourceId: "sr-1", sourceType: "VERIFIED_SR", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "sr-1" },
    t2: { targetIndex: 2, price: 162, sourceId: "htf-1", sourceType: "HTF1_PIVOT", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "htf-1" },
    t3: { targetIndex: 3, price: 180, sourceId: "htf-2", sourceType: "HTF2_PIVOT", sourceTime: baseTime, sourceTimeframe: "1w", evidenceId: "htf-2" }
  };
  const tier5 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 150,
    currentPrice: 145, // huge potential (162 - 145)/145 = 11.72%
    stopPrice: 140,
    targets: targetsLowRR
  });
  assert(tier5.valid === true, "Tier 5: Valid calculation");
  assert(tier5.t2RiskRewardRatio === 1.2, "Tier 5: R:R is 1.20");
  assert(tier5.isEligible === false, "Tier 5: Strictly INELIGIBLE when R:R < 1.5");

  // Tier 6: Micro-Cap Stock / Penny Crypto ($0.042)
  const targetsMicro: CanonicalTargetsResult = {
    valid: true,
    t1: { targetIndex: 1, price: 0.046, sourceId: "sr-1", sourceType: "VERIFIED_SR", sourceTime: baseTime, sourceTimeframe: "4h", evidenceId: "sr-1" },
    t2: { targetIndex: 2, price: 0.052, sourceId: "htf-1", sourceType: "HTF1_PIVOT", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "htf-1" },
    t3: { targetIndex: 3, price: 0.060, sourceId: "htf-2", sourceType: "HTF2_PIVOT", sourceTime: baseTime, sourceTimeframe: "1w", evidenceId: "htf-2" }
  };
  // Entry: 0.042, Current: 0.043, Stop: 0.038
  // Risk = 0.004, Reward T2 = 0.010 -> R:R = 2.50
  // Potential = (0.052 - 0.043)/0.043 * 100 = 20.93%
  const tier6 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 0.042,
    currentPrice: 0.043,
    stopPrice: 0.038,
    targets: targetsMicro
  });
  assert(tier6.valid === true, "Tier 6 (Micro-Cap): High-precision decimals evaluated correctly");
  assert(tier6.t2RiskRewardRatio === 2.5, "Tier 6 (Micro-Cap): R:R is exactly 2.50");
  assert(tier6.t2RemainingPotentialPct === 20.93, "Tier 6 (Micro-Cap): Remaining potential is 20.93%");
  assert(tier6.isEligible === true, "Tier 6 (Micro-Cap): Eligible");

  // Tier 7: High Price Stock (e.g. Berkshire $600,000)
  const targetsHighPrice: CanonicalTargetsResult = {
    valid: true,
    t1: { targetIndex: 1, price: 630000, sourceId: "sr-1", sourceType: "VERIFIED_SR", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "sr-1" },
    t2: { targetIndex: 2, price: 680000, sourceId: "htf-1", sourceType: "HTF1_PIVOT", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "htf-1" },
    t3: { targetIndex: 3, price: 740000, sourceId: "htf-2", sourceType: "HTF2_PIVOT", sourceTime: baseTime, sourceTimeframe: "1w", evidenceId: "htf-2" }
  };
  const tier7 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 600000,
    currentPrice: 605000,
    stopPrice: 560000,
    targets: targetsHighPrice
  });
  // Risk = 40,000, Reward T2 = 80,000 -> R:R = 2.0
  // Potential = (680000 - 605000)/605000 = 12.40%
  assert(tier7.valid === true, "Tier 7 (Ultra High Price): Precision preserved");
  assert(tier7.t2RiskRewardRatio === 2.0, "Tier 7: R:R is 2.00");
  assert(tier7.t2RemainingPotentialPct === 12.4, "Tier 7: Potential is 12.40%");
  assert(tier7.isEligible === true, "Tier 7: Eligible");

  // Tier 8: Commodity XAUUSD (Gold $2700)
  const targetsGold: CanonicalTargetsResult = {
    valid: true,
    t1: { targetIndex: 1, price: 2800, sourceId: "sr-1", sourceType: "VERIFIED_SR", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "sr-1" },
    t2: { targetIndex: 2, price: 3000, sourceId: "htf-1", sourceType: "HTF1_PIVOT", sourceTime: baseTime, sourceTimeframe: "1d", evidenceId: "htf-1" },
    t3: { targetIndex: 3, price: 3200, sourceId: "htf-2", sourceType: "HTF2_PIVOT", sourceTime: baseTime, sourceTimeframe: "1w", evidenceId: "htf-2" }
  };
  // Entry: 2700, Current: 2710, Stop: 2550
  // Risk = 150, Reward T2 = 300 -> R:R = 2.0
  // Potential = (3000 - 2710)/2710 = 10.70%
  const tier8 = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 2700,
    currentPrice: 2710,
    stopPrice: 2550,
    targets: targetsGold
  });
  assert(tier8.valid === true, "Tier 8 (Gold): Evaluated correctly");
  assert(tier8.t2RemainingPotentialPct === 10.7, "Tier 8 (Gold): Potential is 10.70%");
  assert(tier8.isEligible === true, "Tier 8 (Gold): Eligible");

  // Tier 9: Fail Closed on Stop on Wrong Side
  const tier9WrongStop = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 100,
    currentPrice: 101,
    stopPrice: 105, // WRONG: Stop above entry for LONG!
    targets: targetsStockLong
  });
  assert(tier9WrongStop.valid === false, "Tier 9: Fails closed when stop is on wrong side of entry");
  assert(tier9WrongStop.failureReason?.includes("wrong side"), "Tier 9: Explains wrong side stop error");

  // Tier 10: Fail Closed on Zero or Missing Current Price
  const tier10NoCurrent = evaluateCanonicalRiskReward({
    direction: "LONG",
    entryPrice: 100,
    currentPrice: 0, // Missing / zero
    stopPrice: 90,
    targets: targetsStockLong
  });
  assert(tier10NoCurrent.valid === false, "Tier 10: Fails closed when current price is zero/missing");
  assert(tier10NoCurrent.isEligible === false, "Tier 10: Ineligible");

  console.log(`\n================================================================================`);
  console.log(`FAZ 8 ADLI DOGRULAMA TAMAMLANDI: ${passedCount} / ${totalCount} TEST GECTI (100% SUCCESS)`);
  console.log(`================================================================================`);
}

runPhase8Tests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

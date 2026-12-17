process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  getSignalsStore,
  saveSignals,
  clearAllSignalsAndEvents,
  getEventHistory,
  getEventsBySignalId,
  saveRejectedOrNearMissSignal,
  getRejectedSignalsStore
} from "../server/signal-db";
import {
  curateOpportunitiesDualLayer,
  calculateCompositeScore,
  isValidCuratableOpportunity
} from "../server/agents/curator-engine";
import {
  determineCapitalAllocation,
  rebalanceLivePortfolio
} from "../server/agents/portfolio-manager";
import { setCachedMacro } from "../server/market-data";
import {
  CanonicalCandidateOpportunity
} from "../server/geometry/types";
import { canonicalOpportunityToSignalOpportunity } from "../server/geometry/canonical-scan-pipeline";
import { SignalOpportunity } from "../server/types";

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

async function runPhase11Tests() {
  console.log("=".repeat(80));
  console.log("FAZ 11 ADLİ DOĞRULAMA: YAYIN KATMANI (SİNYAL YAŞAM DÖNGÜSÜ, KOKPİT, TELEGRAM, PORTFÖY)");
  console.log("=".repeat(80));

  await clearAllSignalsAndEvents();

  // =========================================================================
  // TEST SUITE 1: Candidate Numerical Consistency Across Layers
  // =========================================================================
  console.log("\n--- TEST SUITE 1: Candidate Numerical Consistency Across Layers ---");

  const canonicalOpp: CanonicalCandidateOpportunity = {
    candidateId: "sig-BTCUSDT-UP-1710000000000",
    symbol: "BTCUSDT",
    name: "Bitcoin",
    timeframe: "4h",
    direction: "LONG",
    entryPrice: 62000,
    currentPrice: 62200,
    stopPrice: 60500,
    t1Price: 65000,
    t2Price: 68000,
    t3Price: 72000,
    overallScore: 88,
    t2RemainingPotentialPct: 9.32, // (68000-62200)/62200*100 = 9.32%
    t2RiskRewardRatio: 4.0,       // |68000-62000| / |62000-60500| = 6000 / 1500 = 4.0
    mtfApproved: true,
    isCounterTrend: false,
    m15Confirmed: true,
    scoreEvidences: { testScore: 88 },
    stopResult: { valid: true, stopPrice: 60500, sourceType: "CONFIRMED_OPPOSING_PIVOT" } as any,
    targetsResult: {
      valid: true,
      t1: { price: 65000, sourceId: "piv-1", sourceType: "CURRENT_TF_PIVOT", sourceTime: 1710000000000, sourceTimeframe: "4h", evidenceId: "ev-1" },
      t2: { price: 68000, sourceId: "piv-2", sourceType: "HTF1_PIVOT", sourceTime: 1710000000000, sourceTimeframe: "1d", evidenceId: "ev-2" },
      t3: { price: 72000, sourceId: "piv-3", sourceType: "HTF2_PIVOT", sourceTime: 1710000000000, sourceTimeframe: "1w", evidenceId: "ev-3" }
    } as any,
    mtfResult: { candidateEventId: "ev-btc-1", nativeTimeframe: "4h", candidateDirection: "UP", isHardRejected: false, isCounterTrend: false, alignedHigherTfCount: 2, opposingHigherTfCount: 0 } as any,
    createdAt: 1710000000000
  };

  const signalOpp = canonicalOpportunityToSignalOpportunity(canonicalOpp, "crypto");

  assert(signalOpp.id === "sig-BTCUSDT-UP-1710000000000", "Signal ID strictly matches canonical candidate ID");
  assert(signalOpp.symbol === "BTCUSDT", "Symbol matches canonical symbol");
  assert(signalOpp.direction === "LONG", "Direction matches canonical direction");
  assert(signalOpp.initialPrice === 62000, "Initial entry price strictly preserved (62000)");
  assert(signalOpp.currentPrice === 62200, "Current price strictly preserved (62200)");
  assert(signalOpp.invalidationLevel === 60500, "Invalidation level matches canonical stop (60500)");
  assert(signalOpp.targets.t1.price === 65000, "Target T1 matches canonical (65000)");
  assert(signalOpp.targets.t2.price === 68000, "Target T2 matches canonical (68000)");
  assert(signalOpp.targets.t3.price === 72000, "Target T3 matches canonical (72000)");
  assert(signalOpp.overallScore === 88, "Score matches canonical score (88)");
  assert(signalOpp.primaryTimeframe === "4h", "Timeframe matches canonical TF (4h)");
  assert(signalOpp.riskRewardRatio === 4.0, "R:R matches canonical T2 R:R (4.0)");

  // Persist and check database retrieval consistency
  await saveSignals([signalOpp]);
  const storedSignals = getSignalsStore();
  const retrieved = storedSignals.find(s => s.id === signalOpp.id);

  assert(retrieved !== undefined, "Signal successfully retrieved from persistent store");
  assert(retrieved?.initialPrice === 62000, "Retrieved initial entry price is identical (62000)");
  assert(retrieved?.invalidationLevel === 60500, "Retrieved invalidation level is identical (60500)");
  assert(retrieved?.targets.t2.price === 68000, "Retrieved T2 price is identical (68000)");
  assert(retrieved?.overallScore === 88, "Retrieved overall score is identical (88)");

  // =========================================================================
  // TEST SUITE 2: Strict Event Idempotency & Deduplication
  // =========================================================================
  console.log("\n--- TEST SUITE 2: Strict Event Idempotency & Deduplication ---");

  const initialEventCount = getEventHistory().filter(e => e.signalId === signalOpp.id && e.type === "SIGNAL_GENERATED").length;
  assert(initialEventCount === 1, "Initial save produced exactly 1 SIGNAL_GENERATED event");

  // Re-save identical signal
  await saveSignals([signalOpp]);
  const secondaryEventCount = getEventHistory().filter(e => e.signalId === signalOpp.id && e.type === "SIGNAL_GENERATED").length;
  assert(secondaryEventCount === 1, "Idempotency: Re-saving identical signal does NOT duplicate SIGNAL_GENERATED event");

  const duplicateCards = getSignalsStore().filter(s => s.symbol === "BTCUSDT" && s.status === "PENDING");
  assert(duplicateCards.length === 1, "Zero duplicate cards created for same symbol/event");

  // =========================================================================
  // TEST SUITE 3: Reversal Lifecycle & Exclusive Active Position
  // =========================================================================
  console.log("\n--- TEST SUITE 3: Reversal Lifecycle & Exclusive Active Position ---");

  // Create a genuine opposing SHORT signal on BTCUSDT
  const opposingShort: SignalOpportunity = {
    ...signalOpp,
    id: "sig-BTCUSDT-DOWN-1710003600000",
    direction: "SHORT",
    initialPrice: 62100,
    currentPrice: 62100,
    entryZone: { min: 62000, max: 62200, currentPrice: 62100, entryType: "MARKET_PRICE" },
    invalidationLevel: 63500,
    targets: {
      t1: { price: 60000, percentage: 3.38, rr: 1.5, allocation: 30 },
      t2: { price: 58000, percentage: 6.6, rr: 2.9, allocation: 40 },
      t3: { price: 55000, percentage: 11.4, rr: 5.0, allocation: 30 }
    },
    overallScore: 90,
    createdAt: 1710003600000,
    status: "PENDING"
  };

  await saveSignals([opposingShort]);

  const afterReversalStore = getSignalsStore();
  const previousLong = afterReversalStore.find(s => s.id === signalOpp.id);
  const newShort = afterReversalStore.find(s => s.id === opposingShort.id);

  assert(previousLong !== undefined, "Previous LONG signal exists in ledger history");
  assert(previousLong?.status === "CLOSED_BY_REVERSAL", "Previous LONG was closed with CLOSED_BY_REVERSAL");
  assert(previousLong?.closedAt !== undefined, "Previous LONG has closedAt timestamp recorded");
  assert(previousLong?.exitPrice === 62100, "Previous LONG exitPrice set to reversal market price (62100)");

  assert(newShort !== undefined, "New SHORT signal successfully opened");
  assert(newShort?.status === "PENDING", "New SHORT status is active/pending");

  // Verify that LONG and SHORT are NEVER active simultaneously
  const activeBtcCount = afterReversalStore.filter(s => s.symbol === "BTCUSDT" && ["ACTIVE", "PENDING", "HIT_T1", "HIT_T2"].includes(s.status)).length;
  assert(activeBtcCount === 1, "Strict Invariant: Exactly 1 active signal exists for BTCUSDT (Never simultaneous active LONG and SHORT)");

  // Re-save opposing short to verify reversal idempotency
  await saveSignals([opposingShort]);
  const reversalEvents = getEventHistory().filter(e => e.signalId === signalOpp.id && e.type === "CLOSED_BY_REVERSAL");
  assert(reversalEvents.length === 1, "Idempotency: Re-saving opposing signal does not duplicate CLOSED_BY_REVERSAL events");

  // =========================================================================
  // TEST SUITE 4: Same-Direction Upgrade & Historical Archive
  // =========================================================================
  console.log("\n--- TEST SUITE 4: Same-Direction Upgrade & Historical Archive ---");

  // Setup an active LONG on ETHUSDT
  const ethInitial: SignalOpportunity = {
    ...signalOpp,
    id: "sig-ETHUSDT-UP-1710000000000",
    symbol: "ETHUSDT",
    name: "Ethereum",
    direction: "LONG",
    initialPrice: 3100,
    currentPrice: 3120,
    entryZone: { min: 3080, max: 3120, currentPrice: 3120, entryType: "MARKET_PRICE" },
    invalidationLevel: 3000,
    targets: {
      t1: { price: 3300, percentage: 6.45, rr: 2.0, allocation: 30 },
      t2: { price: 3500, percentage: 12.9, rr: 4.0, allocation: 40 },
      t3: { price: 3800, percentage: 22.5, rr: 7.0, allocation: 30 }
    },
    overallScore: 76,
    riskRewardRatio: 4.0,
    primaryTimeframe: "4h",
    createdAt: 1710000000000,
    status: "PENDING"
  };

  await saveSignals([ethInitial]);

  // Construct upgraded confirmation with higher score and tighter stop
  const ethUpgraded: SignalOpportunity = {
    ...ethInitial,
    id: "sig-ETHUSDT-UP-1710007200000", // New event ID
    overallScore: 91,                    // Higher score
    invalidationLevel: 3060,            // Tighter stop (meaningful delta > 0.5%)
    entryZone: { min: 3100, max: 3130, currentPrice: 3125, entryType: "MARKET_PRICE" },
    targets: {
      t1: { price: 3350, percentage: 8.0, rr: 2.5, allocation: 30 },
      t2: { price: 3600, percentage: 16.0, rr: 5.0, allocation: 40 },
      t3: { price: 4000, percentage: 29.0, rr: 9.0, allocation: 30 }
    },
    t2RemainingPotentialPct: 15.2,
    t2RiskRewardRatio: 5.0
  };

  await saveSignals([ethUpgraded]);

  const ethSignals = getSignalsStore().filter(s => s.symbol === "ETHUSDT" && ["ACTIVE", "PENDING"].includes(s.status));
  assert(ethSignals.length === 1, "Exactly 1 card maintained for ETHUSDT after upgrade");

  const currentEth = ethSignals[0];
  assert(currentEth.initialPrice === 3100, "Original initial entry price strictly preserved (3100)");
  assert(currentEth.createdAt === 1710000000000, "Original creation timestamp strictly preserved");
  assert(currentEth.invalidationLevel === 3060, "Invalidation level updated to new level (3060)");
  assert(currentEth.overallScore === 91, "Score updated to new score (91)");
  assert(currentEth.previousValues !== undefined, "previousValues archive successfully created");
  assert(currentEth.previousValues?.invalidationLevel === 3000, "previousValues holds previous invalidationLevel (3000)");
  assert(currentEth.previousValues?.overallScore === 76, "previousValues holds previous overallScore (76)");

  const upgradeEvents = getEventHistory().filter(e => e.signalId === ethInitial.id && e.type === "UPGRADED");
  assert(upgradeEvents.length === 1, "Exactly 1 UPGRADED event recorded in event-sourced ledger");

  // Re-saving the upgrade must be idempotent
  await saveSignals([ethUpgraded]);
  const upgradeEventsAfterRerun = getEventHistory().filter(e => e.signalId === ethInitial.id && e.type === "UPGRADED");
  assert(upgradeEventsAfterRerun.length === 1, "Idempotency: Re-saving upgrade does NOT duplicate UPGRADED events");

  // =========================================================================
  // TEST SUITE 5: Rejection / Near-Miss Strict Isolation
  // =========================================================================
  console.log("\n--- TEST SUITE 5: Rejection / Near-Miss Strict Isolation ---");

  await saveRejectedOrNearMissSignal(
    "SOLUSDT",
    "LONG",
    "LOW_POTENTIAL_RETURN",
    "T2 Kalan potansiyel %7.4 < %10 asgari eşik",
    { score: 62, t2Pct: 7.4 }
  );

  const activeStoreSignals = getSignalsStore();
  const solInSignals = activeStoreSignals.find(s => s.symbol === "SOLUSDT");
  assert(solInSignals === undefined, "Rejected asset SOLUSDT is NEVER present in getSignalsStore()");

  const rejectedStore = getRejectedSignalsStore();
  const solInRejected = rejectedStore.find(r => r.symbol === "SOLUSDT");
  assert(solInRejected !== undefined, "Rejected record cleanly exists in getRejectedSignalsStore()");
  assert(solInRejected?.stageDropped === "LOW_POTENTIAL_RETURN", "Stage dropped accurately recorded");
  assert(solInRejected?.isNearMiss === true, "Near-miss flag correctly classified");

  // =========================================================================
  // TEST SUITE 6: Curator Integrity & Zero Fallback Defaults
  // =========================================================================
  console.log("\n--- TEST SUITE 6: Curator Integrity & Zero Fallback Defaults ---");

  // Test authentic opportunity
  const validOpportunity: SignalOpportunity = {
    ...ethInitial,
    id: "sig-VALID-CURATOR-01",
    symbol: "NVDA",
    overallScore: 82,
    primaryTimeframe: "4h",
    currentPrice: 120,
    invalidationLevel: 110,
    targets: {
      t1: { price: 130, percentage: 8.3, rr: 1.0, allocation: 30 },
      t2: { price: 140, percentage: 16.6, rr: 2.0, allocation: 40 },
      t3: { price: 155, percentage: 29.1, rr: 3.5, allocation: 30 }
    },
    riskRewardRatio: 2.0,
    t2RemainingPotentialPct: 16.6
  };

  assert(isValidCuratableOpportunity(validOpportunity) === true, "Valid canonical opportunity passes curator integrity check");

  const compScore = calculateCompositeScore(validOpportunity);
  // (82 * 0.40) + (2.0 * 10 * 0.35) + (16.6 * 0.25) = 32.8 + 7.0 + 4.15 = 43.95
  assert(compScore > 0, `Composite score deterministically calculated: ${compScore}`);

  // Test candidate missing score (< 50)
  const lowScoreOp = { ...validOpportunity, overallScore: 45 };
  assert(isValidCuratableOpportunity(lowScoreOp) === false, "Candidate with score 45 (< 50) is strictly rejected by curator");

  // Test candidate missing R:R (< 1.5)
  const lowRROp = {
    ...validOpportunity,
    targets: {
      ...validOpportunity.targets,
      t2: { ...validOpportunity.targets.t2, rr: 1.2 }
    },
    riskRewardRatio: 1.2
  };
  assert(isValidCuratableOpportunity(lowRROp) === false, "Candidate with T2 R:R 1.2 (< 1.5) is strictly rejected by curator");

  // Test candidate missing primaryTimeframe
  const missingTfOp = { ...validOpportunity, primaryTimeframe: undefined as any };
  assert(isValidCuratableOpportunity(missingTfOp) === false, "Candidate missing timeframe is strictly rejected by curator");

  // Verify calculateCompositeScore throws instead of fabricating 2.0 or 50 default
  let caughtIntegrityError = false;
  try {
    calculateCompositeScore(lowRROp);
  } catch (err: any) {
    if (err.message.includes("uygun bir fırsat değildir")) {
      caughtIntegrityError = true;
    }
  }
  assert(caughtIntegrityError, "Curator throws error when asked to score invalid candidate (zero fake default tolerance)");

  // Curation dual layer test: only valid opportunity is curated
  const curationResult = curateOpportunitiesDualLayer([validOpportunity, lowScoreOp, lowRROp]);
  assert(curationResult.curatedList.some(c => c.symbol === "NVDA"), "Valid candidate NVDA curated");
  assert(!curationResult.curatedList.some(c => c.overallScore === 45), "Ineligible low score candidate excluded from curated list");

  // =========================================================================
  // TEST SUITE 7: Portfolio Allocation & Capital Safety (Anti-Fake $10,000)
  // =========================================================================
  console.log("\n--- TEST SUITE 7: Portfolio Allocation & Capital Safety (Anti-Fake $10,000) ---");

  setCachedMacro({
    timestamp: Date.now(),
    dxy: { value: 103.5, change24h: 0.1, trend: "RANGE", source: "Official Index" },
    usdtD: { value: 6.5, change24h: -0.1, trend: "RANGE", source: "Binance" },
    btcD: { value: 55.0, change24h: 0.2, trend: "BULLISH", source: "Binance" },
    vix: { value: 16.0, change24h: -0.8, status: "NORMAL", source: "CBOE" },
    us10y: { value: 4.20, change24h: 0.02, trend: "STABLE", source: "Treasury" },
    lastUpdatedIso: new Date().toISOString(),
    summaryEvaluation: "Stabil makro ortamı."
  });

  // 1. Without accountCapital: Pure percentage-based sizing
  const purePercentReport = await determineCapitalAllocation([validOpportunity], []);
  assert(purePercentReport !== null, "Capital allocation report generated");
  assert(purePercentReport.accountCapital === undefined, "accountCapital is undefined when source is unknown");

  const actionWithoutCapital = purePercentReport.rebalanceActions.find(a => a.symbol === "NVDA");
  assert(actionWithoutCapital !== undefined, "Rebalance action generated for NVDA");
  assert(actionWithoutCapital?.notionalAllocationPercent !== undefined && actionWithoutCapital.notionalAllocationPercent > 0, "notionalAllocationPercent is positive");
  assert(actionWithoutCapital?.riskAmountPercent !== undefined && actionWithoutCapital.riskAmountPercent > 0, "riskAmountPercent is positive");
  assert(actionWithoutCapital?.allocatedAmountDollars === undefined, "allocatedAmountDollars is STRICTLY undefined when capital is unknown (Zero fake $10,000)");

  // 2. With authentic accountCapital (e.g. $50,000)
  const reportWithCapital = await determineCapitalAllocation([validOpportunity], [], 50000);
  assert(reportWithCapital.accountCapital === 50000, "accountCapital is recorded as 50000");

  const actionWithCapital = reportWithCapital.rebalanceActions.find(a => a.symbol === "NVDA");
  assert(actionWithCapital?.allocatedAmountDollars !== undefined, "allocatedAmountDollars is present with authentic capital");
  const expectedDollars = +(actionWithCapital!.notionalAllocationPercent * 50000 / 100).toFixed(2);
  assert(
    Math.abs(actionWithCapital!.allocatedAmountDollars! - expectedDollars) < 0.1,
    `allocatedAmountDollars accurately calculated ($${actionWithCapital!.allocatedAmountDollars} ≈ $${expectedDollars})`
  );

  console.log("=".repeat(80));
  console.log(`FAZ 11 ADLİ DOĞRULAMA TAMAMLANDI: ${passCount} / ${passCount + failCount} TEST GEÇTİ (${((passCount / (passCount + failCount)) * 100).toFixed(1)}% SUCCESS)`);
  console.log("=".repeat(80));

  if (failCount > 0) {
    process.exit(1);
  }
}

runPhase11Tests().catch(err => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});

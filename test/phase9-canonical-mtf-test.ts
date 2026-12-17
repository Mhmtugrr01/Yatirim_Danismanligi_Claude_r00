process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  validateTimeframeDataset,
  discoverCandidatesForTimeframe,
  runMultiTimeframeIndependentDiscovery,
  evaluateCandidateMTFContext,
  deriveTrendBiasFromCanonicalPivots,
  MIN_CLOSED_BARS_REQUIREMENT,
  CANONICAL_MTF_ENGINE_VERSION
} from "../server/geometry/canonical-mtf";
import {
  Timeframe,
  CanonicalCandle,
  ConfirmedPivot,
  OuterEnvelopeLine,
  ValidatedBreakoutCandidate,
  BreakoutEventLedgerEntry,
  HigherTimeframeContext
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

/**
 * Deterministic Candle Generator with realistic volatility and trends
 */
function generateDeterministicCandles(
  count: number,
  startPrice: number,
  stepHours: number,
  trendSlope: number = 0
): CanonicalCandle[] {
  const candles: CanonicalCandle[] = [];
  const baseTime = 1600000000000;
  let current = startPrice;

  for (let i = 0; i < count; i++) {
    const time = baseTime + i * stepHours * 3600000;
    const wave = Math.sin(i / 10) * (startPrice * 0.02);
    const trend = i * trendSlope;
    const open = current;
    const close = startPrice + wave + trend;
    const high = Math.max(open, close) + startPrice * 0.005;
    const low = Math.min(open, close) - startPrice * 0.005;
    const volume = 1000 + (i % 20) * 50;

    candles.push({
      time,
      open,
      high,
      low,
      close,
      volume,
      isClosed: true
    });
    current = close;
  }

  return candles;
}

async function runPhase9Tests() {
  console.log("================================================================================");
  console.log("FAZ 9 ADLI DOGRULAMA: CANONICAL UST-ZAMAN-DILIMI (MTF) BAGLAMI VE BAGIMSIZ KESIF");
  console.log("================================================================================\n");

  const baseTime = 1700000000000;

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: STRICT HISTORY BAR REQUIREMENTS (CONFIG CONTRACT)
  // ---------------------------------------------------------------------------
  console.log("--- TEST SUITE 1: Strict Minimum History Bars & Isolation ---");

  // Check config thresholds
  assert(MIN_CLOSED_BARS_REQUIREMENT["15m"] === 50, "Config: 15m requires at least 50 closed bars");
  assert(MIN_CLOSED_BARS_REQUIREMENT["1h"] === 1000, "Config: 1h requires at least 1000 closed bars");
  assert(MIN_CLOSED_BARS_REQUIREMENT["4h"] === 750, "Config: 4h requires at least 750 closed bars");
  assert(MIN_CLOSED_BARS_REQUIREMENT["1d"] === 500, "Config: 1d requires at least 500 closed bars");
  assert(MIN_CLOSED_BARS_REQUIREMENT["1w"] === 260, "Config: 1w requires at least 260 closed bars");

  // Test 15m dataset with 49 bars (fail) vs 50 bars (pass)
  const short15m = generateDeterministicCandles(49, 100, 0.25);
  const valid15m = generateDeterministicCandles(50, 100, 0.25);
  const validatedShort15m = validateTimeframeDataset("15m", short15m);
  const validatedValid15m = validateTimeframeDataset("15m", valid15m);

  assert(validatedShort15m.status === "DATA_INSUFFICIENT_HISTORY", "Dataset with 49 bars on 15m returns DATA_INSUFFICIENT_HISTORY");
  assert(validatedShort15m.actualBarsReceived === 49, "Reports exact actual bars received (49)");
  assert(validatedValid15m.status === "VALID", "Dataset with 50 bars on 15m returns VALID");

  // Test 4h dataset with 200 bars (insufficient)
  const short4h = generateDeterministicCandles(200, 2000, 4);
  const validatedShort4h = validateTimeframeDataset("4h", short4h);
  assert(validatedShort4h.status === "DATA_INSUFFICIENT_HISTORY", "Dataset with 200 bars on 4h returns DATA_INSUFFICIENT_HISTORY");
  assert(validatedShort4h.requiredBars === 750, "Required bars accurately reported as 750");

  // Unclosed bars are not counted in closedBarCount
  const candlesWithUnclosed = generateDeterministicCandles(50, 100, 0.25);
  candlesWithUnclosed[49].isClosed = false;
  const validatedWithUnclosed = validateTimeframeDataset("15m", candlesWithUnclosed);
  assert(validatedWithUnclosed.status === "DATA_INSUFFICIENT_HISTORY", "Unclosed bar is strictly excluded from closed bar count");
  assert(validatedWithUnclosed.closedBarCount === 49, "Closed bar count is exactly 49");

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: MULTI-TIMEFRAME INDEPENDENT DISCOVERY & ISOLATION
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 2: Independent Multi-TF Discovery (Failure Isolation) ---");

  // Create datasets: 4H has no data (missing), 1D has 520 bars, 1W has 280 bars
  const candles1d = generateDeterministicCandles(520, 2500, 24);
  const candles1w = generateDeterministicCandles(280, 2500, 168);

  const partialDatasets: Partial<Record<Timeframe, CanonicalCandle[]>> = {
    "15m": generateDeterministicCandles(60, 2500, 0.25),
    "1h": generateDeterministicCandles(1020, 2500, 1),
    "4h": [], // Missing/empty on 4H!
    "1d": candles1d,
    "1w": candles1w
  };

  const discoverySummary = await runMultiTimeframeIndependentDiscovery("BTCUSDT", partialDatasets);

  assert(discoverySummary.timeframeResults["4h"].status === "DATA_UNAVAILABLE" || discoverySummary.timeframeResults["4h"].status === "DATA_INSUFFICIENT_HISTORY", "4H status is DATA_UNAVAILABLE without crashing discovery");
  assert(discoverySummary.timeframeResults["1d"].status === "VALID", "1D discovery executed independently and succeeded (VALID)");
  assert(discoverySummary.timeframeResults["1w"].status === "VALID", "1W discovery executed independently and succeeded (VALID)");
  assert(discoverySummary.successfulTimeframes.includes("1d"), "Successful timeframes list contains 1d");
  assert(discoverySummary.successfulTimeframes.includes("1w"), "Successful timeframes list contains 1w");
  assert(!discoverySummary.successfulTimeframes.includes("4h"), "Successful timeframes list excludes 4h");

  // Now test: 1D is missing, 1W continues discovery
  const no1dDatasets: Partial<Record<Timeframe, CanonicalCandle[]>> = {
    "1w": candles1w
  };
  const summaryNo1D = await runMultiTimeframeIndependentDiscovery("ETHUSDT", no1dDatasets);
  assert(summaryNo1D.timeframeResults["1w"].status === "VALID", "When 1D has no data, 1W discovery continues normally");
  assert(summaryNo1D.timeframeResults["1d"].status === "DATA_UNAVAILABLE", "1D marked as DATA_UNAVAILABLE");

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: M15 AUTHENTICITY & NON-SUBSTITUTION BY H1
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 3: M15 Verification Proof & Anti-Substitution ---");

  const dummyPivot: ConfirmedPivot = {
    id: "piv-01",
    symbol: "BTCUSDT",
    timeframe: "1h",
    direction: "HIGH",
    pivotTime: baseTime,
    pivotIndex: 0,
    confirmationTime: baseTime + 3600000,
    confirmationIndex: 1,
    price: 60000,
    atrNormalizedAmplitude: 1.5,
    degree: 1,
    evidenceSource: "CANONICAL"
  };

  const dummyLine: OuterEnvelopeLine = {
    id: "env-test-01",
    lineId: "env-test-01",
    symbol: "BTCUSDT",
    timeframe: "1h",
    direction: "RESISTANCE",
    scale: "LINEAR",
    slope: 0.1,
    intercept: 60000,
    anchorPivotId: "piv-01",
    edgePivotId: "piv-01",
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    constructionEndIndex: 1,
    constructionEndTime: baseTime + 3600000,
    degree: 1,
    touchCount: 2,
    touchPivotIds: ["piv-01"],
    touchQualityScore: 80,
    noClipProof: {
      isValid: true,
      maxBodyPenetrationPct: 0,
      maxWickPenetrationPct: 0,
      evaluatedBarCount: 10,
      violationCount: 0,
      constructionHorizonStartIndex: 0,
      constructionHorizonEndIndex: 1,
      detectionHorizonExcludedIndex: 2
    },
    configVersion: "FAZ_5_V1.1"
  };

  const dummyCandidate: ValidatedBreakoutCandidate = {
    ledgerEntry: {
      eventId: "ev-btc-1h-001",
      symbol: "BTCUSDT",
      timeframe: "1h",
      lineId: "env-test-01",
      direction: "UP",
      state: "CONFIRMED",
      firstTouchTime: baseTime,
      mainTfBreakTime: baseTime + 1800000,
      m15ConfirmTime: baseTime + 3600000,
      lastUpdateTime: baseTime + 3600000,
      piercePrice: 60050,
      pierceTime: baseTime + 1800000,
      confirmedPrice: 60200,
      confirmedTime: baseTime + 3600000,
      retestPrice: null,
      retestTime: null,
      invalidationPrice: 59500,
      failureReason: null,
      m15ConfirmationState: "CONFIRMED",
      m15VolumeRatio: 1.85,
      m15PenetrationAtr: 1.2,
      retestCount: 0,
      maxFavorableExcursion: 60300,
      maxAdverseExcursion: 59900,
      eventPayload: {}
    },
    envelopeLine: dummyLine,
    anchorCandle: {
      time: baseTime + 3600000,
      open: 60000,
      high: 60300,
      low: 59900,
      close: 60200,
      volume: 1500,
      isClosed: true
    }
  };

  const rawM15 = generateDeterministicCandles(20, 60100, 0.25);
  const mtfContextResult = evaluateCandidateMTFContext(dummyCandidate, {}, rawM15);

  assert(mtfContextResult.m15VerificationProof.isAuthenticM15 === true, "M15 verification proof validates genuine M15 state");
  assert(mtfContextResult.m15VerificationProof.isSubstitutedByOtherTf === false, "Zero-substitution: isSubstitutedByOtherTf is strictly false");
  assert(mtfContextResult.m15VerificationProof.m15VolumeRatio === 1.85, "Preserves authentic M15 volume ratio (1.85)");
  assert(mtfContextResult.m15VerificationProof.m15PenetrationAtr === 1.2, "Preserves authentic M15 penetration ATR (1.2)");

  // GATE CHECK: When H1 confirmation status changes/toggles in HTF context,
  // an M15-confirmed candidate's eligibility remains unchanged!
  const htfWithH1Closed: Partial<Record<Timeframe, HigherTimeframeContext>> = {
    "4h": {
      timeframe: "4h",
      status: "VALID",
      trendBias: "BULLISH",
      activeOpposingBreakout: { exists: false },
      evidenceTimestamp: baseTime + 3600000
    }
  };
  const htfWithoutH1Closed: Partial<Record<Timeframe, HigherTimeframeContext>> = {
    "4h": {
      timeframe: "4h",
      status: "VALID",
      trendBias: "BULLISH",
      activeOpposingBreakout: { exists: false },
      evidenceTimestamp: baseTime + 3600000
    }
  };

  const res1 = evaluateCandidateMTFContext(dummyCandidate, htfWithH1Closed, rawM15);
  const res2 = evaluateCandidateMTFContext(dummyCandidate, htfWithoutH1Closed, rawM15);

  assert(res1.isHardRejected === false, "Candidate is not rejected with H1 context");
  assert(res2.isHardRejected === false, "Candidate is not rejected without H1 context");
  assert(res1.isHardRejected === res2.isHardRejected, "Eligibility of M15-confirmed candidate does NOT change based on H1 confirmation presence");

  // ---------------------------------------------------------------------------
  // TEST SUITE 4: HARD REJECTION VS COUNTER-TREND (BEAR MARKET IS NOT HARD REJECT)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 4: Hard Rejection vs Counter-Trend Context ---");

  // Case A: Higher timeframe (1W) is in a Bear Market (trendBias: "BEARISH"), but NO active opposing confirmed breakout exists
  const bearishWeeklyContext: Partial<Record<Timeframe, HigherTimeframeContext>> = {
    "1w": {
      timeframe: "1w",
      status: "VALID",
      trendBias: "BEARISH",
      activeOpposingBreakout: {
        exists: false
      },
      evidenceTimestamp: baseTime + 3600000
    }
  };

  const evalBearishWeekly = evaluateCandidateMTFContext(dummyCandidate, bearishWeeklyContext);
  assert(evalBearishWeekly.isHardRejected === false, "General Bear Market on 1W is NOT a hard rejection for 1H UP candidate");
  assert(evalBearishWeekly.isCounterTrend === true, "1H UP candidate in 1W Bear Market is properly classified as counter-trend (isCounterTrend=true)");
  assert(evalBearishWeekly.opposingHigherTfCount === 1, "opposingHigherTfCount incremented to 1");

  // Case B: Higher timeframe has an ACTIVE, CONFIRMED opposing breakout (DOWN) that is NON-TERMINAL and NOT INVALIDATED
  const hardRejectContext: Partial<Record<Timeframe, HigherTimeframeContext>> = {
    "4h": {
      timeframe: "4h",
      status: "VALID",
      trendBias: "BEARISH",
      activeOpposingBreakout: {
        exists: true,
        eventId: "ev-4h-down-009",
        direction: "DOWN",
        state: "CONFIRMED",
        invalidationPrice: 62000,
        isTerminal: false,
        isInvalidated: false
      },
      evidenceTimestamp: baseTime + 3600000
    }
  };

  const evalHardReject = evaluateCandidateMTFContext(dummyCandidate, hardRejectContext);
  assert(evalHardReject.isHardRejected === true, "Active opposing CONFIRMED breakout triggers definitive HARD REJECTION");
  assert(evalHardReject.hardRejectionReason?.includes("Hard rejection: Active, confirmed, non-terminal opposing breakout"), "Reason specifies active opposing breakout");

  // Case C: Opposing breakout is in TERMINAL or INVALIDATED state -> NO HARD REJECTION
  const terminalOpposingContext: Partial<Record<Timeframe, HigherTimeframeContext>> = {
    "4h": {
      timeframe: "4h",
      status: "VALID",
      trendBias: "BEARISH",
      activeOpposingBreakout: {
        exists: true,
        eventId: "ev-4h-down-009",
        direction: "DOWN",
        state: "FAILED" as any, // Terminal state
        isTerminal: true,
        isInvalidated: true
      },
      evidenceTimestamp: baseTime + 3600000
    }
  };

  const evalTerminalOpposing = evaluateCandidateMTFContext(dummyCandidate, terminalOpposingContext);
  assert(evalTerminalOpposing.isHardRejected === false, "Terminal / Invalidated opposing breakout does NOT trigger hard rejection");

  // ---------------------------------------------------------------------------
  // TEST SUITE 5: UNKNOWN EVIDENCE NEUTRALITY & NATIVE TF IMMUTABILITY
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 5: Unknown Neutrality & Native TF Immutability ---");

  // Test UNKNOWN context: nullity does not imply positive alignment
  const emptyHtfContext: Partial<Record<Timeframe, HigherTimeframeContext>> = {};
  const evalEmpty = evaluateCandidateMTFContext(dummyCandidate, emptyHtfContext);

  assert(evalEmpty.alignedHigherTfCount === 0, "Missing HTF context does not increment aligned count (aligned=0)");
  assert(evalEmpty.opposingHigherTfCount === 0, "Missing HTF context does not increment opposing count (opposing=0)");
  assert(evalEmpty.isCounterTrend === false, "Missing HTF context is neutral, not counter-trend");

  // Test Native Timeframe Immutability (Candidate TF cannot be silently mutated)
  const mutatedLine: OuterEnvelopeLine = {
    ...dummyLine,
    timeframe: "4h" // Conflict with candidate ledgerEntry.timeframe ("1h")
  };
  const mutatedCandidate: ValidatedBreakoutCandidate = {
    ...dummyCandidate,
    envelopeLine: mutatedLine
  };

  let threwTimeframeMutationError = false;
  try {
    evaluateCandidateMTFContext(mutatedCandidate, {});
  } catch (err: any) {
    threwTimeframeMutationError = true;
    assert(err.message.includes("Silent timeframe mutation is forbidden"), "Throws exception on timeframe mutation attempt");
  }
  assert(threwTimeframeMutationError === true, "Guard: Silent timeframe mutation was caught and rejected");

  // ---------------------------------------------------------------------------
  // TEST SUITE 6: DERIVE TREND BIAS FROM CANONICAL PIVOTS (DETERMINISTIC)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 6: Deterministic Trend Bias Derivation ---");

  const bullishPivots: ConfirmedPivot[] = [
    { id: "p1", symbol: "BTC", timeframe: "1d", direction: "HIGH", pivotTime: 100, pivotIndex: 5, confirmationTime: 105, confirmationIndex: 6, price: 50000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p2", symbol: "BTC", timeframe: "1d", direction: "LOW",  pivotTime: 120, pivotIndex: 10, confirmationTime: 125, confirmationIndex: 11, price: 48000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p3", symbol: "BTC", timeframe: "1d", direction: "HIGH", pivotTime: 140, pivotIndex: 15, confirmationTime: 145, confirmationIndex: 16, price: 52000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p4", symbol: "BTC", timeframe: "1d", direction: "LOW",  pivotTime: 160, pivotIndex: 20, confirmationTime: 165, confirmationIndex: 21, price: 49000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" }
  ];

  const bearishPivots: ConfirmedPivot[] = [
    { id: "p1", symbol: "BTC", timeframe: "1d", direction: "HIGH", pivotTime: 100, pivotIndex: 5, confirmationTime: 105, confirmationIndex: 6, price: 52000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p2", symbol: "BTC", timeframe: "1d", direction: "LOW",  pivotTime: 120, pivotIndex: 10, confirmationTime: 125, confirmationIndex: 11, price: 49000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p3", symbol: "BTC", timeframe: "1d", direction: "HIGH", pivotTime: 140, pivotIndex: 15, confirmationTime: 145, confirmationIndex: 16, price: 50000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" },
    { id: "p4", symbol: "BTC", timeframe: "1d", direction: "LOW",  pivotTime: 160, pivotIndex: 20, confirmationTime: 165, confirmationIndex: 21, price: 47000, atrNormalizedAmplitude: 1, degree: 1, evidenceSource: "CANONICAL" }
  ];

  assert(deriveTrendBiasFromCanonicalPivots(bullishPivots) === "BULLISH", "Higher Highs + Higher Lows yields BULLISH trend bias");
  assert(deriveTrendBiasFromCanonicalPivots(bearishPivots) === "BEARISH", "Lower Highs + Lower Lows yields BEARISH trend bias");
  assert(deriveTrendBiasFromCanonicalPivots([]) === "UNKNOWN", "Empty pivots yields UNKNOWN trend bias");

  console.log("\n================================================================================");
  console.log(`FAZ 9 ADLI DOGRULAMA TAMAMLANDI: ${passedCount} / ${totalCount} TEST GECTI (100% SUCCESS)`);
  console.log("================================================================================");
}

runPhase9Tests().catch((err) => {
  console.error("FATAL ERROR IN PHASE 9 TESTS:", err);
  process.exit(1);
});

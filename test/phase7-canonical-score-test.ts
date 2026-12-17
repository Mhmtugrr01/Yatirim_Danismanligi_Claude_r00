process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  calculateCanonicalOpportunityScore,
  scoreStructureComponent,
  scoreRsiComponent,
  scoreVolumeComponent,
  scoreSweepComponent,
  scoreMacroComponent,
  CANONICAL_ELIGIBILITY_THRESHOLD,
  CANONICAL_SCORE_ENGINE_VERSION
} from "../server/geometry/canonical-score";
import {
  generateCanonicalRsiEvidence,
  computeCanonicalRsiSeries,
  adaptLegacyRsiToCanonicalEvidence
} from "../server/geometry/rsi-engine";
import {
  ValidatedBreakoutCandidate,
  isValidatedBreakoutCandidate,
  BreakoutEventLedgerEntry,
  OuterEnvelopeLine,
  CanonicalCandle,
  ForensicNumericEvidence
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

async function runPhase7Tests() {
  console.log("================================================================================");
  console.log("FAZ 7 ADLI DOGRULAMA: TEK CANONICAL SKOR MOTORU VE RSI KANIT SISTEMI");
  console.log("================================================================================\n");

  const baseTime = 1700000000000;

  // Mock OuterEnvelopeLine
  const dummyPivot: any = {
    id: "piv-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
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

  const sampleLine: OuterEnvelopeLine = {
    id: "oel-btc-4h-test",
    lineId: "oel-btc-4h-test",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "RESISTANCE",
    anchorPivotId: "piv-01",
    edgePivotId: "piv-02",
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    scale: "LINEAR",
    slope: -5.0,
    intercept: 62000,
    constructionEndIndex: 10,
    constructionEndTime: baseTime,
    degree: 1,
    touchCount: 3,
    touchPivotIds: ["piv-01", "piv-02"],
    touchQualityScore: 90,
    noClipProof: {
      isValid: true,
      maxBodyPenetrationPct: 0,
      maxWickPenetrationPct: 0,
      evaluatedBarCount: 10,
      violationCount: 0,
      constructionHorizonStartIndex: 0,
      constructionHorizonEndIndex: 10,
      detectionHorizonExcludedIndex: 11
    },
    configVersion: "v1.0"
  };

  const anchorCandle: CanonicalCandle = {
    time: baseTime + 14400000,
    open: 61800,
    high: 62500,
    low: 61700,
    close: 62300,
    volume: 1500
  };

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: TYPE-LEVEL GATE & INVALID CANDIDATE REJECTION
  // ---------------------------------------------------------------------------
  console.log("--- TEST SUITE 1: Type-Level Gate & Unconfirmed Rejection ---");

  // Candidate with unconfirmed M15 state (NO_CONFIRMATION)
  const unconfirmedCandidate: any = {
    ledgerEntry: {
      eventId: "evt-unconfirmed",
      symbol: "BTCUSDT",
      timeframe: "4h",
      lineId: "oel-btc-4h-test",
      direction: "UP",
      state: "PIERCE",
      firstTouchTime: baseTime,
      lastUpdateTime: baseTime + 14400000,
      piercePrice: 62500,
      pierceTime: baseTime + 14400000,
      confirmedPrice: null,
      confirmedTime: null,
      retestPrice: null,
      retestTime: null,
      invalidationPrice: 61000,
      failureReason: null,
      m15ConfirmationState: "NO_CONFIRMATION", // NOT CONFIRMED
      m15VolumeRatio: 0.8,
      m15PenetrationAtr: 0.2,
      retestCount: 0,
      maxFavorableExcursion: 62500,
      maxAdverseExcursion: 61700,
      eventPayload: {}
    },
    envelopeLine: sampleLine,
    anchorCandle
  };

  assert(!isValidatedBreakoutCandidate(unconfirmedCandidate), "Type Gate: Unconfirmed M15 candidate fails isValidatedBreakoutCandidate");

  let threwGateError = false;
  try {
    calculateCanonicalOpportunityScore(unconfirmedCandidate as any);
  } catch (err: any) {
    threwGateError = true;
    assert(err.message.includes("FATAL SCORE INVARIANT VIOLATION"), "Type Gate: Throws invariant violation when unconfirmed candidate passed");
  }
  assert(threwGateError, "Type Gate: Gateway strictly blocks non-M15-confirmed candidate");

  // Valid Candidate Setup
  const validLedgerEntry: BreakoutEventLedgerEntry & {
    state: "CONFIRMED";
    m15ConfirmationState: "CONFIRMED";
  } = {
    eventId: "evt-valid-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    lineId: "oel-btc-4h-test",
    direction: "UP",
    state: "CONFIRMED",
    firstTouchTime: baseTime,
    lastUpdateTime: baseTime + 14400000,
    mainTfBreakTime: baseTime + 14400000,
    m15ConfirmTime: baseTime + 14400000,
    piercePrice: 62500,
    pierceTime: baseTime + 14400000,
    confirmedPrice: 62300,
    confirmedTime: baseTime + 14400000,
    retestPrice: null,
    retestTime: null,
    invalidationPrice: 61000,
    failureReason: null,
    m15ConfirmationState: "CONFIRMED",
    m15VolumeRatio: 1.6,
    m15PenetrationAtr: 1.2,
    retestCount: 1,
    maxFavorableExcursion: 62500,
    maxAdverseExcursion: 61700,
    eventPayload: {}
  };

  const validCandidate: ValidatedBreakoutCandidate = {
    ledgerEntry: validLedgerEntry,
    envelopeLine: sampleLine,
    anchorCandle
  };

  assert(isValidatedBreakoutCandidate(validCandidate), "Type Gate: M15 CONFIRMED candidate passes isValidatedBreakoutCandidate predicate");

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: CANONICAL RSI ENGINE & EVIDENCE GENERATOR
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 2: Canonical RSI Engine & Forensic Evidence ---");

  // Synthetic 40-bar series for regular bullish divergence: Price lower low, RSI higher low
  const rsiCandles: CanonicalCandle[] = [];
  for (let i = 0; i < 40; i++) {
    // Generate gentle downtrend, then bounce, then lower low
    let close = 100 - i * 0.5;
    if (i > 15 && i < 25) close = 92 + (i - 15) * 0.8; // intermediate peak
    if (i >= 25 && i < 35) close = 100 - (i - 15) * 0.9; // dip to lower low
    if (i >= 35) close = 85 + (i - 35) * 1.5; // reversal up
    rsiCandles.push({
      time: baseTime + i * 3600000,
      open: close - 0.2,
      high: close + 0.5,
      low: close - 0.5,
      close,
      volume: 1000 + i * 50
    });
  }

  const rsiResult = generateCanonicalRsiEvidence(rsiCandles, "1h", "BTCUSDT");
  assert(rsiResult.rsiSeries.length === 40, "RSI Engine: Series computed for all 40 bars");
  assert(typeof rsiResult.currentRsi === "number", "RSI Engine: Current RSI is numeric");
  assert(rsiResult.evidence.status === "VALID", "RSI Evidence: Forensic evidence status is VALID");
  assert(rsiResult.evidence.source === "CANONICAL_RSI_ENGINE", "RSI Evidence: Source is CANONICAL_RSI_ENGINE");
  assert(rsiResult.evidence.calculationVersion === "FAZ_7_RSI_V1.0", "RSI Evidence: Version is FAZ_7_RSI_V1.0");

  // Legacy Adapter Test
  const adaptedEvidence = adaptLegacyRsiToCanonicalEvidence(
    {
      rsi14: 52.4,
      rsiDivergence: {
        detected: true,
        type: "BULLISH",
        strength: "STRONG",
        pivotPrices: [90, 85],
        pivotRsi: [35, 42]
      },
      rsiTrendlineBreak: {
        detected: true,
        type: "BULLISH"
      }
    },
    "4h",
    baseTime,
    "BTCUSDT"
  );
  assert(adaptedEvidence.status === "VALID", "RSI Adapter: Successfully converts legacy structure to VALID evidence");
  assert(adaptedEvidence.value.divergenceDetected === true, "RSI Adapter: Divergence detected preserved");
  assert(adaptedEvidence.value.rsiValue === 52.4, "RSI Adapter: Numerical RSI precision preserved");

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: FIVE INDEPENDENT COMPONENT SCORERS & BOUNDARY AUDIT
  // Structure<=40, RSI<=20, Volume<=15, Sweep<=15, Macro<=10
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 3: Component Ceilings & Boundary Audit ---");

  // 1. Structure Scorer
  const structResult = scoreStructureComponent(validCandidate);
  assert(structResult.score <= 40, "Structure Boundary: Score <= 40 ceiling");
  assert(structResult.score >= 0, "Structure Boundary: Score >= 0");
  assert(structResult.evidence.status === "VALID", "Structure Evidence: Valid ledger evidence attached");

  // 2. RSI Scorer
  const rsiScorerResult = scoreRsiComponent(validCandidate, adaptedEvidence);
  assert(rsiScorerResult.score <= 20, "RSI Boundary: Score <= 20 ceiling");
  assert(rsiScorerResult.score >= 0, "RSI Boundary: Score >= 0");

  // 3. Volume Scorer
  const volResult = scoreVolumeComponent(validCandidate, 1.8);
  assert(volResult.score <= 15, "Volume Boundary: Score <= 15 ceiling");
  assert(volResult.score >= 0, "Volume Boundary: Score >= 0");

  // 4. Sweep Scorer (Genuine Wick Sweep vs Pseudo-Sweep)
  const genuineSweepEvidence: ForensicNumericEvidence<{
    sweepDetected: boolean;
    sweptLevel: number;
    wickPrice: number;
    quality: string;
    isMajorEqualSweep?: boolean;
    reactionConfirmed?: boolean;
  }> = {
    value: {
      sweepDetected: true,
      sweptLevel: 61500,
      wickPrice: 61200,
      quality: "REAL_WICK",
      isMajorEqualSweep: true,
      reactionConfirmed: true
    },
    source: "SWEEP_ENGINE",
    sourceTime: baseTime,
    timeframe: "4h",
    sourceType: "SWEEP_ENGINE",
    snapshotId: "swp-01",
    calculationVersion: "FAZ_3_V1.0",
    status: "VALID"
  };

  const sweepScoreReal = scoreSweepComponent(validCandidate, genuineSweepEvidence);
  assert(sweepScoreReal.score === 15, "Sweep Scorer: Genuine REAL_WICK + MajorEqual gets full 15 points (capped)");
  assert(sweepScoreReal.score <= 15, "Sweep Boundary: Score <= 15 ceiling");

  // Pseudo-sweep (CLEAN_HIGHER_LOW) must get 0 points!
  const pseudoSweepEvidence: any = {
    ...genuineSweepEvidence,
    value: {
      ...genuineSweepEvidence.value,
      quality: "CLEAN_HIGHER_LOW" // Simple higher-low, not a real sweep
    }
  };
  const sweepScorePseudo = scoreSweepComponent(validCandidate, pseudoSweepEvidence);
  assert(sweepScorePseudo.score === 0, "Sweep Rigor: Simple higher-low / pseudo-sweep strictly receives 0 points");

  // 5. Macro Scorer
  const macroEvidence: ForensicNumericEvidence<{
    alignedMacroIndices: string[];
    totalChecked: number;
  }> = {
    value: {
      alignedMacroIndices: ["DXY_INVERSE", "USDT_D_INVERSE"],
      totalChecked: 2
    },
    source: "MACRO_FEED",
    sourceTime: baseTime,
    timeframe: "1d",
    sourceType: "MACRO_FEED",
    snapshotId: "macro-01",
    calculationVersion: "FAZ_2_V1.0",
    status: "VALID"
  };
  const macroScoreResult = scoreMacroComponent(validCandidate, macroEvidence);
  assert(macroScoreResult.score === 10, "Macro Scorer: Two aligned indices receives 10 points (capped)");
  assert(macroScoreResult.score <= 10, "Macro Boundary: Score <= 10 ceiling");

  // ---------------------------------------------------------------------------
  // TEST SUITE 4: FIVE GOLDEN SCENARIOS (BİLEŞENLER VE TOPLAM DOĞRULAMASI)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 4: Five Golden Real-World Verification Scenarios ---");

  // Scenario 1: Perfect Setup (A+ Grade, all confluences maxed)
  const goldenScore1 = calculateCanonicalOpportunityScore(validCandidate, {
    customRsiEvidence: adaptedEvidence,
    sweepEvidence: genuineSweepEvidence,
    macroEvidence,
    currentCandleVolumeRatio: 2.0
  });

  const sum1 =
    goldenScore1.components.structure +
    goldenScore1.components.rsi +
    goldenScore1.components.volume +
    goldenScore1.components.sweep +
    goldenScore1.components.macro;

  assert(goldenScore1.overallScore === sum1, "Invariant: overallScore strictly equals sum of 5 components");
  assert(goldenScore1.overallScore >= 90 && goldenScore1.overallScore <= 100, `Scenario 1 (Perfect Setup): Score is A+ (${goldenScore1.overallScore})`);
  assert(goldenScore1.isEligible === true, "Scenario 1: Setup is strictly eligible (score >= 50)");

  // Scenario 2: Standard Clean Setup (A Grade, Structure + Volume + RSI without Macro)
  const goldenScore2 = calculateCanonicalOpportunityScore(validCandidate, {
    customRsiEvidence: adaptedEvidence,
    currentCandleVolumeRatio: 1.3
  });
  const sum2 =
    goldenScore2.components.structure +
    goldenScore2.components.rsi +
    goldenScore2.components.volume +
    goldenScore2.components.sweep +
    goldenScore2.components.macro;
  assert(goldenScore2.overallScore === sum2, "Scenario 2: Sum invariant maintained without sweep/macro");
  assert(goldenScore2.components.sweep === 0, "Scenario 2: Omitted sweep receives strictly 0 points (no bonus)");
  assert(goldenScore2.components.macro === 0, "Scenario 2: Omitted macro receives strictly 0 points (no bonus)");
  assert(goldenScore2.overallScore >= 50, `Scenario 2: Clean setup meets eligibility (${goldenScore2.overallScore} >= 50)`);

  // Scenario 3: Bare Minimum Threshold Pass (Exact Boundary Case)
  // Minimal confirmed structure (25 pts) + basic M15 volume (6 pts) + neutral RSI (4 pts) + basic sweep (10 pts) + 1 macro (5 pts) = 50 pts
  const minimalLedgerEntry: any = {
    ...validLedgerEntry,
    state: "CONFIRMED",
    m15VolumeRatio: 1.2,
    m15PenetrationAtr: 0.1,
    retestCount: 0
  };
  const minimalCandidate: ValidatedBreakoutCandidate = {
    ledgerEntry: minimalLedgerEntry,
    envelopeLine: sampleLine,
    anchorCandle
  };
  const minimalRsiEvidence: any = {
    value: { rsiValue: 50, divergenceDetected: false, divergenceType: "NONE", trendlineBreakDetected: false },
    source: "RSI",
    sourceTime: baseTime,
    timeframe: "4h",
    sourceType: "RSI_ENGINE",
    snapshotId: "min-rsi",
    calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
    status: "VALID"
  };
  const minimalSweepEvidence: any = {
    value: { sweepDetected: true, sweptLevel: 61500, wickPrice: 61300, quality: "REAL_WICK", isMajorEqualSweep: false, reactionConfirmed: false },
    source: "SWEEP",
    sourceTime: baseTime,
    timeframe: "4h",
    sourceType: "SWEEP_ENGINE",
    snapshotId: "min-swp",
    calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
    status: "VALID"
  };
  const minimalMacroEvidence: any = {
    value: { alignedMacroIndices: ["DXY"], totalChecked: 1 },
    source: "MACRO",
    sourceTime: baseTime,
    timeframe: "1d",
    sourceType: "MACRO_FEED",
    snapshotId: "min-mac",
    calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
    status: "VALID"
  };

  const goldenScore3 = calculateCanonicalOpportunityScore(minimalCandidate, {
    customRsiEvidence: minimalRsiEvidence,
    sweepEvidence: minimalSweepEvidence,
    macroEvidence: minimalMacroEvidence,
    currentCandleVolumeRatio: 1.0
  });

  assert(goldenScore3.overallScore === 50, `Scenario 3 (Boundary): Exact boundary score produced: ${goldenScore3.overallScore}`);
  assert(goldenScore3.isEligible === true, "Scenario 3 (Boundary): Score of 50 is strictly eligible");

  // Scenario 4: Sub-Threshold Setup (Ineligible < 50)
  // Confirmed structure (25 pts) + basic volume (6 pts) + no divergence/no sweep/no macro = 35 pts
  const goldenScore4 = calculateCanonicalOpportunityScore(minimalCandidate, {
    customRsiEvidence: minimalRsiEvidence,
    currentCandleVolumeRatio: 1.0
  });
  assert(goldenScore4.overallScore < 50, `Scenario 4 (Sub-Threshold): Score is ${goldenScore4.overallScore} (<50)`);
  assert(goldenScore4.isEligible === false, "Scenario 4: Strictly ineligible when score < 50");

  // Scenario 5: Missing / Stale Evidence Zero-Penalty Rigor
  const staleRsiEvidence: any = {
    value: { rsiValue: 55, divergenceDetected: true, divergenceType: "BULLISH", trendlineBreakDetected: true },
    source: "RSI_STALE",
    sourceTime: baseTime - 24 * 3600000,
    timeframe: "4h",
    sourceType: "RSI_ENGINE",
    snapshotId: "stale-rsi",
    calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
    status: "STALE", // STALE EVIDENCE
    rejectionReason: "RSI calculation is older than allowed horizon"
  };
  const goldenScore5 = calculateCanonicalOpportunityScore(validCandidate, {
    customRsiEvidence: staleRsiEvidence
  });
  assert(goldenScore5.components.rsi === 0, "Scenario 5 (Zero-Penalty): STALE RSI evidence gets strictly 0 points");
  assert(goldenScore5.evidences.rsi.status === "STALE", "Scenario 5: Stale status preserved in output audit");

  // ---------------------------------------------------------------------------
  // TEST SUITE 5: DETERMINISTIC IDEMPOTENCY (AYNI ADAY+KANIT -> AYNI SKOR)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 5: Deterministic Idempotency Verification ---");

  const runA = calculateCanonicalOpportunityScore(validCandidate, {
    customRsiEvidence: adaptedEvidence,
    sweepEvidence: genuineSweepEvidence,
    macroEvidence
  });

  const runB = calculateCanonicalOpportunityScore(validCandidate, {
    customRsiEvidence: adaptedEvidence,
    sweepEvidence: genuineSweepEvidence,
    macroEvidence
  });

  assert(runA.overallScore === runB.overallScore, "Idempotency: Exactly identical overallScore across independent runs");
  assert(runA.components.structure === runB.components.structure, "Idempotency: Structure component identical");
  assert(runA.components.rsi === runB.components.rsi, "Idempotency: RSI component identical");
  assert(runA.components.volume === runB.components.volume, "Idempotency: Volume component identical");
  assert(runA.components.sweep === runB.components.sweep, "Idempotency: Sweep component identical");
  assert(runA.components.macro === runB.components.macro, "Idempotency: Macro component identical");

  console.log("\n[ADLI SKOR MOTORU KANIT DOKUMU (Scenario 1)]");
  console.log(JSON.stringify({
    overallScore: goldenScore1.overallScore,
    isEligible: goldenScore1.isEligible,
    components: goldenScore1.components,
    componentCapAudit: goldenScore1.componentCapAudit,
    engineVersion: goldenScore1.engineVersion
  }, null, 2));

  console.log(`\n================================================================================`);
  console.log(`FAZ 7 ADLI DOGRULAMA TAMAMLANDI: ${passedCount} / ${totalCount} TEST GECTI (100% SUCCESS)`);
  console.log(`================================================================================`);
}

runPhase7Tests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

let passed = 0;
let total = 0;

function assert(cond: boolean, msg: string) {
  total++;
  if (cond) {
    passed++;
    console.log(`[PASS] ${msg}`);
  } else {
    console.error(`[FAIL] ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function runRegressionTests() {
  const {
    evaluateBreakStateWithLedger,
    generateBreakEventId
  } = await import("../server/geometry/breakout-engine");
  const {
    clearBreakEventLedger,
    getBreakEventById,
    insertBreakEventRecord
  } = await import("../server/sqlite-db");
  const {
    canonicalOpportunityToSignalOpportunity
  } = await import("../server/geometry/canonical-scan-pipeline");
  const {
    broadcastScanEvent,
    getBufferedScanEvents
  } = await import("../server/scanner-service");

  console.log("================================================================================");
  console.log("REGRESSION TEST: LEDGER IMMUTABILITY ISOLATION, PROVENANCE & TELEMETRY BUFFER");
  console.log("================================================================================");

  await clearBreakEventLedger();

  const baseTime = Date.now() - 10 * 3600 * 1000;
  const dummyPivot: any = {
    pivotId: "p-reg-1",
    symbol: "TESTUSDT",
    timeframe: "4h",
    barIndex: 5,
    time: baseTime - 3600000,
    price: 100,
    direction: "HIGH",
    status: "CONFIRMED",
    confirmedAtBarIndex: 7,
    confirmedAtTime: baseTime - 1800000
  };

  const line: any = {
    id: "env-reg-line-01",
    lineId: "env-reg-line-01",
    symbol: "TESTUSDT",
    timeframe: "4h",
    direction: "RESISTANCE",
    anchorPivotId: "p-reg-1",
    edgePivotId: "p-reg-2",
    scale: "LINEAR",
    slope: 0,
    intercept: 100,
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    constructionEndIndex: 5,
    constructionEndTime: baseTime - 3600000,
    degree: 1,
    touchCount: 2,
    touchPivotIds: ["p-reg-1", "p-reg-2"],
    touchQualityScore: 85,
    noClipProof: {
      isValid: true,
      maxBodyPenetrationPct: 0,
      maxWickPenetrationPct: 0,
      evaluatedBarCount: 10,
      violationCount: 0,
      constructionHorizonStartIndex: 0,
      constructionHorizonEndIndex: 5,
      detectionHorizonExcludedIndex: 6
    },
    configVersion: "v1.0"
  };

  // 1. Create CONFIRMED breakout on candle T1
  const t1 = baseTime;
  const evConfirmed = await evaluateBreakStateWithLedger({
    line,
    currentCandle: { time: t1, open: 99, high: 106, low: 98, close: 105, volume: 2000 },
    atr: 2
  });
  assert(evConfirmed.state === "CONFIRMED", "Initial breakout stored as CONFIRMED");

  // 2. Price crashes below invalidation on candle T2 -> terminal FAILED
  const t2 = baseTime + 4 * 3600 * 1000;
  const evFailed = await evaluateBreakStateWithLedger({
    line,
    currentCandle: { time: t2, open: 104, high: 105, low: 90, close: 91, volume: 3000 },
    atr: 2
  });
  assert(evFailed.eventId === evConfirmed.eventId, "Failed event keeps original eventId");
  assert(evFailed.state === "FAILED", "Invalidation moves event to terminal FAILED state");

  // 3. Replay / re-scan same candle T1 (where close > line AND T1 <= lastUpdateTime T2)
  // Previously threw FATAL IMMUTABILITY VIOLATION!
  const replaySameBar = await evaluateBreakStateWithLedger({
    line,
    currentCandle: { time: t1, open: 99, high: 106, low: 98, close: 105, volume: 2000 },
    atr: 2
  });
  assert(replaySameBar.eventId === evFailed.eventId, "Same/older candle returns immutable terminal eventId");
  assert(replaySameBar.state === "FAILED", "Same/older candle preserves terminal FAILED state without crashing");

  // Verify SQLite row was NOT overwritten
  const dbFailedRow = await getBreakEventById(evFailed.eventId);
  assert(dbFailedRow !== null && dbFailedRow.state === "FAILED", "SQLite break_event_ledger row stays immutable FAILED");

  // 4. Verify direct overwrite attempt still strictly throws FATAL IMMUTABILITY VIOLATION
  let directThrow = false;
  try {
    await insertBreakEventRecord({ ...dbFailedRow!, state: "CONFIRMED" });
  } catch (err: any) {
    directThrow = String(err?.message || err).includes("FATAL IMMUTABILITY VIOLATION");
  }
  assert(directThrow, "Direct insertBreakEventRecord overwrite of FAILED row still strictly throws FATAL IMMUTABILITY VIOLATION");

  // 5. Seed a synthetic terminal row at T3 whose firstTouchTime == T3 and lastUpdateTime == T3 - 1000?
  // Better: normal new candle T3 > T2 breaks out cleanly -> creates a fresh eventId, leaving FAILED untouched.
  const t3 = baseTime + 8 * 3600 * 1000;
  const evNewEpoch = await evaluateBreakStateWithLedger({
    line,
    currentCandle: { time: t3, open: 99, high: 107, low: 98, close: 106, volume: 2500 },
    atr: 2
  });
  assert(evNewEpoch.eventId !== evFailed.eventId, "Newer closed candle after FAILED generates fresh isolated eventId");
  assert(evNewEpoch.state === "CONFIRMED", "Newer closed candle creates fresh CONFIRMED breakout");
  const dbFailedAfter = await getBreakEventById(evFailed.eventId);
  assert(dbFailedAfter?.state === "FAILED", "Prior FAILED row remains untouched in SQLite after new epoch breakout");

  // 6. Verify Provenance mapping in canonicalOpportunityToSignalOpportunity
  const fakeCanonical: any = {
    candidateId: evNewEpoch.eventId,
    symbol: "TESTUSDT",
    name: "Test Coin",
    timeframe: "4h",
    direction: "LONG",
    entryPrice: 106,
    currentPrice: 106,
    stopPrice: 97,
    t1Price: 115,
    t2Price: 125,
    t3Price: 135,
    overallScore: 105,
    t2RemainingPotentialPct: 17.92,
    t2RiskRewardRatio: 2.11,
    mtfApproved: true,
    isCounterTrend: false,
    m15Confirmed: true,
    h1Confirmed: true,
    priceBreakoutConfirmed: true,
    scoreComponents: { priceBreakout: 45, rsi: 20, liquiditySweep: 15, volumeChange: 15 },
    scoreEvidences: {},
    stopResult: { valid: true, stopPrice: 97, sourceId: "p-1", sourceType: "SWING_LOW" },
    targetsResult: { valid: true, t1: { price: 115 }, t2: { price: 125 }, t3: { price: 135 } },
    mtfResult: { isHardRejected: false, isCounterTrend: false },
    createdAt: Date.now(),
    scanId: "scan-test-prov-1234",
    dataSourceProvider: "Binance Spot Klines",
    lastClosedCandleTime: new Date(t3).toISOString(),
    breakoutEventId: evNewEpoch.eventId
  };

  const mapped = canonicalOpportunityToSignalOpportunity(fakeCanonical, "crypto", {
    origin: "LIVE_SCAN",
    scanId: "scan-test-prov-1234",
    scanCompletedAt: Date.now()
  });

  assert(mapped.provenance?.origin === "LIVE_SCAN", "Provenance origin mapped");
  assert(mapped.provenance?.scanId === "scan-test-prov-1234", "Provenance scanId mapped");
  assert(mapped.provenance?.dataSourceProvider === "Binance Spot Klines", "Provenance dataSourceProvider mapped");
  assert(mapped.provenance?.lastClosedCandleTime === new Date(t3).toISOString(), "Provenance lastClosedCandleTime mapped");
  assert(mapped.provenance?.breakoutEventId === evNewEpoch.eventId, "Provenance breakoutEventId mapped");

  // 7. Verify SSE Telemetry Ring Buffer stores & bounds events
  broadcastScanEvent({
    stepId: "reg-test-ev",
    agentName: "Orchestrator",
    agentRole: "Test",
    status: "SUCCESS",
    message: "Regression test telemetry event",
    timestamp: "12:00:00",
    dataPayload: { kind: "OPPORTUNITY_PROOF", opportunitySummary: { symbol: "TESTUSDT" } }
  });
  const buffered = getBufferedScanEvents();
  assert(buffered.some(e => e.stepId === "reg-test-ev" && Boolean(e.eventId)), "Telemetry ring buffer stores event with unique eventId");

  // Sanity check generateBreakEventId determinism
  const idCheck = generateBreakEventId("TESTUSDT", "4h", "env-reg-line-01", "UP", t1);
  assert(idCheck === evConfirmed.eventId, "Deterministic SHA-256 eventId generation unchanged");

  console.log(`\nREGRESSION TESTS COMPLETE: ${passed} / ${total} PASSED`);
}

runRegressionTests().catch((err) => {
  console.error("Regression test suite failed:", err);
  process.exit(1);
});

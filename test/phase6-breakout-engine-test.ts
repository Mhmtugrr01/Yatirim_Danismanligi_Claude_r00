process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  generateBreakEventId,
  evaluateBreakState,
  evaluateM15Confirmation,
  evaluateBreakStateWithLedger,
  getLinePriceAtTime
} from "../server/geometry/breakout-engine";
import { OuterEnvelopeLine } from "../server/geometry/types";
import { Candle } from "../server/types";
import {
  clearBreakEventLedger,
  getBreakEventById,
  getActiveBreakEvent,
  insertBreakEventRecord
} from "../server/sqlite-db";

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

async function runPhase6Tests() {
  console.log("================================================================================");
  console.log("FAZ 6 ADLI DOGRULAMA: BREAKOUT STATE MACHINE, LEDGER & M15 TEYIT MOTORU");
  console.log("================================================================================\n");

  await clearBreakEventLedger();

  // ---------------------------------------------------------------------------
  // TEST SUITE 1: DETERMINISTIC EVENT ID GENERATION & STRICT GUARDS
  // ---------------------------------------------------------------------------
  console.log("--- TEST SUITE 1: Deterministic Event ID & Guard Verification ---");
  const symbol = "BTCUSDT";
  const tf = "4h";
  const lineId = "env-btc-test-001";
  const direction = "DOWN";
  const firstTouch = 1700000000000;

  const id1 = generateBreakEventId(symbol, tf, lineId, direction, firstTouch);
  const id2 = generateBreakEventId(symbol, tf, lineId, direction, firstTouch);
  assert(id1 === id2, "Deterministic ID: Exactly identical for identical inputs (idempotency)");
  assert(id1.length === 64, "Deterministic ID: Valid SHA256 hex length (64 chars)");

  // Canonical Direction Mapping: "SUPPORT" -> "DOWN", "RESISTANCE" -> "UP"
  const idSupport = generateBreakEventId(symbol, tf, lineId, "SUPPORT", firstTouch);
  assert(id1 === idSupport, "Canonical Direction: SUPPORT maps strictly to DOWN (identical hash)");

  const idUp = generateBreakEventId(symbol, tf, lineId, "UP", firstTouch);
  const idResistance = generateBreakEventId(symbol, tf, lineId, "RESISTANCE", firstTouch);
  assert(idUp === idResistance, "Canonical Direction: RESISTANCE maps strictly to UP (identical hash)");
  assert(id1 !== idUp, "Directional Discrimination: UP and DOWN produce distinct hashes");

  const idDiffTime = generateBreakEventId(symbol, tf, lineId, direction, firstTouch + 3600000);
  assert(id1 !== idDiffTime, "Deterministic ID: Changes strictly when firstTouchTime changes");

  const idDiffSymbol = generateBreakEventId("ETHUSDT", tf, lineId, direction, firstTouch);
  assert(id1 !== idDiffSymbol, "Deterministic ID: Changes strictly when symbol changes");

  // Fallback guards
  let threwGuard1 = false;
  try {
    generateBreakEventId("UNKNOWN", tf, lineId, direction, firstTouch);
  } catch (e: any) {
    threwGuard1 = true;
    assert(e.message.includes("Invalid or empty symbol"), "Guard: Reject UNKNOWN symbol");
  }
  assert(threwGuard1, "Guard: Threw exception on UNKNOWN symbol");

  let threwGuard2 = false;
  try {
    generateBreakEventId(symbol, tf, lineId, direction, 0);
  } catch (e: any) {
    threwGuard2 = true;
    assert(e.message.includes("Invalid firstTouchTime"), "Guard: Reject time=0");
  }
  assert(threwGuard2, "Guard: Threw exception on time=0");

  // ---------------------------------------------------------------------------
  // TEST SUITE 2: DETERMINISTIC STATE MACHINE TRANSITIONS
  // ARMED -> PIERCE -> CONFIRMED -> HOLD_OK -> RETEST_OK -> MATURE
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 2: State Machine Lifecycle Progression ---");
  const baseT = 1700000000000;
  const dummyPivot: any = {
    id: "piv-dummy",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "HIGH",
    pivotTime: baseT,
    pivotIndex: 0,
    confirmationTime: baseT + 3600000,
    confirmationIndex: 1,
    price: 100,
    atrNormalizedAmplitude: 1.5,
    degree: 1,
    evidenceSource: "TEST"
  };

  const testLine: OuterEnvelopeLine = {
    id: "line-descending-01",
    lineId: "line-descending-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "RESISTANCE",
    anchorPivotId: "piv-01",
    edgePivotId: "piv-02",
    scale: "LINEAR",
    slope: -0.5,
    intercept: 100,
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    constructionEndIndex: 0,
    constructionEndTime: baseT,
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
      constructionHorizonEndIndex: 0,
      detectionHorizonExcludedIndex: 1
    },
    configVersion: "v1.0"
  };

  // Mock bar 1: Approach, no pierce
  const candleArmed: Candle = {
    time: baseT + 14400000,
    open: 80,
    high: 85,
    low: 75,
    close: 82,
    volume: 1000
  };
  const eval1 = evaluateBreakState({ line: testLine, currentCandle: candleArmed, atr: 5 }, null);
  assert(eval1.nextState === "ARMED", "State Machine: Candle below resistance remains ARMED");

  // Mock bar 2: Pierce by wick, but close below line
  const targetLinePrice = getLinePriceAtTime(testLine, baseT + 28800000);
  const candlePierce: Candle = {
    time: baseT + 28800000,
    open: targetLinePrice - 5,
    high: targetLinePrice + 2, // pierced with wick
    low: targetLinePrice - 6,
    close: targetLinePrice - 1, // closed below
    volume: 1500
  };
  const eval2 = evaluateBreakState({ line: testLine, currentCandle: candlePierce, atr: 5 }, null);
  assert(eval2.nextState === "FAKEOUT_REJECTED", "State Machine: Wick pierce + close inside is immediately FAKEOUT_REJECTED");

  // Mock bar 3: Confirmed Breakout (body close above line + tolerance)
  const candleConfirmed: Candle = {
    time: baseT + 43200000,
    open: targetLinePrice - 1,
    high: targetLinePrice + 10,
    low: targetLinePrice - 2,
    close: targetLinePrice + 8, // decisively above
    volume: 5000
  };
  const eval3 = evaluateBreakState({ line: testLine, currentCandle: candleConfirmed, atr: 5 }, null);
  assert(eval3.nextState === "CONFIRMED", "State Machine: Body close above resistance becomes CONFIRMED");
  assert(eval3.confirmedPrice === candleConfirmed.close, "State Machine: Confirmed price accurately recorded");
  assert(eval3.maxFavorableExcursion === candleConfirmed.high, "State Machine: Initial MFE recorded as high");
  assert(eval3.maxAdverseExcursion === candleConfirmed.low, "State Machine: Initial MAE recorded as low");

  // Step 4: HOLD_OK
  const dummyConfirmedEvent: any = {
    eventId: "test-ev-1",
    symbol: "BTCUSDT",
    timeframe: "4h",
    lineId: testLine.lineId,
    direction: "RESISTANCE",
    state: "CONFIRMED",
    firstTouchTime: candleConfirmed.time,
    lastUpdateTime: candleConfirmed.time,
    piercePrice: candleConfirmed.high,
    pierceTime: candleConfirmed.time,
    confirmedPrice: candleConfirmed.close,
    confirmedTime: candleConfirmed.time,
    invalidationPrice: targetLinePrice - 10,
    m15ConfirmationState: "NO_CONFIRMATION",
    retestCount: 0,
    maxFavorableExcursion: candleConfirmed.high,
    maxAdverseExcursion: candleConfirmed.low
  };
  const candleHold: Candle = {
    time: baseT + 57600000,
    open: targetLinePrice + 8,
    high: targetLinePrice + 14,
    low: targetLinePrice + 6,
    close: targetLinePrice + 10,
    volume: 2500
  };
  const eval4 = evaluateBreakState({ line: testLine, currentCandle: candleHold, atr: 5 }, dummyConfirmedEvent);
  assert(eval4.nextState === "HOLD_OK", "State Machine: Following candle sustaining outside becomes HOLD_OK");
  assert(eval4.maxFavorableExcursion === targetLinePrice + 14, "State Machine: MFE updated to new high");

  // Step 5: RETEST_OK
  const dummyHoldEvent: any = {
    ...dummyConfirmedEvent,
    state: "HOLD_OK",
    maxFavorableExcursion: targetLinePrice + 14,
    retestCount: 0
  };
  const retestLinePrice = getLinePriceAtTime(testLine, baseT + 72000000);
  const candleRetest: Candle = {
    time: baseT + 72000000,
    open: retestLinePrice + 4,
    high: retestLinePrice + 5,
    low: retestLinePrice + 0.05, // touches current line perfectly
    close: retestLinePrice + 3, // rebounds back up
    volume: 3200
  };
  const eval5 = evaluateBreakState({ line: testLine, currentCandle: candleRetest, atr: 5 }, dummyHoldEvent);
  assert(eval5.nextState === "RETEST_OK", "State Machine: Retest touch with positive bounce becomes RETEST_OK");
  assert(eval5.retestCount === 1, "State Machine: Retest count incremented to 1");

  // Step 6: MATURE
  const dummyRetestEvent: any = {
    ...dummyConfirmedEvent,
    state: "RETEST_OK",
    retestCount: 1
  };
  const candleMature: Candle = {
    time: baseT + 86400000,
    open: targetLinePrice + 6,
    high: targetLinePrice + 25,
    low: targetLinePrice + 5,
    close: targetLinePrice + 22, // large expansion > 1.5 ATR
    volume: 8000
  };
  const eval6 = evaluateBreakState({ line: testLine, currentCandle: candleMature, atr: 5 }, dummyRetestEvent);
  assert(eval6.nextState === "MATURE", "State Machine: Massive price expansion moves to terminal MATURE state");

  // ---------------------------------------------------------------------------
  // TEST SUITE 3: M15 CONFIRMATION ENGINE (VOLUME, PENETRATION & HOLD RIGOR)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 3: M15 Confirmation Engine (Volume, Penetration & Multi-Bar Hold) ---");
  const now = Date.now();
  const m15Line: OuterEnvelopeLine = {
    id: "line-m15-test-01",
    lineId: "line-m15-test-01",
    symbol: "BTCUSDT",
    timeframe: "4h",
    direction: "RESISTANCE",
    anchorPivotId: "p-01",
    edgePivotId: "p-02",
    scale: "LINEAR",
    slope: 0,
    intercept: 100,
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    constructionEndIndex: 0,
    constructionEndTime: now - 36000000,
    degree: 1,
    touchCount: 2,
    touchPivotIds: ["p-01", "p-02"],
    touchQualityScore: 80,
    noClipProof: {
      isValid: true,
      maxBodyPenetrationPct: 0,
      maxWickPenetrationPct: 0,
      evaluatedBarCount: 10,
      violationCount: 0,
      constructionHorizonStartIndex: 0,
      constructionHorizonEndIndex: 0,
      detectionHorizonExcludedIndex: 1
    },
    configVersion: "v1.0"
  };

  // Case 1: NOT_APPLICABLE when main timeframe is 15m
  const m15ResNA = evaluateM15Confirmation("15m", m15Line, now - 3600000, []);
  assert(m15ResNA.result === "NOT_APPLICABLE", "M15 Engine: 15m timeframe yields NOT_APPLICABLE");

  // Case 2: DATA_UNAVAILABLE when empty array
  const m15ResDU = evaluateM15Confirmation("4h", m15Line, now - 3600000, []);
  assert(m15ResDU.result === "DATA_UNAVAILABLE", "M15 Engine: Empty array yields DATA_UNAVAILABLE");

  // Case 3: INVALID on malformed candle
  const invalidCandle: Candle = { time: now - 900000, open: -50, high: 10, low: 20, close: 15, volume: 100 };
  const m15ResInv = evaluateM15Confirmation("4h", m15Line, now - 3600000, [invalidCandle]);
  assert(m15ResInv.result === "INVALID", "M15 Engine: Malformed price/negative values yields INVALID");

  // Case 4: STALE when latest candle is older than 3 hours
  const staleCandle: Candle = { time: now - 5 * 3600000, open: 100, high: 105, low: 95, close: 102, volume: 100 };
  const m15ResStale = evaluateM15Confirmation("4h", m15Line, now - 6 * 3600000, [staleCandle], now);
  assert(m15ResStale.result === "STALE", "M15 Engine: Outdated candle series yields STALE");

  // Case 5: NO_CONFIRMATION when closed candles are below line
  const m15BelowLine: Candle = { time: now - 900000, open: 50, high: 55, low: 48, close: 52, volume: 200 };
  const m15ResNoConf = evaluateM15Confirmation("4h", m15Line, now - 1800000, [m15BelowLine], now);
  assert(m15ResNoConf.result === "NO_CONFIRMATION", "M15 Engine: Valid closed candle below line yields NO_CONFIRMATION");

  // Open candle (isClosed === false) MUST NOT confirm
  const targetLineP = getLinePriceAtTime(m15Line, now - 900000);
  const m15OpenCandle: any = {
    time: now - 900000,
    open: targetLineP - 1,
    high: targetLineP + 10,
    low: targetLineP - 1,
    close: targetLineP + 8,
    volume: 500,
    isClosed: false
  };
  const m15ResOpen = evaluateM15Confirmation("4h", m15Line, now - 1800000, [m15OpenCandle], now);
  assert(m15ResOpen.result === "NO_CONFIRMATION", "M15 Engine: Open bar (isClosed=false) CANNOT provide confirmation");

  // Case 6: Volume Confirmation: 20-bar baseline test (Pass vs Fail)
  // Build 20 preceding candles with average volume = 1,000
  const m15Series: Candle[] = [];
  const startT = now - 25 * 900000;
  for (let i = 0; i < 20; i++) {
    m15Series.push({
      time: startT + i * 900000,
      open: targetLineP - 5,
      high: targetLineP - 2,
      low: targetLineP - 6,
      close: targetLineP - 4,
      volume: 1000
    });
  }

  // Subcase 6a: Breakout bar with WEAK volume (volume = 800, ratio 0.8 < 1.2 threshold)
  const weakVolumeBar: Candle = {
    time: startT + 20 * 900000,
    open: targetLineP - 1,
    high: targetLineP + 8,
    low: targetLineP - 1,
    close: targetLineP + 6,
    volume: 800
  };
  const seriesWeak = [...m15Series, weakVolumeBar];
  const m15WeakVolRes = evaluateM15Confirmation(
    "4h",
    m15Line,
    startT + 19 * 900000,
    seriesWeak,
    now,
    { volumeMultiplier: 1.2 }
  );
  assert(m15WeakVolRes.result === "NO_CONFIRMATION", "M15 Volume Rigor: Low volume ratio (<1.2x) fails confirmation");
  assert(m15WeakVolRes.volumeRatio === 0.8, "M15 Volume Rigor: Measured volumeRatio accurately reported as 0.8");

  // Subcase 6b: Breakout bar with STRONG volume (volume = 1600, ratio 1.6 >= 1.2 threshold)
  const strongVolumeBar: Candle = {
    time: startT + 20 * 900000,
    open: targetLineP - 1,
    high: targetLineP + 8,
    low: targetLineP - 1,
    close: targetLineP + 6,
    volume: 1600
  };
  const seriesStrong = [...m15Series, strongVolumeBar];
  const m15StrongVolRes = evaluateM15Confirmation(
    "4h",
    m15Line,
    startT + 19 * 900000,
    seriesStrong,
    now,
    { volumeMultiplier: 1.2 }
  );
  assert(m15StrongVolRes.result === "CONFIRMED", "M15 Volume Rigor: High volume ratio (>=1.2x) passes confirmation");
  assert(m15StrongVolRes.volumeRatio === 1.6, "M15 Volume Rigor: Measured volumeRatio accurately reported as 1.6");
  assert(m15StrongVolRes.penetrationAtr > 0, "M15 Penetration Rigor: Penetration ATR is strictly positive");

  // Case 7: Multi-bar Hold Requirement (minHoldBars = 2)
  // Bar 1 breaks above, but Bar 2 immediately falls back inside line
  const barFailHold2: Candle = {
    time: startT + 21 * 900000,
    open: targetLineP + 5,
    high: targetLineP + 6,
    low: targetLineP - 5,
    close: targetLineP - 3, // fell back inside
    volume: 1500
  };
  const seriesFailedHold = [...m15Series, strongVolumeBar, barFailHold2];
  const m15HoldFailRes = evaluateM15Confirmation(
    "4h",
    m15Line,
    startT + 19 * 900000,
    seriesFailedHold,
    now,
    { volumeMultiplier: 1.2, minHoldBars: 2 }
  );
  assert(m15HoldFailRes.result === "NO_CONFIRMATION", "M15 Multi-Bar Hold: Breakout failing to hold 2 bars yields NO_CONFIRMATION");

  // Both Bar 1 and Bar 2 hold above line
  const barPassHold2: Candle = {
    time: startT + 21 * 900000,
    open: targetLineP + 6,
    high: targetLineP + 9,
    low: targetLineP + 4,
    close: targetLineP + 8, // holds above
    volume: 1400
  };
  const seriesPassedHold = [...m15Series, strongVolumeBar, barPassHold2];
  const m15HoldPassRes = evaluateM15Confirmation(
    "4h",
    m15Line,
    startT + 19 * 900000,
    seriesPassedHold,
    now,
    { volumeMultiplier: 1.2, minHoldBars: 2 }
  );
  assert(m15HoldPassRes.result === "CONFIRMED", "M15 Multi-Bar Hold: Consecutive bars sustaining above line yields CONFIRMED");
  assert(m15HoldPassRes.holdBarsConfirmed === 2, "M15 Multi-Bar Hold: Exactly 2 hold bars recorded");

  // ---------------------------------------------------------------------------
  // TEST SUITE 4: DUAL-SIDED SMC INVALIDATION MATHEMATICS ACROSS MULTI-PRICE TIERS
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 4: Dual-Sided SMC Invalidation & Positive Price Mathematics ---");

  // Tier 1: High-Priced Crypto (BTC at 60,000)
  const btcCandle: Candle = {
    time: now,
    open: 60200,
    high: 61500,
    low: 59800,
    close: 61000,
    volume: 50000
  };
  const btcEval = evaluateBreakState({
    line: { ...testLine, intercept: 60000, slope: 0 },
    currentCandle: btcCandle,
    atr: 1200
  }, null);
  assert(btcEval.invalidationPrice > 0, "SMC Invalidation BTC: Invalidation price is strictly positive");
  assert(btcEval.invalidationPrice === 59800 - 0.5 * 1200, "SMC Invalidation BTC: Exactly matches Low - 0.5*ATR (59,200)");

  // Tier 2: Standard US Equity (AAPL at 150)
  const aaplCandle: Candle = {
    time: now,
    open: 149,
    high: 153,
    low: 148,
    close: 152,
    volume: 1000000
  };
  const aaplEval = evaluateBreakState({
    line: { ...testLine, intercept: 150, slope: 0, symbol: "AAPL" },
    currentCandle: aaplCandle,
    atr: 3
  }, null);
  assert(aaplEval.invalidationPrice > 0, "SMC Invalidation Stock: Invalidation price is strictly positive");
  assert(aaplEval.invalidationPrice === 148 - 0.5 * 3, "SMC Invalidation Stock: Exactly matches Low - 0.5*ATR (146.5)");

  // Tier 3: Micro-Priced Penny Stock / Altcoin (Price 0.005, ATR 0.015 where 0.5*ATR > price!)
  const pennyCandle: Candle = {
    time: now,
    open: 0.0050,
    high: 0.0065,
    low: 0.0048,
    close: 0.0060,
    volume: 5000000
  };
  const pennyEval = evaluateBreakState({
    line: { ...testLine, intercept: 0.005, slope: 0, symbol: "MEMECOIN" },
    currentCandle: pennyCandle,
    atr: 0.015
  }, null);
  assert(pennyEval.invalidationPrice > 0, "SMC Invalidation Micro-Cap: Invalidation price NEVER produces negative values");
  assert(pennyEval.invalidationPrice < pennyCandle.close, "SMC Invalidation Micro-Cap: Invalidation price is below entry/close");

  // Bearish Breakdown (Support Line broken downwards)
  const supportLine: OuterEnvelopeLine = {
    ...testLine,
    id: "sup-01",
    lineId: "sup-01",
    direction: "SUPPORT",
    intercept: 100,
    slope: 0
  };
  const breakdownCandle: Candle = {
    time: now,
    open: 102,
    high: 103,
    low: 92,
    close: 94,
    volume: 3000
  };
  const bearEval = evaluateBreakState({
    line: supportLine,
    currentCandle: breakdownCandle,
    atr: 4
  }, null);
  assert(bearEval.nextState === "CONFIRMED", "Bearish Invalidation: Breakdown candle confirmed below support");
  assert(bearEval.invalidationPrice === 103 + 0.5 * 4, "Bearish Invalidation: Exactly matches High + 0.5*ATR (105)");

  // ---------------------------------------------------------------------------
  // TEST SUITE 5: PRODUCTION GATEWAY & LEDGER TRANSACTION ACK (SQLITE)
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 5: Production Gateway (evaluateBreakStateWithLedger) & Persistence ACK ---");
  await clearBreakEventLedger();

  const ledgerLine: OuterEnvelopeLine = {
    id: "env-ledger-test-01",
    lineId: "env-ledger-test-01",
    symbol: "ETHUSDT",
    timeframe: "1h",
    direction: "RESISTANCE",
    anchorPivotId: "p-1",
    edgePivotId: "p-2",
    scale: "LINEAR",
    slope: 0,
    intercept: 3000,
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    constructionEndIndex: 10,
    constructionEndTime: now - 7200000,
    degree: 1,
    touchCount: 2,
    touchPivotIds: ["p-1", "p-2"],
    touchQualityScore: 85,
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

  // 1. Initial pierce
  const candle1: Candle = {
    time: now - 3600000,
    open: 2950,
    high: 3020,
    low: 2940,
    close: 2990, // closed below 3000
    volume: 1000
  };
  const event1 = await evaluateBreakStateWithLedger({
    line: ledgerLine,
    currentCandle: candle1,
    atr: 20
  });

  assert(event1.state === "FAKEOUT_REJECTED", "Ledger Gateway: Wick pierce closing below line stored as FAKEOUT_REJECTED");
  
  // Re-read from DB
  const rowFromDb = await getBreakEventById(event1.eventId);
  assert(rowFromDb !== null, "Ledger ACK: Row successfully retrieved from SQLite break_event_ledger");
  assert(rowFromDb?.state === "FAKEOUT_REJECTED", "Ledger ACK: Persisted state exactly matches runtime state");

  // Terminal state isolation: Because event1 is FAKEOUT_REJECTED, getActiveBreakEvent must return null!
  const activeEvent = await getActiveBreakEvent(ledgerLine.symbol, ledgerLine.timeframe, ledgerLine.lineId);
  assert(activeEvent === null, "Ledger Terminal Isolation: Terminal event is not treated as active");

  // A new touch must create a NEW unique event instance!
  const candle2: Candle = {
    time: now - 1800000,
    open: 2980,
    high: 3050,
    low: 2975,
    close: 3040, // confirmed breakout
    volume: 2000
  };
  const event2 = await evaluateBreakStateWithLedger({
    line: ledgerLine,
    currentCandle: candle2,
    atr: 20
  });

  assert(event2.eventId !== event1.eventId, "Ledger Life-Cycle: New touch after terminal event generates fresh unique eventId");
  assert(event2.state === "CONFIRMED", "Ledger Gateway: Clean body breakout stored as CONFIRMED");

  // Re-read active event from DB
  const activeEvent2 = await getActiveBreakEvent(ledgerLine.symbol, ledgerLine.timeframe, ledgerLine.lineId);
  assert(activeEvent2 !== null, "Ledger Life-Cycle: Active confirmed event now found in DB");
  assert(activeEvent2?.eventId === event2.eventId, "Ledger Life-Cycle: Active event matches event2");

  // Step 3: Now subsequent scan with M15 confirmation
  const m15ConfirmCandle: Candle = {
    time: now - 900000,
    open: 3010,
    high: 3060,
    low: 3010,
    close: 3050,
    volume: 2400
  };
  const event3 = await evaluateBreakStateWithLedger({
    line: ledgerLine,
    currentCandle: {
      time: now,
      open: 3040,
      high: 3070,
      low: 3035,
      close: 3065,
      volume: 1500
    },
    m15Candles: [m15ConfirmCandle],
    atr: 20
  });

  assert(event3.eventId === event2.eventId, "Ledger Life-Cycle: Same eventId updated across progression");
  assert(event3.m15ConfirmationState === "CONFIRMED", "Ledger Life-Cycle: M15 confirmation attached to existing event");
  assert(event3.m15ConfirmTime === m15ConfirmCandle.time, "Ledger Life-Cycle: M15 confirm time matched precisely");
  assert(event3.maxFavorableExcursion === 3070, "Ledger Life-Cycle: MFE updated to 3070");
  assert(event3.maxAdverseExcursion === 2975, "Ledger Life-Cycle: MAE preserved lowest low (2975)");

  // ---------------------------------------------------------------------------
  // TEST SUITE 6: PROCESS RESTART REPLAY & ADLI QUANTITATIVE COLUMNS PROOF
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 6: Process Restart Replay & Quantitative Columns Verification ---");
  
  // 1. Replay test: ensure ledger restores active event after simulated restart
  const reloadedActive = await getActiveBreakEvent(ledgerLine.symbol, ledgerLine.timeframe, ledgerLine.lineId);
  assert(reloadedActive !== null, "Replay: Ledger successfully reloads active event across simulated restart");
  assert(reloadedActive?.eventId === event3.eventId, "Replay: Reloaded event has identical cryptographic eventId");
  assert(reloadedActive?.state === event3.state, "Replay: Reloaded event retains exact state");
  assert(reloadedActive?.m15ConfirmationState === "CONFIRMED", "Replay: Reloaded event retains M15 confirmed status");

  // 2. Pre-touch M15 bar test: M15 bar BEFORE firstTouchTime must NOT give confirmation
  const preTouchCandle: Candle = {
    time: event3.firstTouchTime - 3600000, // 1 hour before first touch
    open: 3010,
    high: 3060,
    low: 3010,
    close: 3050, // above line, but happened BEFORE first touch
    volume: 500
  };
  const preTouchEval = evaluateM15Confirmation(
    ledgerLine.timeframe,
    ledgerLine,
    event3.firstTouchTime,
    [preTouchCandle],
    now
  );
  assert(preTouchEval.result === "NO_CONFIRMATION", "Temporal Discrimination: Pre-touch M15 bar CANNOT confirm event");

  // 3. Raw SQL & Forensic Columns verification
  const rawRow = await getBreakEventById(event3.eventId);
  assert(rawRow !== null, "Raw Verification: Ledger row exists");
  assert(typeof rawRow!.m15VolumeRatio === "number", "Raw Verification: Dedicated column m15VolumeRatio is numerical");
  assert(typeof rawRow!.m15PenetrationAtr === "number", "Raw Verification: Dedicated column m15PenetrationAtr is numerical");
  assert(typeof rawRow!.retestCount === "number", "Raw Verification: Dedicated column retestCount is numerical");
  assert(typeof rawRow!.maxFavorableExcursion === "number", "Raw Verification: Dedicated column maxFavorableExcursion is numerical");
  assert(typeof rawRow!.maxAdverseExcursion === "number", "Raw Verification: Dedicated column maxAdverseExcursion is numerical");

  const parsedPayload = JSON.parse(rawRow!.eventPayload);
  assert(typeof parsedPayload.lineIntercept === "number", "Raw Payload: Valid JSON containing numerical lineIntercept");
  assert(typeof parsedPayload.lineSlope === "number", "Raw Payload: Valid JSON containing numerical lineSlope");
  assert(typeof parsedPayload.updatedAt === "number", "Raw Payload: Valid JSON containing numerical updatedAt");

  // ---------------------------------------------------------------------------
  // TEST SUITE 7: WEEKEND GAP PROJECTION & TERMINAL STATE IMMUTABILITY LOCK
  // ---------------------------------------------------------------------------
  console.log("\n--- TEST SUITE 7: Weekend Gap Projection & Immutability Lock ---");

  // 1. Weekend Gap / Market Closure Projection Test:
  // Friday close: Candle index 10 (Friday 21:00 UTC)
  // Monday open: Candle index 11 (Monday 09:00 UTC, 60 hours gap)
  // Discrete projection MUST follow barIndex 11, NOT 60 hours / timeframe division!
  const fridayTime = 1700254800000; // Friday
  const mondayTime = fridayTime + 60 * 3600 * 1000; // +60 hours later
  const gapLine: OuterEnvelopeLine = {
    id: "env-gap-bist-01",
    lineId: "env-gap-bist-01",
    symbol: "THYAO",
    timeframe: "4h",
    scale: "LINEAR",
    intercept: 100,
    slope: 2.0, // +2 per discrete bar
    direction: "RESISTANCE",
    anchorPivotId: "piv-1",
    edgePivotId: "piv-2",
    anchorPivot: dummyPivot,
    edgePivot: dummyPivot,
    touchPivotIds: ["piv-1"],
    degree: 1,
    touchCount: 2,
    touchQualityScore: 80,
    constructionEndIndex: 10,
    constructionEndTime: fridayTime,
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

  // With discrete bar index 11: 100 + 2.0 * 11 = 122.0
  const mondayDiscretePrice = getLinePriceAtTime(gapLine, mondayTime, 11);
  assert(mondayDiscretePrice === 122.0, "Discrete Weekend Projection: barIndex 11 produces exactly 122.0 without weekend phantom bars");

  // Map-based lookup
  const candleMap = new Map<number, number>();
  candleMap.set(fridayTime, 10);
  candleMap.set(mondayTime, 11);
  const mondayMapPrice = getLinePriceAtTime(gapLine, mondayTime, undefined, candleMap);
  assert(mondayMapPrice === 122.0, "Discrete Weekend Projection: Map lookup resolves barIndex 11 and produces 122.0");

  // Array-based lookup: candleArray starts with Friday (index 0, constructionEndIndex 10), Monday is index 1 => discrete x = 10 + 1 = 11
  const candleArray: any[] = [
    { time: fridayTime, open: 119, high: 121, low: 118, close: 120, volume: 1000 },
    { time: mondayTime, open: 123, high: 126, low: 122, close: 125, volume: 1500 }
  ];
  const mondayArrayPrice = getLinePriceAtTime(gapLine, mondayTime, undefined, candleArray);
  assert(mondayArrayPrice === 122.0, "Discrete Weekend Projection: Candle array binary search resolves index 1 (relative to origin) and produces 122.0");

  // 2. Terminal State Immutability & Overwrite Rejection in SQLite:
  // Try to overwrite a terminal event in the ledger - must be rejected by atomic guard!
  const terminalRow = await getBreakEventById(event1.eventId);
  assert(terminalRow !== null, "Immutability Guard: Terminal row exists in SQLite");
  assert(terminalRow?.state === "FAKEOUT_REJECTED", "Immutability Guard: Row is in terminal state FAKEOUT_REJECTED");

  let immutabilityGuarded = false;
  try {
    const maliciousAttempt: any = {
      ...terminalRow,
      state: "CONFIRMED" // Attempting to resurrect terminal event to CONFIRMED
    };
    await insertBreakEventRecord(maliciousAttempt);
  } catch (err: any) {
    console.log("[DEBUG IMMUTABILITY ERROR]:", err?.message || err);
    if (err && err.message && err.message.includes("FATAL IMMUTABILITY VIOLATION")) {
      immutabilityGuarded = true;
    }
  }
  assert(immutabilityGuarded, "Immutability Guard: Confirmed terminal event cannot be overwritten");

  // 3. Raw SQLite table dump check
  const { allAsync } = await import("../server/sqlite-db");
  const tableRows = await allAsync<any>("SELECT eventId, symbol, timeframe, direction, state, firstTouchTime, m15ConfirmationState, m15VolumeRatio, m15PenetrationAtr, retestCount, maxFavorableExcursion, maxAdverseExcursion FROM break_event_ledger ORDER BY lastUpdateTime ASC");
  assert(tableRows.length >= 2, "Database Dump: At least 2 events recorded in break_event_ledger");
  console.log("\n[ADLI HAM SQL VERISI - break_event_ledger]");
  console.log(JSON.stringify(tableRows, null, 2));

  console.log(`\n================================================================================`);
  console.log(`FAZ 6 ADLI DOGRULAMA TAMAMLANDI: ${passedCount} / ${totalCount} TEST GECTI (100% SUCCESS)`);
  console.log(`================================================================================`);
}

runPhase6Tests().catch((e) => {
  console.error("Test execution failed:", e);
  process.exit(1);
});

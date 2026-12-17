import { Candle, TechnicalIndicators } from './types';
import { findOperativeTrendlines, checkBOS, Trendline } from './trendline-solver';
import { evaluateMTF, calculateStructuralTargets } from './quant-engine';

function createDummyCandle(time: number, open: number, high: number, low: number, close: number, volume: number = 1000): Candle {
  return { time, open, high, low, close, volume };
}

async function runComprehensiveVerification() {
  console.log('================================================================');
  console.log('OLYMPUS PROTOCOL: ZERO-CUT PRICE ACTION BREAKOUT ENGINE AUDIT');
  console.log('================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, testName: string, details?: string) {
    totalTests++;
    if (condition) {
      passedTests++;
      console.log(`[PASS] ${testName}`);
    } else {
      console.error(`[FAIL] ${testName}`);
      if (details) console.error(`       -> ${details}`);
    }
  }

  // --------------------------------------------------------------------------
  // TEST 1: CONVEX HULL ZERO-CUT ENFORCEMENT
  // Trendlines must NEVER cut through candle bodies.
  // --------------------------------------------------------------------------
  console.log('--- TEST SUITE 1: Geometric Zero-Cut Validation ---');
  
  // Create 60 candles with a downward slope from index 10 to 40
  // Line connects High(10) = 100 to High(40) = 70. Slope = (70 - 100) / 30 = -1.0 per bar.
  // Line at index 25 is: 100 + (-1.0) * 15 = 85.
  const baseTime = Date.now() - 100 * 3600 * 1000;
  const zeroCutCandles: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    const t = baseTime + i * 3600 * 1000;
    // Standard baseline price oscillating around 50
    let o = 50, h = 55, l = 45, c = 50;
    if (i === 10) {
      o = 90; h = 100; l = 88; c = 95; // Pivot 1
    } else if (i === 40) {
      o = 65; h = 70; l = 62; c = 68; // Pivot 2
    } else if (i > 10 && i < 40) {
      // Keep well below line (85 max)
      o = 55; h = 60; l = 50; c = 55;
    } else if (i > 40) {
      o = 30; h = 35; l = 25; c = 30;
    }
    zeroCutCandles.push(createDummyCandle(t, o, h, l, c, 5000));
  }

  // Case 1A: Clean convex hull (no candle cuts the line)
  const resultClean = findOperativeTrendlines(zeroCutCandles, '4h');
  const resLine = resultClean.operativeResistance;
  assert(
    resLine !== null && resLine.type === 'RESISTANCE',
    'Convex Hull: Valid downward resistance found when zero bodies cut through'
  );

  // Case 1B: Introduce a candle body violation between Pivot 1 and Pivot 2
  // At index 25, line is at 85. Let's make candle 25 open at 86, close at 89 (body cuts right through 85).
  const violatingCandles: Candle[] = zeroCutCandles.map((c, idx) => {
    if (idx === 25) {
      return { ...c, open: 86, high: 92, low: 84, close: 89 };
    }
    return { ...c };
  });

  const resultViolating = findOperativeTrendlines(violatingCandles, '4h');
  const violLine = resultViolating.operativeResistance;
  // If a line connects 10 to 40, it must be rejected because index 25 cuts through it.
  const accepted10To40 = violLine !== null && violLine.point1.index === 10 && violLine.point2.index === 40;
  assert(
    !accepted10To40,
    'Convex Hull: Trendline that cuts through candle body at bar 25 is STRICTLY REJECTED'
  );

  // --------------------------------------------------------------------------
  // TEST 2: STRICT CANDLE BODY CLOSE BREAKOUT (BOS)
  // Wick crossing is NOT a breakout. Only close > line triggers BOS.
  // --------------------------------------------------------------------------
  console.log('\n--- TEST SUITE 2: Strict Body Close BOS Enforcement ---');

  if (resLine) {
    const atr = 3.0;
    const prevAtr = 3.0;
    
    // Line at index 59:
    const expectedLinePrice59 = resLine.point1.price + resLine.slope * (59 - resLine.point1.index);
    
    // Case 2A: Wick Pierces Above, but Body Closes Below
    const wickOnlyCandles = [...zeroCutCandles];
    wickOnlyCandles[59] = createDummyCandle(
      wickOnlyCandles[59].time,
      expectedLinePrice59 - 4, // open below
      expectedLinePrice59 + 5, // wick pierces well above
      expectedLinePrice59 - 5, // low below
      expectedLinePrice59 - 1, // close strictly below the line!
      10000
    );

    const bosWickOnly = checkBOS(wickOnlyCandles, resLine, atr, prevAtr, '4h');
    assert(
      !bosWickOnly.detected,
      'BOS Gatekeeper: HTF Wick piercing above trendline WITHOUT 15m confirmation is REJECTED'
    );

    // Case 2B: HTF Wick pierces, AND 15m candle closes above (Asymmetric Early Breakout)
    const m15Candles = [
       createDummyCandle(wickOnlyCandles[59].time + 15 * 60000, expectedLinePrice59 - 1, expectedLinePrice59 + 3, expectedLinePrice59 - 2, expectedLinePrice59 + 2)
    ];
    
    const bosAsymmetric = checkBOS(wickOnlyCandles, resLine, atr, prevAtr, '4h', m15Candles);
    assert(
      bosAsymmetric.detected && bosAsymmetric.direction === 'LONG',
      'BOS Gatekeeper: HTF Wick piercing + 15m body close CONFIRMS Asymmetric Early Breakout'
    );

    // Case 2C: Candle Body Closes Strictly Above the Line (Standard Breakout)
    const bodyCloseCandles = [...zeroCutCandles];
    bodyCloseCandles[59] = createDummyCandle(
      bodyCloseCandles[59].time,
      expectedLinePrice59 - 1, // open near line
      expectedLinePrice59 + 6, // high above
      expectedLinePrice59 - 2, // low
      expectedLinePrice59 + 3, // close strictly ABOVE the line!
      12000
    );

    const bosBodyClose = checkBOS(bodyCloseCandles, resLine, atr, prevAtr, '4h');
    assert(
      bosBodyClose.detected && bosBodyClose.direction === 'LONG',
      `BOS Gatekeeper: HTF Body close above trendline CONFIRMS standard breakout`
    );
  }

  // --------------------------------------------------------------------------
  // TEST 3: GATEKEEPER & ADDITIVE BOOSTER ARCHITECTURE IN evaluateMTF
  // --------------------------------------------------------------------------
  console.log('\n--- TEST SUITE 3: Gatekeeper & Booster Points Engine ---');

  // Scenario 3A: No Breakout across any timeframe -> GATE CLOSED!
  const neutralCandles: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    neutralCandles.push(createDummyCandle(baseTime + i * 3600000, 100, 102, 98, 100, 2000));
  }
  const mtfNoBreak = evaluateMTF(neutralCandles, neutralCandles, neutralCandles, neutralCandles, neutralCandles);
  assert(
    !mtfNoBreak.h4Setup.valid && mtfNoBreak.h4Setup.direction === null && mtfNoBreak.h4Setup.score === 0,
    'evaluateMTF: Gatekeeper is LOCKED when no breakout exists (valid=false, score=0)'
  );

  // Scenario 3B: Operative BOS Breakout Occurs -> Gate Opened, Base 50 awarded, Boosters applied!
  const h4WithBreakout = [...zeroCutCandles];
  const lastLinePrice = resLine ? resLine.point1.price + resLine.slope * (59 - resLine.point1.index) : 55;
  h4WithBreakout[59] = createDummyCandle(baseTime + 59 * 14400000, lastLinePrice - 1, lastLinePrice + 6, lastLinePrice - 2, lastLinePrice + 4, 15000);

  const mtfWithBreak = evaluateMTF(neutralCandles, neutralCandles, h4WithBreakout, neutralCandles, neutralCandles);
  console.log(`       Breakout Score: ${mtfWithBreak.h4Setup.score}, Direction: ${mtfWithBreak.h4Setup.direction}, valid: ${mtfWithBreak.h4Setup.valid}`);
  assert(
    mtfWithBreak.h4Setup.valid && mtfWithBreak.h4Setup.score >= 65 && mtfWithBreak.h4Setup.direction === 'LONG',
    `evaluateMTF: Gatekeeper opens upon breakout, base 50 awarded + boosters (Score: ${mtfWithBreak.h4Setup.score}/100, valid=${mtfWithBreak.h4Setup.valid})`
  );

  // --------------------------------------------------------------------------
  // TEST 4: TARGETS & RISK-TO-REWARD VALIDATION (SECTION 4.4 & EK A VAKA 6)
  // Targets must NEVER be negative, inverted, or mathematically invalid across all price scales
  // --------------------------------------------------------------------------
  console.log('\n--- TEST SUITE 4: Multi-Scale Structural Targets Non-Negative Validation ---');

  const priceScales = [
    { name: 'Micro-cap Crypto ($0.000025)', entry: 0.000025, inv: 0.000023, direction: 'LONG' as const },
    { name: 'Penny Stock ($1.20)', entry: 1.20, inv: 1.14, direction: 'LONG' as const },
    { name: 'Mid-Cap Stock ($175.50)', entry: 175.50, inv: 168.00, direction: 'LONG' as const },
    { name: 'Mega-Cap Crypto ($65,400)', entry: 65400, inv: 63800, direction: 'LONG' as const },
    { name: 'Short Setup ($88.00)', entry: 88.00, inv: 92.50, direction: 'SHORT' as const }
  ];

  const dummyIndicators: TechnicalIndicators = {
    operativeBOS: { detected: true, direction: 'LONG', level: 100, operativeLine: undefined, maturityMultiplier: 1.0 },
    trendlineBreak: { detected: true, type: 'BULLISH', strength: 0.95, level: 100, touches: 3 },
    rsi14: 58,
    rsiTriggerOffset: 0,
    rsiDivergence: { detected: true, type: 'BULLISH', strength: 'STRONG', pivotPrices: [90, 95], pivotRsi: [30, 45] },
    rsiTrendlineBreak: { detected: true, type: 'BULLISH' },
    structureBreak: { detected: true, type: 'BULLISH_CHOCH', brokenLevel: 100, breakCandleClose: 101, isBodyBreak: true, strength: 0.8 },
    liquiditySweep: { detected: true, sweptLevel: 96, sweepWickPrice: 94, type: 'BULLISH_SWEEP', quality: 'REAL_WICK', strength: 0.85, sweepCandleTime: 0 },
    fvgZone: { detected: true, top: 102, bottom: 99, midpoint: 100.5, mitigated: false, strength: 1.0 },
    diagonalTrend: { direction: 'BEARISH', lineSlope: -0.5, isBroken: true, brokenLevel: 100, touches: 3 },
    volumeProfilePOC: 100,
    relativeStrength: 65,
    ema21: 99,
    ema50: 97,
    emaAligned: true,
    macdHistogram: 0.8,
    vwap: 100,
    volumeExpansionRatio: 1.6,
    rvol: 1.5,
    vcpPattern: { detected: false, contractions: 0, volatilityDropRatio: 1.0 },
    exhaustion: { detected: false, scoreBonus: 0 }
  };

  for (const scale of priceScales) {
    // Generate 40 candles around the entry price
    const scaleCandles: Candle[] = [];
    for (let i = 0; i < 40; i++) {
      const p = scale.entry * (1 + (Math.sin(i / 3) * 0.05));
      scaleCandles.push(createDummyCandle(baseTime + i * 3600000, p, p * 1.01, p * 0.99, p, 10000));
    }

    const targets = calculateStructuralTargets(scaleCandles, scale.direction, scale.entry, scale.inv, dummyIndicators);
    
    const validPositive = targets.target1 > 0 && targets.target2 > 0 && targets.target3 > 0;
    const validOrdering = scale.direction === 'LONG'
      ? (targets.target1 > scale.entry && targets.target2 > targets.target1 && targets.target3 > targets.target2)
      : (targets.target1 < scale.entry && targets.target2 < targets.target1 && targets.target3 < targets.target2);
    const validRR = targets.rrRatio > 0;

    assert(
      validPositive && validOrdering && validRR,
      `Structural Targets: ${scale.name} -> T1: ${targets.target1.toFixed(6)}, T2: ${targets.target2.toFixed(6)}, T3: ${targets.target3.toFixed(6)}, R:R: ${targets.rrRatio.toFixed(2)}`
    );
  }

  console.log('\n================================================================');
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log(passedTests === totalTests ? '>>> ALL CHECKS PASSED WITH ZERO TOLERANCE <<<' : '>>> SOME CHECKS FAILED <<<');
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runComprehensiveVerification().catch(err => {
  console.error('Fatal error running verification:', err);
  process.exit(1);
});

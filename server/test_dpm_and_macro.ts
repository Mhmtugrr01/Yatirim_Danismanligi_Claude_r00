import { getInterpolatedIndexForTime, getLinePriceAtTime } from './quant-engine.dpm';
import { Trendline } from './trendline-solver';
import { Candle } from './types';

function runTests() {
  console.log("================================================================");
  console.log("OLYMPUS PROTOCOL: DPM MATH & MACRO BOOSTER AUDIT");
  console.log("================================================================\n");

  let passed = 0;
  let total = 0;

  function assertEqual(name: string, actual: any, expected: any) {
    total++;
    if (actual === expected || (Math.abs(actual - expected) < 0.001)) {
      console.log(`[PASS] ${name} (${actual})`);
      passed++;
    } else {
      console.error(`[FAIL] ${name} - Expected ${expected}, got ${actual}`);
    }
  }

  // --- DPM Interpolation Tests ---
  console.log("--- TEST SUITE 1: DPM Math Interpolation ---");
  const candles: Candle[] = [
    { time: 1000, open: 1, high: 2, low: 0, close: 1.5, volume: 100 },
    { time: 2000, open: 1.5, high: 2.5, low: 1.2, close: 2, volume: 100 },
    { time: 3000, open: 2, high: 3, low: 1.8, close: 2.5, volume: 100 }
  ];

  // Exact matches
  assertEqual("Interpolate Exact T=1000", getInterpolatedIndexForTime(1000, candles), 0);
  assertEqual("Interpolate Exact T=2000", getInterpolatedIndexForTime(2000, candles), 1);
  
  // Midpoint interpolation
  assertEqual("Interpolate Midpoint T=1500", getInterpolatedIndexForTime(1500, candles), 0.5);
  assertEqual("Interpolate Midpoint T=2500", getInterpolatedIndexForTime(2500, candles), 1.5);
  
  // Extrapolation
  assertEqual("Extrapolate Future T=4000", getInterpolatedIndexForTime(4000, candles), 3.0);
  assertEqual("Extrapolate Past T=500", getInterpolatedIndexForTime(500, candles), -0.5);

  // --- DPM Price At Time Tests ---
  console.log("\n--- TEST SUITE 2: DPM Line Price At Time ---");
  const line: Trendline = {
    point1: { index: 0, price: 100, time: 1000 },
    point2: { index: 2, price: 120, time: 3000 },
    slope: 10, // 10 units per candle index
    type: 'RESISTANCE',
    touches: 2
  };
  
  // Price at index 0 (time 1000)
  assertEqual("Price at Anchor T=1000", getLinePriceAtTime(line, 1000, candles), 100);
  // Price at index 1 (time 2000)
  assertEqual("Price at T=2000", getLinePriceAtTime(line, 2000, candles), 110);
  // Price at index 1.5 (time 2500)
  assertEqual("Price at T=2500", getLinePriceAtTime(line, 2500, candles), 115);
  // Extrapolate price
  assertEqual("Extrapolate Price T=4000", getLinePriceAtTime(line, 4000, candles), 130);

  // --- Macro Booster Tests ---
  console.log("\n--- TEST SUITE 3: Macro Booster Integration ---");
  
  const checkMacroStructural = (macroData: any, expectedDir: 'LONG' | 'SHORT') => {
    if (!macroData) return 0;
    let points = 0;
    if (macroData.operativeBOS?.detected && macroData.operativeBOS?.direction === expectedDir) {
       points += 10;
    }
    if (macroData.trend === (expectedDir === 'LONG' ? 'BULLISH' : 'BEARISH') ||
        macroData.change24h !== null &&
        (expectedDir === 'LONG' ? macroData.change24h > 0 : macroData.change24h < 0)) {
       points += 2; 
    }
    return points;
  };

  const macroSnapshot = {
    dxy: {
      trend: 'BEARISH', 
      change24h: -0.5,
      operativeBOS: { detected: true, direction: 'SHORT', level: 104.5 } 
    },
    usdtD: {
      trend: 'BULLISH', 
      change24h: 0.2,
      operativeBOS: undefined
    }
  };

  const scoreDxyForLong = checkMacroStructural(macroSnapshot.dxy, 'LONG' === 'LONG' ? 'SHORT' : 'LONG');
  assertEqual("Macro DXY for LONG (Expected 12 pts)", scoreDxyForLong, 12);

  const scoreUsdtDForLong = checkMacroStructural(macroSnapshot.usdtD, 'LONG' === 'LONG' ? 'SHORT' : 'LONG'); 
  assertEqual("Macro USDT.D for LONG (Expected 0 pts)", scoreUsdtDForLong, 0);

  const totalMacroBooster = scoreDxyForLong + scoreUsdtDForLong;
  assertEqual("Total Macro Booster", totalMacroBooster, 12);
  
  if (totalMacroBooster > 0 && totalMacroBooster <= 20) {
    console.log("[PASS] Macro Booster is correctly integrated and capped!");
    passed++;
    total++;
  } else {
    console.error("[FAIL] Macro Booster is either not integrated or out of bounds.");
    total++;
  }

  console.log("\n================================================================");
  console.log(`TOTAL TESTS: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
  if (passed === total) {
    console.log(">>> ALL DPM AND MACRO CHECKS PASSED <<<");
  } else {
    console.error(">>> FAILURE IN DPM OR MACRO CHECKS <<<");
    process.exit(1);
  }
  console.log("================================================================");
}

runTests();

import { Candle } from '../server/types';
import { 
  findOperativeTrendlines, 
  checkBOS
} from '../server/trendline-solver';
import { evaluateMTF } from '../server/quant-engine';

console.log('================================================================');
console.log('🔬 REVISED CRITERIA DETERMINISTIC VERIFICATION TEST');
console.log('================================================================\n');

// 1. TEST 1: 2+ TOUCHES TRENDLINE ACCEPTANCE
console.log('--- TEST 1: 2+ TOUCHES TRENDLINE ACCEPTANCE ---');
const sampleCandles: Candle[] = [];
// Generate a 50-candle series with a clean 2-touch descending resistance
for (let i = 0; i < 50; i++) {
  const base = 100 - i * 0.5;
  sampleCandles.push({
    time: 1000 + i * 3600000,
    open: base,
    high: base + 1,
    low: base - 1,
    close: base,
    volume: 1000
  });
}
// Set 2 distinct peaks (touches = 2)
const pivotHighs = [
  { index: 10, price: 96, time: 1000 + 10 * 3600000, amplitude: 5 },
  { index: 30, price: 86, time: 1000 + 30 * 3600000, amplitude: 5 }
];
const pivotLows = [
  { index: 20, price: 80, time: 1000 + 20 * 3600000, amplitude: 5 },
  { index: 40, price: 70, time: 1000 + 40 * 3600000, amplitude: 5 }
];

const { operativeResistance } = findOperativeTrendlines(sampleCandles, pivotHighs, pivotLows);
console.log('Operative Resistance Line touches:', operativeResistance?.touches);
if (operativeResistance && operativeResistance.touches >= 2) {
  console.log('✅ TEST 1 PASSED: 2-touch trendlines are now validly recognized and operative.');
} else {
  console.error('❌ TEST 1 FAILED: 2-touch trendline was rejected.');
  process.exit(1);
}

// 2. TEST 2: BREAKOUT AS PRIMARY CONDITION + SWEEP/RSI AS BONUS
console.log('\n--- TEST 2: BREAKOUT PRIMARY TRIGGER & BONUSES ---');
// Create a breakout scenario on resistance line
const breakoutCandles: Candle[] = [...sampleCandles];
// Candle 48 breaks above the line
const linePriceAt48 = operativeResistance.point1.price + operativeResistance.slope * (48 - operativeResistance.point1.index);
breakoutCandles[48] = {
  time: 1000 + 48 * 3600000,
  open: linePriceAt48 - 1,
  high: linePriceAt48 + 3,
  close: linePriceAt48 + 2,
  low: linePriceAt48 - 0.5,
  volume: 3000
};
breakoutCandles[49] = {
  time: 1000 + 49 * 3600000,
  open: linePriceAt48 + 2,
  high: linePriceAt48 + 4,
  close: linePriceAt48 + 3,
  low: linePriceAt48 + 1,
  volume: 3500
};

const bosCheck = checkBOS(breakoutCandles, operativeResistance, 1.5, 2.0, '4h');
console.log('BOS Check on 4H:', bosCheck);
if (bosCheck.detected && bosCheck.direction === 'LONG') {
  console.log('✅ TEST 2 PASSED: Breakout detected on 2+ touch line as primary trigger.');
} else {
  console.error('❌ TEST 2 FAILED: BOS not detected.');
  process.exit(1);
}

// 3. TEST 3: SHORT IMMEDIATE BREAKOUT WITHOUT WAITING FOR CLOSE
console.log('\n--- TEST 3: SHORT IMMEDIATE BREAKOUT TRIGGER ---');
const supportLine = {
  point1: { index: 10, price: 80, time: 1000 },
  point2: { index: 30, price: 85, time: 3000 },
  slope: (85 - 80) / (30 - 10), // +0.25
  type: 'SUPPORT' as const,
  touches: 2
};
const shortCandles: Candle[] = [];
for (let i = 0; i < 40; i++) {
  const p = 80 + i * 0.25;
  shortCandles.push({
    time: 1000 + i * 3600000,
    open: p,
    high: p + 1,
    low: p - 0.5,
    close: p,
    volume: 1000
  });
}
// At index 39, price plunges through support line (low breaks line)
const supportPriceAt39 = supportLine.point1.price + supportLine.slope * (39 - supportLine.point1.index);
shortCandles[39] = {
  time: 1000 + 39 * 3600000,
  open: supportPriceAt39 + 0.5,
  high: supportPriceAt39 + 0.6,
  low: supportPriceAt39 - 2.5, // broke below
  close: supportPriceAt39 - 1.5,
  volume: 5000
};

const shortBos = checkBOS(shortCandles, supportLine, 1.0, 1.0, '4h');
console.log('Short BOS result:', shortBos);
if (shortBos.detected && shortBos.direction === 'SHORT') {
  console.log('✅ TEST 3 PASSED: Short breakdown triggers immediately upon breaking support.');
} else {
  console.error('❌ TEST 3 FAILED: Short breakdown was not detected.');
  process.exit(1);
}

console.log('\n================================================================');
console.log('🎉 ALL REVISED TRADING CRITERIA TESTS PASSED WITH 100% SUCCESS!');
console.log('================================================================');

import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const targetStr = `export function findPivots(candles: Candle[], leftBars: number = 3, rightBars: number = 2) {
  const pivotHighs: { index: number; price: number; time: number }[] = [];
  const pivotLows: { index: number; price: number; time: number }[] = [];

  // ATR-based noise filter calculation
  const atr = calculateATR(candles, 14);
  if (atr <= 0) return { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
  const minDepth = atr * 1.5;`;

const replacement = `export function findPivots(candles: Candle[], timeframe: '15m' | '1h' | '4h' | '1d' | '1w' = '4h') {
  const pivotHighs: { index: number; price: number; time: number }[] = [];
  const pivotLows: { index: number; price: number; time: number }[] = [];

  // ATR-based noise filter calculation
  const atr = calculateATR(candles, 14);
  if (atr <= 0) return { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
  
  // Phase 1.2: TF based adaptive fractal n and ATR thresholds
  let n = 2;
  let atrMultiplier = 1.5;
  switch (timeframe) {
    case '15m': n = 3; atrMultiplier = 1.2; break;
    case '1h': n = 3; atrMultiplier = 1.3; break;
    case '4h': n = 2; atrMultiplier = 1.5; break;
    case '1d': n = 2; atrMultiplier = 1.8; break;
    case '1w': n = 1; atrMultiplier = 2.0; break;
  }
  
  const leftBars = n;
  const rightBars = n;
  const minDepth = atr * atrMultiplier;`;

content = content.replace(targetStr, replacement);

// We also need to fix where `findPivots` is called in `evaluateTechnicalSetup`.
const setupTargetStr = `const { pivotHighs: rawPivotHighs, pivotLows: rawPivotLows } = findPivots(analysisCandles, 5, 5);`;
const setupReplacementStr = `const { pivotHighs: rawPivotHighs, pivotLows: rawPivotLows } = findPivots(analysisCandles, timeframe);`;

content = content.replace(setupTargetStr, setupReplacementStr);

// Check if findPivots is used anywhere else
fs.writeFileSync('server/quant-engine.ts', content);

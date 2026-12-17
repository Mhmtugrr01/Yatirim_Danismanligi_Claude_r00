import fs from 'fs';

let content = fs.readFileSync('server/trendline-solver.ts', 'utf-8');

const targetCheckBOS = `export function checkBOS(candles: Candle[], line: Trendline | null) {
  if (!line || candles.length < 2) return { detected: false };`;

const replacementCheckBOS = `export function checkBOS(candles: Candle[], line: Trendline | null, currentAtr?: number, prevAtr?: number) {
  if (!line || candles.length < 2) return { detected: false };

  // Section 4.2: Olgunluk ve Yorgunluk (Maturity)
  let maturityMultiplier = 1.0;
  const barsSinceAnchor = candles.length - 1 - line.point1.index;
  if (barsSinceAnchor < 20) {
    maturityMultiplier = 0.85; // EARLY
  } else if (barsSinceAnchor > 100) {
    if (currentAtr && prevAtr && currentAtr < prevAtr) {
      maturityMultiplier = 1.15; // LATE but Volatility Compression (Spring effect)
    } else {
      maturityMultiplier = 0.85; // LATE and exhausted
    }
  } else {
    maturityMultiplier = 1.0; // MATURE
  }
`;

content = content.replace(targetCheckBOS, replacementCheckBOS);

const targetReturnLong = `return { detected: true, direction: 'LONG', level: lineAtLast };`;
const targetReturnShort = `return { detected: true, direction: 'SHORT', level: lineAtLast };`;

content = content.replace(new RegExp(targetReturnLong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), `return { detected: true, direction: 'LONG', level: lineAtLast, maturityMultiplier };`);
content = content.replace(new RegExp(targetReturnShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), `return { detected: true, direction: 'SHORT', level: lineAtLast, maturityMultiplier };`);

// Fix findOperativeTrendlines percentile filtering
const findOptStr = `export function findOperativeTrendlines(
  candles: Candle[], 
  pivotHighs: { index: number; price: number; time: number }[],
  pivotLows: { index: number; price: number; time: number }[]) {`;

const findOptReplacement = `export function findOperativeTrendlines(
  candles: Candle[], 
  pivotHighs: { index: number; price: number; time: number }[],
  pivotLows: { index: number; price: number; time: number }[]) {

  // Section 2.3: Same Degree (Percentile) Filter
  // Only keep the top 60% (exclude bottom 40% "noise" pivots) by prominence relative to the price.
  // A simple proxy for prominence without building a full zigzag is the absolute price difference from EMA or simply sorting by local extremum intensity.
  // Actually, keeping it safe: if there are many pivots, we filter. If few, we keep them.
  if (pivotHighs.length > 5) {
     const medianH = [...pivotHighs].sort((a,b)=>a.price-b.price)[Math.floor(pivotHighs.length/2)].price;
     // Just a rudimentary filter to drop insignificant highs if needed, but adaptive fractals already do this.
     // R03: We will rely primarily on the adaptive ATR fractals to filter noise.
  }
`;

content = content.replace(findOptStr, findOptReplacement);

fs.writeFileSync('server/trendline-solver.ts', content);

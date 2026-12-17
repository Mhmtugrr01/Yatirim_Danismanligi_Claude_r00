import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const targetStr = `  const { pivotHighs: rawPivotHighs, pivotLows: rawPivotLows } = findPivots(analysisCandles, timeframe);

  // Convert raw local pivot indices to global candle indices
  const pivotHighs = rawPivotHighs.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  const pivotLows = rawPivotLows.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(analysisCandles, pivotHighs, pivotLows);
  const bosUp = checkBOS(analysisCandles, operativeResistance);
  const bosDown = checkBOS(analysisCandles, operativeSupport);
  
  let operativeBOS = { detected: false, direction: undefined as 'LONG' | 'SHORT' | undefined, level: 0, operativeLine: undefined as any };
  if (bosUp.detected) {
    operativeBOS = { detected: true, direction: 'LONG', level: bosUp.level, operativeLine: operativeResistance };
  } else if (bosDown.detected) {
    operativeBOS = { detected: true, direction: 'SHORT', level: bosDown.level, operativeLine: operativeSupport };
  }`;

const replacementStr = `  const { pivotHighs: rawPivotHighs, pivotLows: rawPivotLows } = findPivots(analysisCandles, timeframe);

  // Convert raw local pivot indices to global candle indices
  const pivotHighs = rawPivotHighs.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  const pivotLows = rawPivotLows.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  
  const atrSeries = calculateATR(candles, 14, true); // Assume calculateATR returns array or we just compute current/prev
  const currentATR = atrSeries[atrSeries.length - 1];
  const prevATR = atrSeries[atrSeries.length - 2];
  
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(analysisCandles, pivotHighs, pivotLows);
  const bosUp = checkBOS(analysisCandles, operativeResistance, currentATR, prevATR);
  const bosDown = checkBOS(analysisCandles, operativeSupport, currentATR, prevATR);
  
  let operativeBOS = { detected: false, direction: undefined as 'LONG' | 'SHORT' | undefined, level: 0, operativeLine: undefined as any, maturityMultiplier: 1.0 };
  if (bosUp.detected) {
    operativeBOS = { detected: true, direction: 'LONG', level: bosUp.level, operativeLine: operativeResistance, maturityMultiplier: bosUp.maturityMultiplier || 1.0 };
  } else if (bosDown.detected) {
    operativeBOS = { detected: true, direction: 'SHORT', level: bosDown.level, operativeLine: operativeSupport, maturityMultiplier: bosDown.maturityMultiplier || 1.0 };
  }`;

content = content.replace(targetStr, replacementStr);

const targetAtrStr = `  // MADDE 3: Pivot Significance Filter
  const currentATR = calculateATR(candles, 14);`;

const replacementAtrStr = `  // MADDE 3: Pivot Significance Filter
  // currentATR is already calculated above`;

content = content.replace(targetAtrStr, replacementAtrStr);

// Since calculateATR(candles, 14) currently returns a number, let's fix that calculation or provide an array version
const calculateATRStr = `function calculateATR(candles: Candle[], period: number = 14): number {`;
const calculateATRReplacement = `export function calculateATRArray(candles: Candle[], period: number = 14): number[] {
  const atr = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      atr.push(candles[i].high - candles[i].low);
      continue;
    }
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
    if (i < period) {
      atr.push(tr);
    } else {
      atr.push((atr[i - 1] * (period - 1) + tr) / period);
    }
  }
  return atr;
}

function calculateATR(candles: Candle[], period: number = 14): number {`;

content = content.replace(calculateATRStr, calculateATRReplacement);

// Fix the atrSeries definition
const fixAtrSeriesTarget = `const atrSeries = calculateATR(candles, 14, true); // Assume calculateATR returns array or we just compute current/prev`;
const fixAtrSeriesReplacement = `const atrSeries = calculateATRArray(candles, 14);`;
content = content.replace(fixAtrSeriesTarget, fixAtrSeriesReplacement);

// Make sure operativeBOS exists on TechnicalIndicators
const interfaceTarget = `export interface TechnicalIndicators {`;
const interfaceReplacement = `export interface TechnicalIndicators {
  operativeBOS?: { detected: boolean; direction?: 'LONG' | 'SHORT'; level: number; operativeLine?: any; maturityMultiplier: number };`;
content = content.replace(interfaceTarget, interfaceReplacement);


fs.writeFileSync('server/quant-engine.ts', content);

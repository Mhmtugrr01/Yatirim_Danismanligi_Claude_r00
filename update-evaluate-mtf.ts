import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const targetStr = `export function evaluateMTF(
  weeklyCandles: Candle[],
  dailyCandles: Candle[],
  h4Candles: Candle[],
  h1Candles: Candle[],
  m15Candles: Candle[] = []
): MultiTimeframeAnalysis {
  const dailyIndicators = evaluateTechnicalSetup(dailyCandles);
  const h4Indicators = evaluateTechnicalSetup(h4Candles);
  const h1Indicators = evaluateTechnicalSetup(h1Candles);
  const m15Indicators = m15Candles && m15Candles.length > 0 ? evaluateTechnicalSetup(m15Candles) : h1Indicators; // Fallback to 1H if 15m is missing`;

const replacement = `import { cleanCandles } from './z-score';

export function evaluateMTF(
  weeklyCandles: Candle[],
  dailyCandles: Candle[],
  h4Candles: Candle[],
  h1Candles: Candle[],
  m15Candles: Candle[] = []
): MultiTimeframeAnalysis {
  const cleanWeekly = cleanCandles(weeklyCandles);
  const cleanDaily = cleanCandles(dailyCandles);
  const cleanH4 = cleanCandles(h4Candles);
  const cleanH1 = cleanCandles(h1Candles);
  const cleanM15 = m15Candles.length > 0 ? cleanCandles(m15Candles) : [];

  const weeklyIndicators = evaluateTechnicalSetup(cleanWeekly, '1w');
  const dailyIndicators = evaluateTechnicalSetup(cleanDaily, '1d');
  const h4Indicators = evaluateTechnicalSetup(cleanH4, '4h');
  const h1Indicators = evaluateTechnicalSetup(cleanH1, '1h');
  const m15Indicators = cleanM15.length > 0 ? evaluateTechnicalSetup(cleanM15, '15m') : h1Indicators; // Fallback to 1H if 15m is missing`;

// We also need to make sure the import is at the top. Let's just do it directly.
content = content.replace(targetStr, replacement);
fs.writeFileSync('server/quant-engine.ts', content);

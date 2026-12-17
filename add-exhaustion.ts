import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const targetStr = `export function evaluateTechnicalSetup(candles: Candle[], timeframe: '15m' | '1h' | '4h' | '1d' | '1w' = '4h'): TechnicalIndicators {`;

const exhaustionFn = `export function evaluateExhaustion(candles: Candle[], ema21Series: number[]): { detected: boolean; direction?: 'BULLISH' | 'BEARISH'; scoreBonus: number } {
  if (candles.length < 20) return { detected: false, scoreBonus: 0 };
  
  const lastCandle = candles[candles.length - 1];
  
  // Calculate average volume
  const volWindow = candles.slice(-20, -1);
  const avgVol = volWindow.reduce((s, c) => s + (c.volume || 0), 0) / 19;
  
  const currentVol = lastCandle.volume || 0;
  const isHighVol = currentVol >= avgVol * 1.5;
  
  // Wick/Body exhaustion (pinbar/doji with long wick)
  const body = Math.abs(lastCandle.close - lastCandle.open);
  const totalRange = lastCandle.high - lastCandle.low;
  
  if (!isHighVol || body === 0 || totalRange === 0) return { detected: false, scoreBonus: 0 };

  const upperWick = lastCandle.high - Math.max(lastCandle.close, lastCandle.open);
  const lowerWick = Math.min(lastCandle.close, lastCandle.open) - lastCandle.low;

  let direction: 'BULLISH' | 'BEARISH' | undefined;
  
  // Cascade exhaustion (BULLISH signal: heavy selling exhausted, long lower wick)
  if (lowerWick >= body * 1.5 && lastCandle.close < ema21Series[ema21Series.length - 1]) {
    direction = 'BULLISH';
  } 
  // BEARISH signal: heavy buying exhausted, long upper wick
  else if (upperWick >= body * 1.5 && lastCandle.close > ema21Series[ema21Series.length - 1]) {
    direction = 'BEARISH';
  }

  // Check parabolic context
  let parabolicBonus = 0;
  if (direction) {
    const distToEma = Math.abs(lastCandle.close - ema21Series[ema21Series.length - 1]);
    const avgRange = volWindow.reduce((s, c) => s + (c.high - c.low), 0) / 19;
    if (distToEma > avgRange * 2.5) {
      parabolicBonus = 5; // Extreme distance from EMA
    }
  }

  if (direction) {
    return { detected: true, direction, scoreBonus: 5 + parabolicBonus };
  }

  return { detected: false, scoreBonus: 0 };
}

export function evaluateTechnicalSetup(candles: Candle[], timeframe: '15m' | '1h' | '4h' | '1d' | '1w' = '4h'): TechnicalIndicators {`;

content = content.replace(targetStr, exhaustionFn);

fs.writeFileSync('server/quant-engine.ts', content);

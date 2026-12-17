import { Candle } from './server/types';

export function evaluateTrailingExit(candles: Candle[], isLong: boolean): { isBroken: boolean; lineLevel: number } {
  if (candles.length < 20) return { isBroken: false, lineLevel: 0 };
  const lookbackSize = Math.min(candles.length, 150);
  const lookbackStart = candles.length - lookbackSize;

  if (isLong) {
    let minIdx = lookbackStart;
    let minPrice = candles[minIdx].low;
    for (let i = lookbackStart + 1; i < candles.length - 1; i++) {
      if (candles[i].low < minPrice) {
        minPrice = candles[i].low;
        minIdx = i;
      }
    }

    let bestSupSurvival = 0;
    let bestLine = null;

    for (let i = minIdx; i < candles.length - 1; i++) {
      for (let j = i + 1; j < candles.length - 1; j++) {
        const slope = (candles[j].low - candles[i].low) / (j - i);
        if (slope < 0) continue; 

        let isClipped = false;
        for (let k = i + 1; k < j; k++) {
          const linePrice = candles[i].low + slope * (k - i);
          if (candles[k].low < linePrice - 0.0001) {
            isClipped = true;
            break;
          }
        }

        if (!isClipped) {
          let surviveIdx = j;
          for (let k = j + 1; k < candles.length; k++) {
            const linePrice = candles[i].low + slope * (k - i);
            if (candles[k].low < linePrice - 0.0001) {
              break;
            }
            surviveIdx = k;
          }
          const survivalLength = surviveIdx - i;
          if (survivalLength > bestSupSurvival) {
            bestSupSurvival = survivalLength;
            bestLine = { p1: i, p2: j, slope, surviveIdx };
          }
        }
      }
    }

    if (bestLine) {
      const lastCandle = candles[candles.length - 1];
      const linePrice = candles[bestLine.p1].low + bestLine.slope * (candles.length - 1 - bestLine.p1);
      if (lastCandle.close < linePrice) {
        return { isBroken: true, lineLevel: linePrice };
      }
    }
  } else {
    // SHORT logic
    let maxIdx = lookbackStart;
    let maxPrice = candles[maxIdx].high;
    for (let i = lookbackStart + 1; i < candles.length - 1; i++) {
      if (candles[i].high > maxPrice) {
        maxPrice = candles[i].high;
        maxIdx = i;
      }
    }

    let bestResSurvival = 0;
    let bestLine = null;

    for (let i = maxIdx; i < candles.length - 1; i++) {
      for (let j = i + 1; j < candles.length - 1; j++) {
        const slope = (candles[j].high - candles[i].high) / (j - i);
        if (slope > 0) continue; 

        let isClipped = false;
        for (let k = i + 1; k < j; k++) {
          const linePrice = candles[i].high + slope * (k - i);
          if (candles[k].high > linePrice + 0.0001) {
            isClipped = true;
            break;
          }
        }

        if (!isClipped) {
          let surviveIdx = j;
          for (let k = j + 1; k < candles.length; k++) {
            const linePrice = candles[i].high + slope * (k - i);
            if (candles[k].high > linePrice + 0.0001) {
              break;
            }
            surviveIdx = k;
          }
          const survivalLength = surviveIdx - i;
          if (survivalLength > bestResSurvival) {
            bestResSurvival = survivalLength;
            bestLine = { p1: i, p2: j, slope, surviveIdx };
          }
        }
      }
    }

    if (bestLine) {
      const lastCandle = candles[candles.length - 1];
      const linePrice = candles[bestLine.p1].high + bestLine.slope * (candles.length - 1 - bestLine.p1);
      if (lastCandle.close > linePrice) {
        return { isBroken: true, lineLevel: linePrice };
      }
    }
  }

  return { isBroken: false, lineLevel: 0 };
}

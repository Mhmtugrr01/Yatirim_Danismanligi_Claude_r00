import { Candle } from './types';
import { findOperativeTrendlines, Trendline } from './trendline-solver';
import { getSingleWilderATR } from './utils/math';
import { optionalFinite } from './utils/integrity';

export interface DPMExitResult {
  shouldReduceWeight: boolean;
  shouldSell50: boolean;
  shouldSell100: boolean;
  reason: string;
  rationaleTr?: string;
  supportLine?: Trendline;
  lineLevel?: number;
  throttle?: boolean;
}

/**
 * Section 4.1: Pullback vs. Reversal 4-Criteria Gateway for Short signals after 4h support break
 * Criteria:
 * 1. 4H closed below support
 * 2. 1H RSI < 45
 * 3. Break volume > 1.2x 20-bar average
 * 4. Retracement to broken level did not exceed broken level by > 0.5x ATR
 */
export function evaluatePullbackVsReversal(
  candles4H: Candle[],
  candles1H: Candle[],
  brokenLevel: number,
  h4Atr: number
): { isTrueReversal: boolean; criteriaMet: number; details: string } {
  if (candles4H.length < 2 || candles1H.length < 20) {
    return { isTrueReversal: false, criteriaMet: 0, details: 'Yetersiz bar verisi' };
  }

  const last4H = candles4H[candles4H.length - 1];
  let criteriaMet = 0;

  // 1. 4H closed below support
  const c1 = last4H.close < brokenLevel;
  if (c1) criteriaMet++;

  // 2. 1H RSI < 45
  let c2 = false;
  const recent1H = candles1H.slice(-14);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < recent1H.length; i++) {
    const diff = recent1H[i].close - recent1H[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const rs = losses === 0 ? 100 : gains / losses;
  const rsi1H = 100 - (100 / (1 + rs));
  if (rsi1H < 45) {
    c2 = true;
    criteriaMet++;
  }

  // 3. Break volume > 1.2x 20-bar average. Missing volume is not 0.
  let c3 = false;
  const volWindow = candles4H.slice(-21, -1);
  const volValues = volWindow.map((c) => optionalFinite(c.volume));
  const breakVol = optionalFinite(last4H.volume);
  if (breakVol !== null && volValues.length > 0 && !volValues.some((v) => v === null)) {
    const avgVol =
      volValues.reduce((s, v) => s + (v as number), 0) / volValues.length;
    if (avgVol > 0 && breakVol >= avgVol * 1.2) {
      c3 = true;
      criteriaMet++;
    }
  }

  // 4. Retracement to broken level did not exceed broken level by > 0.5x ATR
  let c4 = false;
  const maxRetrace = last4H.high;
  if (maxRetrace <= brokenLevel + (h4Atr * 0.5)) {
    c4 = true;
    criteriaMet++;
  }

  const isTrueReversal = criteriaMet >= 4;
  return {
    isTrueReversal,
    criteriaMet,
    details: `4H Kapanış: ${c1 ? '✓' : '✗'}, 1H RSI<45: ${c2 ? '✓' : '✗'} (${rsi1H.toFixed(1)}), Hacim>1.2x: ${c3 ? '✓' : '✗'}, Retrace<=0.5ATR: ${c4 ? '✓' : '✗'}`
  };
}

/**
 * Section 4.2: Cascade/Throttle Proximity Check
 * If price approaches higher timeframe major operative level within 1.5x ATR,
 * activate TRIM_THROTTLE to prevent false cascading exits.
 */
export function evaluateHTFThrottle(
  currentPrice: number,
  htfOperativeLevel: number,
  atr: number
): { throttle: boolean; distanceInATR: number } {
  if (atr <= 0 || htfOperativeLevel <= 0) return { throttle: false, distanceInATR: 999 };
  const dist = Math.abs(currentPrice - htfOperativeLevel);
  const distanceInATR = dist / atr;
  return {
    throttle: distanceInATR <= 1.5,
    distanceInATR
  };
}

// Map any timestamp to the fractional index space of the reference (HTF) candles
export function getInterpolatedIndexForTime(time: number, candles: Candle[]): number {
  if (candles.length === 0) return 0;
  if (time <= candles[0].time) {
    let avgMsPerBar = 3600000;
    if (candles.length > 1) {
       avgMsPerBar = (candles[candles.length - 1].time - candles[0].time) / (candles.length - 1);
    }
    return (time - candles[0].time) / avgMsPerBar;
  }
  
  if (time >= candles[candles.length - 1].time) {
    const last = candles[candles.length - 1];
    let avgMsPerBar = 3600000; // fallback to 1H
    if (candles.length > 1) {
       avgMsPerBar = (candles[candles.length - 1].time - candles[0].time) / (candles.length - 1);
    }
    const fractional = (time - last.time) / avgMsPerBar;
    return (candles.length - 1) + fractional;
  }
  
  for (let i = 1; i < candles.length; i++) {
    if (time <= candles[i].time) {
      const p0 = candles[i - 1];
      const p1 = candles[i];
      const timeDiff = p1.time - p0.time;
      if (timeDiff === 0) return i;
      const fractional = (time - p0.time) / timeDiff;
      return (i - 1) + fractional;
    }
  }
  return candles.length - 1;
}

export function getLinePriceAtTime(line: Trendline, time: number, referenceCandles: Candle[]): number {
  const targetIndex = getInterpolatedIndexForTime(time, referenceCandles);
  return line.point1.price + line.slope * (targetIndex - line.point1.index);
}

export function evaluateTrailingExit(
  positionType: 'LONG' | 'SHORT',
  candles1H: Candle[],
  candles15M: Candle[],
  candles4H: Candle[]
): DPMExitResult {
  const result: DPMExitResult = {
    shouldReduceWeight: false,
    shouldSell50: false,
    shouldSell100: false,
    reason: ''
  };

  // Find dynamic support on 1H
  const { operativeSupport, operativeResistance } = findOperativeTrendlines(candles1H, '1h');
  
  const last1H = candles1H[candles1H.length - 1];
  const last15M = candles15M[candles15M.length - 1];

  if (positionType === 'LONG') {
    if (!operativeSupport) {
      result.reason = 'No active support trendline found';
      return result;
    }
    
    result.supportLine = operativeSupport;
    
    const supportAtLast1H = getLinePriceAtTime(operativeSupport, last1H.time, candles1H);
    const supportAtLast15M = getLinePriceAtTime(operativeSupport, last15M.time, candles1H);
    
    result.lineLevel = supportAtLast1H;
    
    // Check wick (low pierces support)
    if (last1H.low < supportAtLast1H) {
      result.shouldReduceWeight = true;
      result.reason = 'Wick pierced dynamic support';
      result.rationaleTr = 'Anlık mum fitili dinamik yükselen desteği aşağı deldi (Aşama 1: Trim / Ağırlık Azaltma tetiklendi).';
    }
    
    // Check 15m close
    if (last15M.close < supportAtLast15M) {
      result.shouldSell50 = true;
      result.reason = '15m closed below support';
      result.rationaleTr = '15 dakikalık mum dinamik destek altında kapandı (Aşama 2: %50 Satış / Kâr Realizasyonu tetiklendi).';
    }
    
    // Check 1H close
    if (last1H.close < supportAtLast1H) {
      result.shouldSell100 = true;
      result.reason = '1H closed below support';
      result.rationaleTr = '1 saatlik mum dinamik destek altında gövde ile kapandı (Aşama 3: %100 Tam Çıkış / Re-entry Takibi tetiklendi).';
    }
  } else if (positionType === 'SHORT') {
    if (!operativeResistance) {
      result.reason = 'No active resistance trendline found';
      return result;
    }
    
    result.supportLine = operativeResistance;
    
    const resAtLast1H = getLinePriceAtTime(operativeResistance, last1H.time, candles1H);
    const resAtLast15M = getLinePriceAtTime(operativeResistance, last15M.time, candles1H);
    
    result.lineLevel = resAtLast1H;
    
    // Check wick (high pierces resistance)
    if (last1H.high > resAtLast1H) {
      result.shouldReduceWeight = true;
      result.reason = 'Wick pierced dynamic resistance';
      result.rationaleTr = 'Anlık mum fitili dinamik düşen direnci yukarı deldi (Aşama 1: Trim / Ağırlık Azaltma tetiklendi).';
    }
    
    if (last15M.close > resAtLast15M) {
      result.shouldSell50 = true;
      result.reason = '15m closed above resistance';
      result.rationaleTr = '15 dakikalık mum dinamik direnç üzerinde kapandı (Aşama 2: %50 Satış / Kâr Realizasyonu tetiklendi).';
    }
    
    if (last1H.close > resAtLast1H) {
      result.shouldSell100 = true;
      result.reason = '1H closed above resistance';
      result.rationaleTr = '1 saatlik mum dinamik direnç üzerinde gövde ile kapandı (Aşama 3: %100 Tam Çıkış / Re-entry Takibi tetiklendi).';
    }
  }
  
  return result;
}

export interface ReEntryResult {
  shouldReEnter: boolean;
  reason: string;
  triggerLine?: Trendline;
}

export function evaluateReEntry(
  positionType: 'LONG' | 'SHORT',
  candles1H: Candle[]
): ReEntryResult {
  // Logic to track the new falling trendline from the peak (for LONG)
  // and check if price breaks it upwards.
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(candles1H, '1h');
  
  const result: ReEntryResult = {
    shouldReEnter: false,
    reason: ''
  };
  
  const last1H = candles1H[candles1H.length - 1];

  if (positionType === 'LONG') {
    if (operativeResistance) {
      const resAtLast = getLinePriceAtTime(operativeResistance, last1H.time, candles1H);
      if (last1H.close > resAtLast) {
        result.shouldReEnter = true;
        result.reason = 'Broke new resistance after exit (Re-entry)';
        result.triggerLine = operativeResistance;
      }
    }
  } else if (positionType === 'SHORT') {
    if (operativeSupport) {
      const supAtLast = getLinePriceAtTime(operativeSupport, last1H.time, candles1H);
      if (last1H.close < supAtLast) {
        result.shouldReEnter = true;
        result.reason = 'Broke new support after exit (Re-entry)';
        result.triggerLine = operativeSupport;
      }
    }
  }
  
  return result;
}

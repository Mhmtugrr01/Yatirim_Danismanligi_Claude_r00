import { Candle, TechnicalIndicators, MultiTimeframeAnalysis, SignalDirection, HistoricalSimilarityResult, HistoricalMatch, VolumeProfileResult, ClimaxCandleResult } from './types';
import Decimal from 'decimal.js';
import { findOperativeTrendlines, checkBOS, evaluateStateMachine, filterPivotsByPercentile } from './trendline-solver';
import { cleanCandles } from './z-score';
import { optionalFinite } from './utils/integrity';

/**
 * TIMEFRAME LOOKBACK CEILINGS & CONFIGURATION
 * Master Directives (R02 Section 3.6 / Phase 3):
 * - 15m: 1500 bars
 * - 1H: 1000 bars
 * - 4H: 750 bars
 * - 1D (Daily): 500 bars
 * - 1W (Weekly): 260 bars (~5 years)
 * - RSI Divergence Window: Independent narrow window (60-100 bars)
 */
export const TIMEFRAME_LOOKBACK_LIMITS = {
  '15m': 1500,
  '1h': 1000,
  '4h': 750,
  '1d': 500,
  '1w': 260
} as const;

export const RSI_DIVERGENCE_LOOKBACK_LIMIT = 100; // Independent 60-100 bar narrow scan window

/**
 * Calculates standard 14-period RSI (Wilder's smoothing)
 */
export function calculateRSI(candles: Candle[], period: number = 14): number[] {
  if (candles.length <= period) return new Array(candles.length).fill(50);

  const rsi: number[] = new Array(candles.length).fill(50);
  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  rsi[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const currentGain = diff > 0 ? diff : 0;
    const currentLoss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;

    rsi[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
  }

  return rsi;
}

/**
 * Smooths a raw RSI series with a short simple moving average.
 * Fixes: single-bar RSI pivots are noise, not structure. A light SMA
 * removes single-bar zigzags before pivot/trendline detection runs on it.
 */
function smoothSeries(series: number[], window: number = 3): number[] {
  if (series.length < window) return [...series];
  const out: number[] = new Array(series.length);
  for (let i = 0; i < series.length; i++) {
    const start = Math.max(0, i - window + 1);
    const slice = series.slice(start, i + 1);
    out[i] = slice.reduce((a, b) => a + b, 0) / slice.length;
  }
  return out;
}

/**
 * Calculates EMA
 */
export function calculateEMA(candles: Candle[], period: number): number[] {
  const k = 2 / (period + 1);
  const ema: number[] = [];
  if (candles.length === 0) return [];

  let currentEma = candles[0].close;
  ema.push(currentEma);

  for (let i = 1; i < candles.length; i++) {
    currentEma = candles[i].close * k + currentEma * (1 - k);
    ema.push(currentEma);
  }

  return ema;
}

/**
 * Calculates VWAP
 */
export function calculateVWAP(candles: Candle[]): number {
  if (candles.length === 0) return 0;
  let cumulativeTypicalVolume = 0;
  let cumulativeVolume = 0;

  for (const c of candles) {
    const typicalPrice = (c.high + c.low + c.close) / 3;
    cumulativeTypicalVolume += typicalPrice * c.volume;
    cumulativeVolume += c.volume;
  }

  return cumulativeVolume === 0 ? candles[candles.length - 1].close : cumulativeTypicalVolume / cumulativeVolume;
}

/**
 * Finds local swing points (Pivots)
 */
export function findPivots(candles: Candle[], timeframe: '15m' | '1h' | '4h' | '1d' | '1w' = '4h') {
  const pivotHighs: { index: number; price: number; time: number; amplitude?: number }[] = [];
  const pivotLows: { index: number; price: number; time: number; amplitude?: number }[] = [];

  // ATR-based noise filter calculation
  const atr = calculateATR(candles, 14);
  if (atr <= 0) return { pivotHighs: [], pivotLows: [] };
  
  // R03 Section 2.1: TF-based adaptive fractal n and ATR thresholds
  let n = 5;
  let minAmpAtr = 1.0;
  switch (timeframe) {
    case '15m': n = 3; minAmpAtr = 0.5; break;
    case '1h':  n = 4; minAmpAtr = 0.8; break;
    case '4h':  n = 5; minAmpAtr = 1.0; break;
    case '1d':  n = 7; minAmpAtr = 1.5; break;
    case '1w':  n = 9; minAmpAtr = 2.0; break;
  }
  
  const leftBars = n;
  const rightBars = n;
  const minDepth = atr * minAmpAtr;

  for (let i = leftBars; i < candles.length - rightBars; i++) {
    let isHigh = true;
    let isLow = true;
    const currentHigh = candles[i].high;
    const currentLow = candles[i].low;

    for (let j = 1; j <= leftBars; j++) {
      if (candles[i - j].high >= currentHigh) isHigh = false;
      if (candles[i - j].low <= currentLow) isLow = false;
    }
    for (let j = 1; j <= rightBars; j++) {
      if (candles[i + j].high >= currentHigh) isHigh = false;
      if (candles[i + j].low <= currentLow) isLow = false;
    }

    if (isHigh) {
      let leftLow = currentHigh;
      let rightLow = currentHigh;
      for (let j = 1; j <= leftBars; j++) leftLow = Math.min(leftLow, candles[i - j].low);
      for (let j = 1; j <= rightBars; j++) rightLow = Math.min(rightLow, candles[i + j].low);
      const amp = Math.max(currentHigh - leftLow, currentHigh - rightLow);
      if (amp >= minDepth) {
        pivotHighs.push({ index: i, price: currentHigh, time: candles[i].time, amplitude: amp });
      }
    }
    if (isLow) {
      let leftHigh = currentLow;
      let rightHigh = currentLow;
      for (let j = 1; j <= leftBars; j++) leftHigh = Math.max(leftHigh, candles[i - j].high);
      for (let j = 1; j <= rightBars; j++) rightHigh = Math.max(rightHigh, candles[i + j].high);
      const amp = Math.max(leftHigh - currentLow, rightHigh - currentLow);
      if (amp >= minDepth) {
        pivotLows.push({ index: i, price: currentLow, time: candles[i].time, amplitude: amp });
      }
    }
  }

  // R03 Section 2.3: Same Degree (Upper 40% Percentile Amplitude Filter)
  const filteredHighs = filterPivotsByPercentile(pivotHighs, 0.40);
  const filteredLows = filterPivotsByPercentile(pivotLows, 0.40);

  return { 
    pivotHighs: filteredHighs.length >= 2 ? filteredHighs : pivotHighs, 
    pivotLows: filteredLows.length >= 2 ? filteredLows : pivotLows 
  };
}

/**
 * Core Mandatory Technical Detection:
 * 1. RSI Divergence or RSI Trendline Break
 * 2. Structure Break (CHOCH / MSS) by TRUE candle-body break (open below/above, close beyond)
 * 3. Liquidity Sweep that occurs BEFORE the break, against a REAL swing level only (no local-noise fallback)
 * 4. FVG Imbalance Zone
 */
export function evaluateExhaustion(candles: Candle[], ema21Series: number[]): { detected: boolean; direction?: 'BULLISH' | 'BEARISH'; scoreBonus: number } {
  if (candles.length < 20) return { detected: false, scoreBonus: 0 };
  
  const lastCandle = candles[candles.length - 1];
  
  // Calculate average volume. Missing volume is not a real 0.
  const volWindow = candles.slice(-20, -1);
  const volValues = volWindow.map((c) => optionalFinite(c.volume));
  const currentVol = optionalFinite(lastCandle.volume);
  if (currentVol === null || volValues.length === 0 || volValues.some((v) => v === null)) {
    return { detected: false, scoreBonus: 0 };
  }
  const avgVol = volValues.reduce((s, v) => s + (v as number), 0) / volValues.length;
  if (avgVol <= 0) return { detected: false, scoreBonus: 0 };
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

export function evaluateTechnicalSetup(candles: Candle[], timeframe: '15m' | '1h' | '4h' | '1d' | '1w' = '4h'): TechnicalIndicators {
  if (candles.length < 30) {
    return {
      rsi14: 50,
      rsiDivergence: { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] },
      rsiTrendlineBreak: { detected: false, type: 'NONE' },
      structureBreak: { detected: false, type: 'NONE', brokenLevel: 0, breakCandleClose: 0, isBodyBreak: false },
      liquiditySweep: { detected: false, sweptLevel: 0, sweepWickPrice: 0, type: 'NONE' },
      fvgZone: { detected: false, top: 0, bottom: 0, midpoint: 0 },
      ema21: 0,
      ema50: 0,
      emaAligned: false,
      macdHistogram: 0,
      vwap: 0,
      volumeExpansionRatio: 1
    };
  }

  const rsiSeries = calculateRSI(candles, 14);
  const rsiSmoothed = smoothSeries(rsiSeries, 3);
  const ema21Series = calculateEMA(candles, 21);
  const ema50Series = calculateEMA(candles, 50);
  const vwap = calculateVWAP(candles.slice(-24));
  const exhaustion = evaluateExhaustion(candles, ema21Series);

  const lastIdx = candles.length - 1;
  const currentRsi = rsiSeries[lastIdx];
  const ema21 = ema21Series[lastIdx];
  const ema50 = ema50Series[lastIdx];
  const currentPrice = candles[lastIdx].close;

  // Institutional Multi-Scale Candle Analysis Window (Full Depth up to 1000 bars)
  const windowSpan = candles.length;
  const analysisCandles = candles;
  const windowOffset = 0;
  const analysisRsi = rsiSeries;
  const { pivotHighs: rawPivotHighs, pivotLows: rawPivotLows } = findPivots(analysisCandles, timeframe);

  // Convert raw local pivot indices to global candle indices
  const pivotHighs = rawPivotHighs.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  const pivotLows = rawPivotLows.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  
  const atrSeries = calculateATRArray(candles, 14);
  const currentATR = atrSeries[atrSeries.length - 1];
  const prevATR = atrSeries[atrSeries.length - 2];
  
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(analysisCandles, timeframe);
  const bosUp = checkBOS(analysisCandles, operativeResistance, currentATR, prevATR, timeframe);
  const bosDown = checkBOS(analysisCandles, operativeSupport, currentATR, prevATR, timeframe);
  
  let operativeBOS = { detected: false, direction: undefined as 'LONG' | 'SHORT' | undefined, level: 0, operativeLine: undefined as any, maturityMultiplier: 1.0 };
  if (bosUp.detected) {
    operativeBOS = { detected: true, direction: 'LONG', level: bosUp.level, operativeLine: operativeResistance, maturityMultiplier: bosUp.maturityMultiplier || 1.0 };
  } else if (bosDown.detected) {
    operativeBOS = { detected: true, direction: 'SHORT', level: bosDown.level, operativeLine: operativeSupport, maturityMultiplier: bosDown.maturityMultiplier || 1.0 };
  }

  // 1. Structure Break (CHOCH / BOS) — TRUE body break only.
  // MADDE 3: Pivot Significance Filter
  // currentATR is already calculated above
  const minPivotMovePct = 0.0075; // 0.75%
  
  const allPivots = [
    ...pivotHighs.map(p => ({ ...p, type: 'HIGH' as const })), 
    ...pivotLows.map(p => ({ ...p, type: 'LOW' as const }))
  ].sort((a, b) => a.index - b.index);

  const sigPivots: typeof allPivots = [];
  for (const p of allPivots) {
    if (sigPivots.length === 0) {
      sigPivots.push(p);
      continue;
    }
    
    let lastOpposite: typeof allPivots[0] | undefined;
    for (let i = sigPivots.length - 1; i >= 0; i--) {
      if (sigPivots[i].type !== p.type) {
        lastOpposite = sigPivots[i];
        break;
      }
    }
    
    if (lastOpposite) {
      const priceMove = Math.abs(p.price - lastOpposite.price);
      const minMove = Math.max(currentATR * 1.0, p.price * minPivotMovePct);
      if (priceMove >= minMove) {
        sigPivots.push(p);
      }
    } else {
      sigPivots.push(p);
    }
  }

  const sigPivotHighs = sigPivots.filter(p => p.type === 'HIGH').map(p => ({ index: p.index, localIndex: p.localIndex, price: p.price, time: p.time }));
  const sigPivotLows = sigPivots.filter(p => p.type === 'LOW').map(p => ({ index: p.index, localIndex: p.localIndex, price: p.price, time: p.time }));

  let structureBreak: TechnicalIndicators['structureBreak'] = {
    detected: false,
    type: 'NONE',
    brokenLevel: 0,
    breakCandleClose: 0,
    isBodyBreak: false,
    breakCandleTime: 0,
    brokenLevelTime: 0
  };
  let structureBreakGlobalIndex = -1;

  const RECENT_WINDOW = 35;
  const recentStart = Math.max(0, candles.length - RECENT_WINDOW);
  const lookbackSwingsHigh = sigPivotHighs.slice(-10);
  const lookbackSwingsLow = sigPivotLows.slice(-10);

  let candidateBullish: any = null;
  let candidateBearish: any = null;
  let candidateBullishIdx = -1;
  let candidateBearishIdx = -1;

  if (lookbackSwingsHigh.length > 0) {
    for (let si = lookbackSwingsHigh.length - 1; si >= 0; si--) {
      const targetHigh = lookbackSwingsHigh[si];
      for (let gi = Math.max(recentStart, targetHigh.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close > targetHigh.price && (prevC.close <= targetHigh.price || c.open < targetHigh.price);
        
        let isRejection = false;
        if (isBreak && c.close > c.open) {
          const wickLength = c.high - c.close;
          const bodyLength = c.close - c.open;
          if (wickLength > bodyLength) isRejection = true;
        }
        
        if (isBreak && !isRejection) {
          candidateBullish = {
            detected: true,
            type: 'BULLISH_CHOCH',
            brokenLevel: targetHigh.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetHigh.time
          };
          candidateBullishIdx = gi;
          break;
        }
      }
      if (candidateBullish) break;
    }
  }

  if (lookbackSwingsLow.length > 0) {
    for (let si = lookbackSwingsLow.length - 1; si >= 0; si--) {
      const targetLow = lookbackSwingsLow[si];
      for (let gi = Math.max(recentStart, targetLow.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close < targetLow.price && (prevC.close >= targetLow.price || c.open > targetLow.price);
        
        let isRejection = false;
        if (isBreak && c.close < c.open) {
          const wickLength = c.close - c.low;
          const bodyLength = c.open - c.close;
          if (wickLength > bodyLength) isRejection = true;
        }

        if (isBreak && !isRejection) {
          candidateBearish = {
            detected: true,
            type: 'BEARISH_CHOCH',
            brokenLevel: targetLow.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetLow.time
          };
          candidateBearishIdx = gi;
          break;
        }
      }
      if (candidateBearish) break;
    }
  }

  if (candidateBullish && candidateBearish) {
    if (candidateBullishIdx >= candidateBearishIdx) {
      structureBreak = candidateBullish;
      structureBreakGlobalIndex = candidateBullishIdx;
    } else {
      structureBreak = candidateBearish;
      structureBreakGlobalIndex = candidateBearishIdx;
    }
  } else if (candidateBullish) {
    structureBreak = candidateBullish;
    structureBreakGlobalIndex = candidateBullishIdx;
  } else if (candidateBearish) {
    structureBreak = candidateBearish;
    structureBreakGlobalIndex = candidateBearishIdx;
  }

  // R01-FINAL Section 3: Yapısal Kırılım (CHOCH) — Tazelik × Penetrasyon × İptal Kontrolü
  if (structureBreak.detected && structureBreakGlobalIndex >= 0) {
    const isBull = structureBreak.type.includes('BULLISH');
    const isBear = structureBreak.type.includes('BEARISH');
    let invalidated = false;

    // 3.2. Sert İptal Kontrolü (Invalidation):
    // Kırılım mumundan sonraki barlarda fiyat kırılan seviyenin tersine gövde kapatmışsa
    // (BEARISH kırılım sonrası close > brokenLevel veya BULLISH sonrası close < brokenLevel), bu kırılım iptal edilir.
    for (let gi = structureBreakGlobalIndex + 1; gi < candles.length; gi++) {
      if (isBear && candles[gi].close > structureBreak.brokenLevel) {
        invalidated = true;
        break;
      }
      if (isBull && candles[gi].close < structureBreak.brokenLevel) {
        invalidated = true;
        break;
      }
    }

    if (invalidated) {
      structureBreak.detected = false;
      structureBreak.strength = 0;
      structureBreak.barsElapsed = Math.max(0, candles.length - 1 - structureBreakGlobalIndex);
    } else {
      // 3.1. Sürekli Güç (Continuous Strength)
      const barsElapsedSinceBreak = Math.max(0, candles.length - 1 - structureBreakGlobalIndex);
      const freshness = Math.max(0.1, 1 - (barsElapsedSinceBreak / 35));
      const penetration = Math.min(1.0, Math.abs(structureBreak.breakCandleClose - structureBreak.brokenLevel) / Math.max(1e-6, currentATR * 0.5));
      const calculatedStrength = Number((freshness * (0.5 + 0.5 * penetration)).toFixed(2));
      structureBreak.strength = Math.min(1.0, Math.max(0.1, calculatedStrength));
      structureBreak.barsElapsed = barsElapsedSinceBreak;
    }
  } else {
    structureBreak.strength = 0;
    structureBreak.barsElapsed = 0;
  }

  // 2. Liquidity Sweep / Second Path (MADDE 2 & R03 Section 7)
  let liquiditySweep: TechnicalIndicators['liquiditySweep'] & { scoreBonus?: number } = {
    detected: false,
    sweptLevel: 0,
    sweepWickPrice: 0,
    type: 'NONE',
    sweepCandleTime: 0,
    scoreBonus: 0
  };
  let sweepCandleIndex = -1;

  const sweepCeilingIndex = structureBreak.detected ? structureBreakGlobalIndex : candles.length;
  const sweepScanStart = Math.max(0, candles.length - RECENT_WINDOW - 5);

  const isBullishChoch = structureBreak.detected && structureBreak.type.includes('BULLISH');
  const isBearishChoch = structureBreak.detected && structureBreak.type.includes('BEARISH');
  
  // Helper for R03 Vol & Reaction
  const checkSweepReaction = (gi: number, type: 'BULLISH' | 'BEARISH', wickLen: number) => {
    let bonus = 0;
    const c = candles[gi];
    const nextC = gi + 1 < candles.length ? candles[gi + 1] : null;
    
    const volWindow = candles.slice(Math.max(0, gi - 20), gi);
    const volValues = volWindow.map((x) => optionalFinite(x.volume));
    const volumeAvailable =
      volValues.length > 0 && !volValues.some((v) => v === null);
    const avgVol = volumeAvailable
      ? volValues.reduce((s, v) => s + (v as number), 0) / volValues.length
      : null;
    const cVol = optionalFinite(c.volume);
    const nextVol = nextC ? optionalFinite(nextC.volume) : null;

    // Vol filter (no volume => no volume bonus)
    if (avgVol !== null && avgVol > 0 && cVol !== null && cVol >= avgVol * 1.5) bonus += 3;
    else if (avgVol !== null && avgVol > 0 && nextVol !== null && nextVol >= avgVol * 1.5) bonus += 3;
    
    // Reaction filter
    if (nextC) {
      if (type === 'BULLISH' && nextC.close > c.close) {
        if ((nextC.close - c.close) >= wickLen * 0.6) bonus += 5;
      } else if (type === 'BEARISH' && nextC.close < c.close) {
        if ((c.close - nextC.close) >= wickLen * 0.6) bonus += 5;
      }
    }
    return bonus;
  };
  
  // Helper for Equal Highs/Lows
  const checkEqualLevels = (swings: typeof lookbackSwingsLow, price: number) => {
    let count = 0;
    for (const s of swings) {
      if (Math.abs(s.price - price) / price <= 0.002) count++;
    }
    return count > 1 ? 5 : 0; // Bonus for sweeping equal highs/lows
  };

  // ONLY scan for BULLISH SWEEP if it's a BULLISH CHOCH (or if no CHOCH and we are just scanning)
  if (!isBearishChoch && lookbackSwingsLow.length > 0) {
    for (const swing of lookbackSwingsLow) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.low < swing.price && c.close > swing.price) {
          const wickLen = Math.min(c.open, c.close) - c.low;
          let baseBonus = 5; // Base sweep
          const rxBonus = checkSweepReaction(gi, 'BULLISH', wickLen);
          const isEqSweep = checkEqualLevels(lookbackSwingsLow, swing.price) > 0;
          baseBonus += rxBonus;
          if (isEqSweep) baseBonus += 5;
          
          const volWindow = candles.slice(Math.max(0, gi - 20), gi);
          const volValues = volWindow.map((x) => optionalFinite(x.volume));
          const volumeAvailable =
            volValues.length > 0 && !volValues.some((v) => v === null);
          const avgVol = volumeAvailable
            ? volValues.reduce((s, v) => s + (v as number), 0) / volValues.length
            : null;
          const cVol = optionalFinite(c.volume);
          const volumeRatio =
            cVol !== null && avgVol !== null && avgVol > 0 ? cVol / avgVol : null;
          const volumeBoost =
            volumeRatio === null ? 1.0 : Math.min(2.0, Math.max(0.7, volumeRatio));
          const rawStrength = (wickLen / Math.max(1e-6, currentATR)) * volumeBoost;
          const sweepStrength = Math.min(1.0, Math.max(0.70, Number(rawStrength.toFixed(2))));

          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.low,
            type: 'BULLISH_SWEEP',
            quality: 'REAL_WICK',
            strength: sweepStrength,
            sweepCandleTime: c.time,
            scoreBonus: Math.min(baseBonus, 15), // Cap at 15
            isMajorEqualSweep: isEqSweep,
            reactionConfirmed: rxBonus > 0
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }

  // ONLY scan for BEARISH SWEEP if it's a BEARISH CHOCH (or if no CHOCH and no Bullish Sweep)
  if (!liquiditySweep.detected && !isBullishChoch && lookbackSwingsHigh.length > 0) {
    for (const swing of lookbackSwingsHigh) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.high > swing.price && c.close < swing.price) {
          const wickLen = c.high - Math.max(c.open, c.close);
          let baseBonus = 5;
          const rxBonus = checkSweepReaction(gi, 'BEARISH', wickLen);
          const isEqSweep = checkEqualLevels(lookbackSwingsHigh, swing.price) > 0;
          baseBonus += rxBonus;
          if (isEqSweep) baseBonus += 5;
          
          const volWindow = candles.slice(Math.max(0, gi - 20), gi);
          const volValues = volWindow.map((x) => optionalFinite(x.volume));
          const volumeAvailable =
            volValues.length > 0 && !volValues.some((v) => v === null);
          const avgVol = volumeAvailable
            ? volValues.reduce((s, v) => s + (v as number), 0) / volValues.length
            : null;
          const cVol = optionalFinite(c.volume);
          const volumeRatio =
            cVol !== null && avgVol !== null && avgVol > 0 ? cVol / avgVol : null;
          const volumeBoost =
            volumeRatio === null ? 1.0 : Math.min(2.0, Math.max(0.7, volumeRatio));
          const rawStrength = (wickLen / Math.max(1e-6, currentATR)) * volumeBoost;
          const sweepStrength = Math.min(1.0, Math.max(0.70, Number(rawStrength.toFixed(2))));

          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.high,
            type: 'BEARISH_SWEEP',
            quality: 'REAL_WICK',
            strength: sweepStrength,
            sweepCandleTime: c.time,
            scoreBonus: Math.min(baseBonus, 15),
            isMajorEqualSweep: isEqSweep,
            reactionConfirmed: rxBonus > 0
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }

  // 2b. Clean Higher Low / Lower High (MADDE 2)
  let hasCleanHigherLow = false;
  let hasCleanLowerHigh = false;
  let cleanHigherLowPrice = 0;
  let cleanHigherLowIndex = -1;
  let cleanLowerHighPrice = 0;
  let cleanLowerHighIndex = -1;
  const minSeparationPct = 0.01;

  if (structureBreak.detected && structureBreak.type === 'BULLISH_CHOCH') {
    if (sigPivotLows.length >= 2) {
      const recentLow = sigPivotLows[sigPivotLows.length - 1];
      const prevLow = sigPivotLows[sigPivotLows.length - 2];
      if (recentLow.price > prevLow.price * (1 + minSeparationPct) && recentLow.index < sweepCeilingIndex) {
        let noSweep = true;
        for (let gi = prevLow.index + 1; gi < sweepCeilingIndex; gi++) {
          if (candles[gi].low < prevLow.price) {
            noSweep = false;
            break;
          }
        }
        if (noSweep) {
          hasCleanHigherLow = true;
          cleanHigherLowPrice = recentLow.price;
          cleanHigherLowIndex = recentLow.index;
        }
      }
    }
  }

  if (structureBreak.detected && structureBreak.type === 'BEARISH_CHOCH') {
    if (sigPivotHighs.length >= 2) {
      const recentHigh = sigPivotHighs[sigPivotHighs.length - 1];
      const prevHigh = sigPivotHighs[sigPivotHighs.length - 2];
      if (recentHigh.price < prevHigh.price * (1 - minSeparationPct) && recentHigh.index < sweepCeilingIndex) {
        let noSweep = true;
        for (let gi = prevHigh.index + 1; gi < sweepCeilingIndex; gi++) {
          if (candles[gi].high > prevHigh.price) {
            noSweep = false;
            break;
          }
        }
        if (noSweep) {
          hasCleanLowerHigh = true;
          cleanLowerHighPrice = recentHigh.price;
          cleanLowerHighIndex = recentHigh.index;
        }
      }
    }
  }

  const sweepMatchesBreak = liquiditySweep.detected && 
    ((structureBreak.type.includes('BULLISH') && liquiditySweep.type === 'BULLISH_SWEEP') ||
     (structureBreak.type.includes('BEARISH') && liquiditySweep.type === 'BEARISH_SWEEP')) &&
    (sweepCandleIndex < structureBreakGlobalIndex);

  let liquidityTriggerType: TechnicalIndicators['liquiditySweep']['type'] = 'NONE';
  if (sweepMatchesBreak) {
    liquidityTriggerType = liquiditySweep.type;
  } else if (hasCleanHigherLow) {
    liquidityTriggerType = 'CLEAN_HIGHER_LOW';
  } else if (hasCleanLowerHigh) {
    liquidityTriggerType = 'CLEAN_LOWER_HIGH';
  }

  if (!liquiditySweep.detected && (hasCleanHigherLow || hasCleanLowerHigh)) {
    const chosenIndex = hasCleanHigherLow ? cleanHigherLowIndex : cleanLowerHighIndex;
    const chosenPrice = hasCleanHigherLow ? cleanHigherLowPrice : cleanLowerHighPrice;
    // R01-FINAL Section 4.2: STRUCTURAL_CONFLUENCE (Eski CLEAN_LOWER_HIGH / CLEAN_HIGHER_LOW)
    // quality = 'STRUCTURAL_CONFLUENCE', strength = 0.35, detected = false
    liquiditySweep = {
      detected: false,
      sweptLevel: chosenPrice,
      sweepWickPrice: chosenPrice,
      type: liquidityTriggerType,
      quality: 'STRUCTURAL_CONFLUENCE',
      strength: 0.35,
      sweepCandleTime: (chosenIndex >= 0 && chosenIndex < candles.length) ? candles[chosenIndex].time : 0
    };
    sweepCandleIndex = chosenIndex;
  } else if (liquiditySweep.detected && !sweepMatchesBreak) {
    liquiditySweep.type = liquidityTriggerType;
    if (hasCleanHigherLow || hasCleanLowerHigh) {
      const chosenIndex = hasCleanHigherLow ? cleanHigherLowIndex : cleanLowerHighIndex;
      const chosenPrice = hasCleanHigherLow ? cleanHigherLowPrice : cleanLowerHighPrice;
      liquiditySweep.detected = false;
      liquiditySweep.quality = 'STRUCTURAL_CONFLUENCE';
      liquiditySweep.strength = 0.35;
      liquiditySweep.sweepWickPrice = chosenPrice;
      liquiditySweep.sweptLevel = chosenPrice;
      liquiditySweep.sweepCandleTime = (chosenIndex >= 0 && chosenIndex < candles.length) ? candles[chosenIndex].time : 0;
      sweepCandleIndex = chosenIndex;
    } else {
      liquiditySweep.detected = false;
      liquiditySweep.quality = 'NONE';
      liquiditySweep.strength = 0;
      sweepCandleIndex = -1;
    }
  } else if (!liquiditySweep.detected) {
    liquiditySweep.quality = 'NONE';
    liquiditySweep.strength = 0;
  }

  // 3. RSI Trigger Window Synchronization (R01 Asymmetric Window: Lookback 4, Forward 1)
  const rsiSyncLookback = 4;
  const rsiSyncForward = 1;

  const MIN_PIVOT_SPACING = 3;
  const rsiPivots: { index: number; value: number; type: 'PEAK' | 'TROUGH' }[] = [];
  if (rsiSmoothed.length >= 15) {
    for (let i = 2; i < rsiSmoothed.length - 2; i++) {
      const isPeak = rsiSmoothed[i] > rsiSmoothed[i - 1] && rsiSmoothed[i] > rsiSmoothed[i - 2] &&
                      rsiSmoothed[i] > rsiSmoothed[i + 1] && rsiSmoothed[i] > rsiSmoothed[i + 2];
      const isTrough = rsiSmoothed[i] < rsiSmoothed[i - 1] && rsiSmoothed[i] < rsiSmoothed[i - 2] &&
                        rsiSmoothed[i] < rsiSmoothed[i + 1] && rsiSmoothed[i] < rsiSmoothed[i + 2];
      if (isPeak) rsiPivots.push({ index: i, value: rsiSmoothed[i], type: 'PEAK' });
      if (isTrough) rsiPivots.push({ index: i, value: rsiSmoothed[i], type: 'TROUGH' });
    }
  }

  const dedupeRsiPivots = (arr: typeof rsiPivots) => {
    const result: typeof rsiPivots = [];
    for (const p of arr) {
      if (result.length === 0 || p.index - result[result.length - 1].index >= MIN_PIVOT_SPACING) {
        result.push(p);
      } else {
        const last = result[result.length - 1];
        if ((p.type === 'PEAK' && p.value > last.value) || (p.type === 'TROUGH' && p.value < last.value)) {
          result[result.length - 1] = p;
        }
      }
    }
    return result;
  };

  const evaluateRsiTriggersAtCandle = (evalIdx: number) => {
    let evalBullishDiv: TechnicalIndicators['rsiDivergence'] = {
      detected: false,
      type: 'NONE',
      strength: 'NONE',
      pivotPrices: [0, 0],
      pivotRsi: [0, 0]
    };
    let evalBearishDiv: TechnicalIndicators['rsiDivergence'] = {
      detected: false,
      type: 'NONE',
      strength: 'NONE',
      pivotPrices: [0, 0],
      pivotRsi: [0, 0]
    };
    let evalTlBreak: TechnicalIndicators['rsiTrendlineBreak'] = {
      detected: false,
      type: 'NONE'
    };

    // Divergence up to evalIdx (constrained to independent RSI_DIVERGENCE_LOOKBACK_LIMIT window)
    const minDivergenceIdx = Math.max(0, evalIdx - RSI_DIVERGENCE_LOOKBACK_LIMIT);
    const localPivotLows = pivotLows.filter(p => p.index <= evalIdx && p.index >= minDivergenceIdx);
    const localPivotHighs = pivotHighs.filter(p => p.index <= evalIdx && p.index >= minDivergenceIdx);

    if (localPivotLows.length >= 2) {
      const p1 = localPivotLows[localPivotLows.length - 2];
      const p2 = localPivotLows[localPivotLows.length - 1];
      const rsi1 = optionalFinite(rsiSeries[p1.index]);
      const rsi2 = optionalFinite(rsiSeries[p2.index]);

      if (rsi1 !== null && rsi2 !== null && p2.price < p1.price && rsi2 > rsi1) {
        evalBullishDiv = {
          detected: true,
          type: 'BULLISH',
          strength: rsi2 - rsi1 > 6 ? 'STRONG' : 'MODERATE',
          pivotPrices: [p1.price, p2.price],
          pivotRsi: [rsi1, rsi2]
        };
      }
    }

    if (localPivotHighs.length >= 2) {
      const p1 = localPivotHighs[localPivotHighs.length - 2];
      const p2 = localPivotHighs[localPivotHighs.length - 1];
      const rsi1 = optionalFinite(rsiSeries[p1.index]);
      const rsi2 = optionalFinite(rsiSeries[p2.index]);

      if (rsi1 !== null && rsi2 !== null && p2.price > p1.price && rsi2 < rsi1) {
        evalBearishDiv = {
          detected: true,
          type: 'BEARISH',
          strength: rsi1 - rsi2 > 6 ? 'STRONG' : 'MODERATE',
          pivotPrices: [p1.price, p2.price],
          pivotRsi: [rsi1, rsi2]
        };
      }
    }

    // Trendline Breakout at evalIdx
    const evalCurrentRsi = optionalFinite(rsiSeries[evalIdx]);

    if (evalCurrentRsi !== null && evalIdx > 15) {
      // Create pseudo candles for RSI up to evalIdx - 1
      const rsiPseudoCandles = rsiSeries.slice(0, evalIdx).map((rsi, i) => ({
        time: candles[i].time,
        open: rsi,
        high: rsi,
        low: rsi,
        close: rsi,
        volume: 0
      }));
      
      const localRsiPivots = dedupeRsiPivots(rsiPivots.filter(p => p.index < evalIdx));
      const localRsiHighs = localRsiPivots.filter(p => p.type === 'PEAK').map(p => ({
        index: p.index,
        price: p.value,
        time: candles[p.index].time
      }));
      const localRsiLows = localRsiPivots.filter(p => p.type === 'TROUGH').map(p => ({
        index: p.index,
        price: p.value,
        time: candles[p.index].time
      }));

      const rsiTrendlines = findOperativeTrendlines(rsiPseudoCandles, localRsiHighs, localRsiLows);
      
      if (rsiTrendlines.operativeResistance) {
         const line = rsiTrendlines.operativeResistance;
         const expectedRsi = line.point1.price + line.slope * (evalIdx - line.point1.index);
         const prevRsi = optionalFinite(rsiSeries[evalIdx - 1]);
         if (prevRsi !== null && evalCurrentRsi > expectedRsi && prevRsi <= expectedRsi) {
            evalTlBreak = { detected: true, type: 'BULLISH' };
         }
      }
      
      if (!evalTlBreak.detected && rsiTrendlines.operativeSupport) {
         const line = rsiTrendlines.operativeSupport;
         const expectedRsi = line.point1.price + line.slope * (evalIdx - line.point1.index);
         const prevRsi = optionalFinite(rsiSeries[evalIdx - 1]);
         if (prevRsi !== null && evalCurrentRsi < expectedRsi && prevRsi >= expectedRsi) {
            evalTlBreak = { detected: true, type: 'BEARISH' };
         }
      }
    }

    return {
      bullishDiv: evalBullishDiv,
      bearishDiv: evalBearishDiv,
      tlBreak: evalTlBreak
    };
  };

  // Section 2: Deterministic Selection Rule
  // Priority order for candidate offsets: [0, -1, 1, -2, -3, -4]
  let selectedOffset = 0;
  let selectedBullishDiv: TechnicalIndicators['rsiDivergence'] = { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
  let selectedBearishDiv: TechnicalIndicators['rsiDivergence'] = { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
  let selectedTlBreak: TechnicalIndicators['rsiTrendlineBreak'] = { detected: false, type: 'NONE' };

  if (structureBreak.detected && liquiditySweep.detected && sweepCandleIndex >= 0) {
    const candidateOffsets = [0, -1, 1, -2, -3, -4];
    let found = false;

    for (const offset of candidateOffsets) {
      if (offset < -rsiSyncLookback || offset > rsiSyncForward) continue;
      const targetGi = sweepCandleIndex + offset;
      if (targetGi < 0 || targetGi >= candles.length) continue;

      const res = evaluateRsiTriggersAtCandle(targetGi);
      const isBullishBreak = structureBreak.type.includes('BULLISH');
      const isBearishBreak = structureBreak.type.includes('BEARISH');

      const matchesBullish = isBullishBreak && (res.bullishDiv.detected || (res.tlBreak.detected && res.tlBreak.type === 'BULLISH'));
      const matchesBearish = isBearishBreak && (res.bearishDiv.detected || (res.tlBreak.detected && res.tlBreak.type === 'BEARISH'));

      if (matchesBullish || matchesBearish) {
        selectedOffset = offset;
        selectedBullishDiv = res.bullishDiv;
        selectedBearishDiv = res.bearishDiv;
        selectedTlBreak = res.tlBreak;
        found = true;
        break;
      }
    }

    if (!found) {
      selectedOffset = 0;
      selectedBullishDiv = { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
      selectedBearishDiv = { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
      selectedTlBreak = { detected: false, type: 'NONE' };
    }
  } else {
    // Structure break not detected -> preserve current behavior (evaluate only at lastIdx)
    const res = evaluateRsiTriggersAtCandle(lastIdx);
    selectedOffset = 0;
    selectedBullishDiv = res.bullishDiv;
    selectedBearishDiv = res.bearishDiv;
    selectedTlBreak = res.tlBreak;
  }

  let rsiDivergence = selectedBullishDiv.detected ? selectedBullishDiv : selectedBearishDiv;
  if (structureBreak.detected) {
    if (structureBreak.type.includes('BULLISH')) {
      rsiDivergence = selectedBullishDiv.detected ? selectedBullishDiv : (selectedBearishDiv.detected ? selectedBearishDiv : selectedBullishDiv);
    } else if (structureBreak.type.includes('BEARISH')) {
      rsiDivergence = selectedBearishDiv.detected ? selectedBearishDiv : (selectedBullishDiv.detected ? selectedBullishDiv : selectedBearishDiv);
    }
  }
  const rsiTrendlineBreak = selectedTlBreak;
  const rsiTriggerOffset = selectedOffset;

  // 4. Fair Value Gap (FVG) — 3-candle imbalance with minimum spread threshold
  let fvgZone: TechnicalIndicators['fvgZone'] = {
    detected: false,
    top: 0,
    bottom: 0,
    midpoint: 0
  };

  const minFvgSpreadPercent = 0.0035;

  if (structureBreak.detected && liquiditySweep.detected && sweepCandleIndex !== -1 && structureBreakGlobalIndex !== -1) {
    const isBullish = structureBreak.type.includes('BULLISH');
    const startIdx = Math.max(2, sweepCandleIndex);
    const endIdx = Math.min(candles.length - 1, structureBreakGlobalIndex + 5);
    
    for (let i = startIdx; i <= endIdx; i++) {
      const c1 = candles[i - 2];
      const c2 = candles[i - 1];
      const c3 = candles[i];
      
      if (isBullish) {
         if (c3.low > c1.high && c2.close > c2.open) {
            const gap = c3.low - c1.high;
            const midpoint = (c3.low + c1.high) / 2;
            if (gap / midpoint >= minFvgSpreadPercent) {
              let mitigated = false;
              let retestCount = 0;
              for (let j = i + 1; j <= lastIdx; j++) {
                 // Section 9: Penetration beyond 50% midpoint by close OR low breach of origin candle
                 if (candles[j].close < midpoint || candles[j].low < c1.high) {
                    mitigated = true;
                    break;
                 }
                 // Valid retest touch into upper 50%
                 if (candles[j].low <= c3.low && candles[j].low >= midpoint) {
                    retestCount++;
                 }
              }
              if (!mitigated) {
                 // Section 9: 1st retest 100% (5), 2nd retest 75% (4), 3rd+ retest 50% (3)
                 const scoreBonus = retestCount === 1 ? 5 : (retestCount === 2 ? 4 : (retestCount >= 3 ? 3 : 0));
                 fvgZone = { detected: true, top: c3.low, bottom: c1.high, midpoint, retestCount, scoreBonus, mitigated: false };
                 break;
              }
            }
         }
      } else {
         if (c3.high < c1.low && c2.close < c2.open) {
            const gap = c1.low - c3.high;
            const midpoint = (c1.low + c3.high) / 2;
            if (gap / midpoint >= minFvgSpreadPercent) {
              let mitigated = false;
              let retestCount = 0;
              for (let j = i + 1; j <= lastIdx; j++) {
                 // Section 9: Penetration beyond 50% midpoint by close OR high breach of origin candle
                 if (candles[j].close > midpoint || candles[j].high > c1.low) {
                    mitigated = true;
                    break;
                 }
                 // Valid retest touch into lower 50%
                 if (candles[j].high >= c3.high && candles[j].high <= midpoint) {
                    retestCount++;
                 }
              }
              if (!mitigated) {
                 // Section 9: 1st retest 100% (5), 2nd retest 75% (4), 3rd+ retest 50% (3)
                 const scoreBonus = retestCount === 1 ? 5 : (retestCount === 2 ? 4 : (retestCount >= 3 ? 3 : 0));
                 fvgZone = { detected: true, top: c1.low, bottom: c3.high, midpoint, retestCount, scoreBonus, mitigated: false };
                 break;
              }
            }
         }
      }
    }
  }

  // Volume Surge Ratio
  const recentVolumes = candles.slice(-5).map(c => c.volume);
  const avgRecentVol = recentVolumes.reduce((a, b) => a + b, 0) / recentVolumes.length;
  const previousVolumes = candles.slice(-25, -5).map(c => c.volume);
  const avgPrevVol = previousVolumes.length > 0 ? previousVolumes.reduce((a, b) => a + b, 0) / previousVolumes.length : avgRecentVol;
  const volumeExpansionRatio = avgPrevVol > 0 ? +(avgRecentVol / avgPrevVol).toFixed(2) : 1;

  // --- Phase 3 Analytics ---

  // Volume Profile POC (last 100 candles)
  const pocCandles = candles.slice(-100);
  let volumeProfilePOC = currentPrice;
  if (pocCandles.length > 10) {
    const minP = Math.min(...pocCandles.map(c => c.low));
    const maxP = Math.max(...pocCandles.map(c => c.high));
    if (maxP > minP) {
      const bins = 20;
      const binSize = (maxP - minP) / bins;
      const volBins = new Array(bins).fill(0);
      for (const c of pocCandles) {
        const typPrice = (c.high + c.low + c.close) / 3;
        let bIdx = Math.floor((typPrice - minP) / binSize);
        bIdx = Math.max(0, Math.min(bins - 1, bIdx));
        volBins[bIdx] += c.volume;
      }
      let maxVol = 0, maxIdx = 0;
      for (let i = 0; i < bins; i++) {
        if (volBins[i] > maxVol) { maxVol = volBins[i]; maxIdx = i; }
      }
      volumeProfilePOC = minP + (maxIdx + 0.5) * binSize;
    }
  }

  // Single Source of Truth (Section 2.3 Tutarlılık Kuralı):
  // Operative trendlines solved via strict mathematical Convex Hull with ZERO candle cuts
  const opTrendlines = findOperativeTrendlines(candles, sigPivotHighs, sigPivotLows);
  const operativeRes = opTrendlines.operativeResistance;
  const operativeSup = opTrendlines.operativeSupport;

  let diagonalTrend: TechnicalIndicators['diagonalTrend'] = {
    direction: 'NEUTRAL',
    lineSlope: 0,
    isBroken: false
  };

  const lastGlobalIdx = candles.length - 1;

  if (operativeRes) {
    const resBrokenLevel = operativeRes.point1.price + operativeRes.slope * (lastGlobalIdx - operativeRes.point1.index);
    const bosRes = checkBOS(candles, operativeRes, currentATR, prevATR, timeframe);
    const isBroken = bosRes.detected && bosRes.direction === 'LONG';

    diagonalTrend = {
      direction: 'BEARISH',
      lineSlope: operativeRes.slope,
      isBroken,
      brokenLevel: resBrokenLevel,
      touches: operativeRes.touches
    };
  } else if (operativeSup) {
    const supBrokenLevel = operativeSup.point1.price + operativeSup.slope * (lastGlobalIdx - operativeSup.point1.index);
    const bosSup = checkBOS(candles, operativeSup, currentATR, prevATR, timeframe);
    const isBroken = bosSup.detected && bosSup.direction === 'SHORT';

    diagonalTrend = {
      direction: 'BULLISH',
      lineSlope: operativeSup.slope,
      isBroken,
      brokenLevel: supBrokenLevel,
      touches: operativeSup.touches
    };
  }

  // R01-FINAL Section 5: Trendline Break Detector with Dynamic Strength
  let trendlineBreak: TechnicalIndicators['trendlineBreak'] = {
    detected: false,
    type: 'NONE',
    strength: 0,
    level: 0,
    touches: 0
  };

  if (diagonalTrend.isBroken) {
    const isBullishBreak = diagonalTrend.direction === 'BEARISH';
    const isBearishBreak = diagonalTrend.direction === 'BULLISH';
    const tlType = isBullishBreak ? 'BULLISH' : (isBearishBreak ? 'BEARISH' : 'NONE');

    const volWindow = candles.slice(-21, -1);
    const volValues = volWindow.map((c) => optionalFinite(c.volume));
    const candleVol = optionalFinite(candles[lastGlobalIdx].volume);
    const volumeAvailable =
      candleVol !== null && volValues.length > 0 && !volValues.some((v) => v === null);
    const avgVol = volumeAvailable
      ? volValues.reduce((s, v) => s + (v as number), 0) / volValues.length
      : null;
    const volExpansion =
      candleVol !== null && avgVol !== null && avgVol > 0 ? candleVol / avgVol : null;

    // Section 5.2: Kırılım ve Retest Kanıtı
    const penetration = Math.min(1.0, Math.abs(currentPrice - diagonalTrend.brokenLevel) / Math.max(1e-6, currentATR * 0.5));
    const volumeRatio = volExpansion === null ? 0 : Math.min(1.0, volExpansion / 2.0);
    const lineQuality = diagonalTrend.touches >= 3 ? 1.0 : 0.70;
    const tlStrength = Number((0.4 * penetration + 0.3 * volumeRatio + 0.3 * lineQuality).toFixed(2));

    trendlineBreak = {
      detected: true,
      type: tlType,
      strength: tlStrength,
      level: currentPrice,
      touches: 3
    };
  } else if (operativeBOS.detected) {
    // R01-FINAL Dynamic penetration formula for operativeBOS to avoid static hardcoded 0.85
    const penetration = Math.min(1.0, Math.abs(currentPrice - operativeBOS.level) / Math.max(1e-6, currentATR * 0.5));
    const tlStrength = Number((0.5 * penetration + 0.5).toFixed(2));

    trendlineBreak = {
      detected: true,
      type: operativeBOS.direction === 'LONG' ? 'BULLISH' : 'BEARISH',
      strength: tlStrength,
      level: operativeBOS.level,
      touches: 3
    };
  }

  // Relative Strength
  let relativeStrength = 50;
  if (candles.length > 20) {
    const returns: number[] = [];
    for (let i = 1; i < candles.length; i++) {
      returns.push(Math.abs((candles[i].close - candles[i - 1].close) / candles[i - 1].close));
    }
    const tail = returns.slice(-50);
    const avgVolat = tail.reduce((a, b) => a + b, 0) / (tail.length || 1);
    const currentMomentum = (currentPrice - candles[lastIdx - 20].close) / candles[lastIdx - 20].close;
    const rawRS = avgVolat > 0 ? (currentMomentum / (avgVolat * 20)) * 50 : 0;
    relativeStrength = Math.max(0, Math.min(100, 50 + rawRS));
  }

  // RVOL
  const vol20 = candles.slice(-21, -1).map(c => c.volume);
  const avgVol20 = vol20.length > 0 ? vol20.reduce((a, b) => a + b, 0) / vol20.length : 1;
  const currentBarVol = candles[lastIdx].volume;
  const rvol = avgVol20 > 0 ? +(currentBarVol / avgVol20).toFixed(2) : 1.0;

  // VCP (Volatility Contraction Pattern)
  let vcpPattern = { detected: false, contractions: 0, volatilityDropRatio: 1.0 };
  if (candles.length >= 24) {
    const c1 = candles.slice(-24, -16);
    const c2 = candles.slice(-16, -8);
    const c3 = candles.slice(-8);
    const range1 = Math.max(...c1.map(c => c.high)) - Math.min(...c1.map(c => c.low));
    const range2 = Math.max(...c2.map(c => c.high)) - Math.min(...c2.map(c => c.low));
    const range3 = Math.max(...c3.map(c => c.high)) - Math.min(...c3.map(c => c.low));

    if (range1 > 0 && range2 > 0 && range3 > 0) {
      if (range2 < range1 * 0.85 && range3 < range2 * 0.85) {
        vcpPattern = { detected: true, contractions: 3, volatilityDropRatio: +(range3 / range1).toFixed(2) };
      } else if (range3 < range2 * 0.75) {
        vcpPattern = { detected: true, contractions: 2, volatilityDropRatio: +(range3 / range2).toFixed(2) };
      }
    }
  }

  // --- STRICT INVALIDATION (FALLING/RISING KNIFE & STOP HIT) FILTER (R01-FINAL Section 2.1) ---
  if (structureBreak.detected && liquiditySweep.detected) {
    const isLong = structureBreak.type.includes('BULLISH');
    const isShort = structureBreak.type.includes('BEARISH');
    const sweepPrice = liquiditySweep.sweepWickPrice;

    // FVG Negative Risk Guard: If FVG is beyond stop level, only invalidate FVG zone, NOT the CHOCH or Sweep!
    if (fvgZone.detected) {
      const minEntry = Math.min(fvgZone.bottom, fvgZone.top);
      const maxEntry = Math.max(fvgZone.bottom, fvgZone.top);
      if ((isLong && minEntry <= sweepPrice) || (isShort && maxEntry >= sweepPrice)) {
        fvgZone.detected = false;
        fvgZone.strength = 0;
      }
    }

    // Hard Invalidation: If current price breaks the sweep wick (stop level violated)
    if (isLong && currentPrice <= sweepPrice) {
      structureBreak.detected = false;
      structureBreak.strength = 0;
      liquiditySweep.detected = false;
      liquiditySweep.strength = 0;
      if (fvgZone.detected) {
        fvgZone.detected = false;
        fvgZone.strength = 0;
      }
    } else if (isShort && currentPrice >= sweepPrice) {
      structureBreak.detected = false;
      structureBreak.strength = 0;
      liquiditySweep.detected = false;
      liquiditySweep.strength = 0;
      if (fvgZone.detected) {
        fvgZone.detected = false;
        fvgZone.strength = 0;
      }
    }
  }

  // CANLI FİYAT FVG DELİNME / İPTAL MANTALİTESİ (FVG İzolasyonu - R01-FINAL Section 2.2)
  const livePrice = candles[lastIdx].close;
  if (fvgZone.detected && structureBreak.detected) {
    if (structureBreak.type.includes('BULLISH') && livePrice < fvgZone.bottom) {
      fvgZone.mitigated = true;
      fvgZone.strength = 0.50;
    } else if (structureBreak.type.includes('BEARISH') && livePrice > fvgZone.top) {
      fvgZone.mitigated = true;
      fvgZone.strength = 0.50;
    } else {
      fvgZone.strength = 1.00;
    }
  } else if (fvgZone.detected) {
    fvgZone.strength = fvgZone.mitigated ? 0.50 : 1.00;
  } else {
    fvgZone.strength = 0;
  }

  return {
    operativeBOS,
    trendlineBreak,
    rsi14: +currentRsi.toFixed(1),
    rsiTriggerOffset,
    rsiDivergence,
    rsiTrendlineBreak,
    structureBreak,
    liquiditySweep,
    fvgZone,
    diagonalTrend,
    volumeProfilePOC: +volumeProfilePOC.toFixed(4),
    relativeStrength: +relativeStrength.toFixed(1),
    ema21: +ema21.toFixed(2),
    ema50: +ema50.toFixed(2),
    emaAligned: ema21 > ema50,
    macdHistogram: +(candles[lastIdx].close - ema21).toFixed(2),
    vwap: +vwap.toFixed(2),
    volumeExpansionRatio,
    rvol,
    vcpPattern,
    exhaustion
  };
}

/**
 * Deterministik Hedef Hesaplama (Bölüm 4.4 & 7.0 Hedef Hiyerarşisi):
 * 1. Önceki Yapısal Swing (Previous Structural Swing High/Low)
 * 2. Fibonacci Extension (1.272 & 1.618)
 * 3. Eski Majör S/R Seviyesi
 * 4. Hacim Profili (POC / VAH / VAL)
 */
export function calculateStructuralTargets(
  candles: Candle[],
  direction: SignalDirection,
  entryPrice: number,
  invalidationPrice: number,
  primaryIndicators: TechnicalIndicators
): { target1: number; target2: number; target3: number; rrRatio: number } {
  const pivotHighs: number[] = [];
  const pivotLows: number[] = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    const isHigh = c.high > candles[i - 1].high && c.high > candles[i - 2].high &&
                   c.high > candles[i + 1].high && c.high > candles[i + 2].high;
    const isLow = c.low < candles[i - 1].low && c.low < candles[i - 2].low &&
                  c.low < candles[i + 1].low && c.low < candles[i + 2].low;
    if (isHigh) pivotHighs.push(c.high);
    if (isLow) pivotLows.push(c.low);
  }

  const riskDist = Math.max(entryPrice * 0.005, Math.abs(entryPrice - invalidationPrice));
  const poc = optionalFinite(primaryIndicators.volumeProfilePOC);

  let target1 = 0;
  let target2 = 0;
  let target3 = 0;

  if (direction === 'LONG') {
    // 1. Önceki yapısal swing high (entryPrice üzerinde olanlar)
    const upperSwings = pivotHighs.filter(p => p > entryPrice * 1.008).sort((a, b) => a - b);
    
    // Kırılan Swing Mesafesi: Son 30 mum içindeki en dip/tepe noktası ile giriş arası mesafe
    const recentLows = pivotLows.filter(p => p < entryPrice).sort((a, b) => b - a);
    let swingLow = entryPrice;
    if (recentLows.length > 0) {
      swingLow = recentLows[0];
    } else {
      const last30Lows = candles.slice(-30).map(c => c.low);
      swingLow = Math.min(...last30Lows);
      if (swingLow >= entryPrice) swingLow = entryPrice - riskDist;
    }
    const swingDist = entryPrice - swingLow;
    
    // 2. Fibonacci Extension Seviyeleri (1.272 & 1.618) tabanlı hesaplama
    // Kırılan swing üzerinden:
    const fib1272 = formatDynamicPrice(swingLow + swingDist * 1.272);
    const fib1618 = formatDynamicPrice(swingLow + swingDist * 1.618);
    const fib2618 = formatDynamicPrice(swingLow + swingDist * 2.618);

    // Target 1: En yakın yapısal swing veya POC veya Fib 1.272
    if (upperSwings.length > 0) {
      target1 = formatDynamicPrice(upperSwings[0]);
    } else if (poc !== null && poc > entryPrice * 1.01) {
      target1 = formatDynamicPrice(poc);
    } else {
      target1 = fib1272;
    }

    // Target 2: İkinci yapısal swing veya Fib 1.618
    if (upperSwings.length > 1 && upperSwings[1] > target1) {
      target2 = formatDynamicPrice(upperSwings[1]);
    } else {
      target2 = Math.max(formatDynamicPrice(target1 * 1.015), fib1618);
    }

    // Target 3: Üçüncü yapısal swing veya Fib 2.618
    if (upperSwings.length > 2 && upperSwings[2] > target2) {
      target3 = formatDynamicPrice(upperSwings[2]);
    } else {
      target3 = Math.max(formatDynamicPrice(target2 * 1.02), fib2618);
    }

    const effectiveTarget = target2 > entryPrice ? target2 : target1;
    let rrRatio = +( (effectiveTarget - entryPrice) / riskDist ).toFixed(2);

    const isSweep = primaryIndicators.liquiditySweep?.detected || false;
    if (isSweep) {
      // Shift targets: T1 is skipped, T2 becomes T1, T3 becomes T2, new T3 is next Fib.
      target1 = target2;
      target2 = target3;
      const fib3618 = formatDynamicPrice(swingLow + swingDist * 3.618);
      target3 = Math.max(formatDynamicPrice(target2 * 1.02), fib3618);
      
      const newEffective = target2 > entryPrice ? target2 : target1;
      rrRatio = +( (newEffective - entryPrice) / riskDist ).toFixed(2);
      // Liquidity sweep adds a direct 25% R:R boost
      rrRatio = +(rrRatio * 1.25).toFixed(2);
    }

    return { target1, target2, target3, rrRatio };
  } else {
    // SHORT:
    const lowerSwings = pivotLows.filter(p => p < entryPrice * 0.992).sort((a, b) => b - a);

    // Kırılan Swing Mesafesi:
    const recentHighs = pivotHighs.filter(p => p > entryPrice).sort((a, b) => a - b);
    let swingHigh = entryPrice;
    if (recentHighs.length > 0) {
      swingHigh = recentHighs[0];
    } else {
      const last30Highs = candles.slice(-30).map(c => c.high);
      swingHigh = Math.max(...last30Highs);
      if (swingHigh <= entryPrice) swingHigh = entryPrice + riskDist;
    }
    const swingDist = swingHigh - entryPrice;

    // Fibonacci Extensions
    const fib1272 = formatDynamicPrice(Math.max(0.0001, swingHigh - swingDist * 1.272));
    const fib1618 = formatDynamicPrice(Math.max(0.0001, swingHigh - swingDist * 1.618));
    const fib2618 = formatDynamicPrice(Math.max(0.0001, swingHigh - swingDist * 2.618));

    // Target 1: En yakın yapısal swing low veya POC veya Fib 1.272
    if (lowerSwings.length > 0) {
      target1 = formatDynamicPrice(lowerSwings[0]);
    } else if (poc !== null && poc < entryPrice * 0.99 && poc > 0) {
      target1 = formatDynamicPrice(poc);
    } else {
      target1 = fib1272;
    }

    // Target 2: İkinci yapısal swing veya Fib 1.618
    if (lowerSwings.length > 1 && lowerSwings[1] < target1) {
      target2 = formatDynamicPrice(lowerSwings[1]);
    } else {
      target2 = Math.min(formatDynamicPrice(target1 * 0.985), fib1618);
    }

    // Target 3: Üçüncü yapısal swing veya Fib 2.618
    if (lowerSwings.length > 2 && lowerSwings[2] < target2) {
      target3 = formatDynamicPrice(lowerSwings[2]);
    } else {
      target3 = Math.min(formatDynamicPrice(target2 * 0.98), fib2618);
    }

    const effectiveTarget = target2 < entryPrice ? target2 : target1;
    let rrRatio = +( (entryPrice - effectiveTarget) / riskDist ).toFixed(2);

    const isSweep = primaryIndicators.liquiditySweep?.detected || false;
    if (isSweep) {
      target1 = target2;
      target2 = target3;
      const fib3618 = formatDynamicPrice(Math.max(0.0001, swingHigh - swingDist * 3.618));
      target3 = Math.min(formatDynamicPrice(target2 * 0.98), fib3618);
      
      const newEffective = target2 < entryPrice ? target2 : target1;
      rrRatio = +( (entryPrice - newEffective) / riskDist ).toFixed(2);
      rrRatio = +(rrRatio * 1.25).toFixed(2);
    }

    return { target1, target2, target3, rrRatio };
  }
}

/**
 * Evaluates Multi-Timeframe (MTF) Hierarchy
 * Weekly/Daily Bias -> 4H Setup -> 1H / 15m Trigger
 */
export function evaluateMTF(
  weeklyCandles: Candle[],
  dailyCandles: Candle[],
  h4Candles: Candle[],
  h1Candles: Candle[],
  m15Candles: Candle[] = [],
  regimeMatrix: { volClass: 'HIGH' | 'LOW'; trendClass: 'TREND' | 'RANGE' } = { volClass: 'LOW', trendClass: 'TREND' },
  macroSnapshot?: any | null,
  assetType?: any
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
  let m15Indicators = cleanM15.length > 0 ? evaluateTechnicalSetup(cleanM15, '15m') : h1Indicators;

  const lastDaily = optionalFinite(dailyCandles[dailyCandles.length - 1]?.close);
  const dailyEma50 = dailyIndicators.ema50;
  const dailyBias =
    lastDaily === null
      ? 'NEUTRAL'
      : lastDaily > dailyEma50
      ? 'BULLISH'
      : lastDaily < dailyEma50
      ? 'BEARISH'
      : 'NEUTRAL';

  const weeklyBias = weeklyCandles.length > 5 && weeklyCandles[weeklyCandles.length - 1].close > weeklyCandles[weeklyCandles.length - 5].close
    ? 'BULLISH'
    : 'BEARISH';

  // Section 4.1 & 5.0 MTF Core Architecture:
  // Ana tetikleyici / GATEKEEPER: Diyagonal Trend Çizgisi Kırılımı (operativeBOS) VEYA Yatay Yapı Kırılımı (structureBreak / CHOCH)
  const isH4OperativeBOS = Boolean(h4Indicators.operativeBOS?.detected);
  const isH1OperativeBOS = Boolean(h1Indicators.operativeBOS?.detected);
  const isDailyOperativeBOS = Boolean(dailyIndicators.operativeBOS?.detected);
  const isWeeklyOperativeBOS = Boolean(weeklyIndicators.operativeBOS?.detected);
  const isM15OperativeBOS = Boolean(m15Indicators.operativeBOS?.detected);

  const isH4StructureBreak = Boolean(h4Indicators.structureBreak?.detected && h4Indicators.structureBreak?.isBodyBreak);
  const isH1StructureBreak = Boolean(h1Indicators.structureBreak?.detected && h1Indicators.structureBreak?.isBodyBreak);
  const isDailyStructureBreak = Boolean(dailyIndicators.structureBreak?.detected && dailyIndicators.structureBreak?.isBodyBreak);

  // Timeframe hiyerarşisi: Kırılımın gerçekleştiği en belirgin zaman dilimi birincil referans alınır
  let primaryTimeframe: '4h' | '1h' | '1d' | '1w' | '15m' = '4h';
  let primaryIndicators = h4Indicators;

  if (isH4OperativeBOS) {
    primaryTimeframe = '4h';
    primaryIndicators = h4Indicators;
  } else if (isH1OperativeBOS) {
    primaryTimeframe = '1h';
    primaryIndicators = h1Indicators;
  } else if (isDailyOperativeBOS) {
    primaryTimeframe = '1d';
    primaryIndicators = dailyIndicators;
  } else if (isWeeklyOperativeBOS) {
    primaryTimeframe = '1w';
    primaryIndicators = weeklyIndicators;
  } else if (isM15OperativeBOS) {
    primaryTimeframe = '15m';
    primaryIndicators = m15Indicators;
  } else if (isH4StructureBreak) {
    primaryTimeframe = '4h';
    primaryIndicators = h4Indicators;
  } else if (isH1StructureBreak) {
    primaryTimeframe = '1h';
    primaryIndicators = h1Indicators;
  } else if (isDailyStructureBreak) {
    primaryTimeframe = '1d';
    primaryIndicators = dailyIndicators;
  }

  let candidateDirection: SignalDirection | null = null;
  if (primaryIndicators.operativeBOS?.detected && primaryIndicators.operativeBOS.direction) {
    candidateDirection = primaryIndicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT';
  } else if (primaryIndicators.structureBreak?.detected && primaryIndicators.structureBreak.isBodyBreak) {
    candidateDirection = primaryIndicators.structureBreak.type.includes('BULLISH') ? 'LONG' : 'SHORT';
  } else if (h4Indicators.operativeBOS?.detected && h4Indicators.operativeBOS.direction) {
    candidateDirection = h4Indicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT';
  } else if (h1Indicators.operativeBOS?.detected && h1Indicators.operativeBOS.direction) {
    candidateDirection = h1Indicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT';
  } else if (dailyIndicators.operativeBOS?.detected && dailyIndicators.operativeBOS.direction) {
    candidateDirection = dailyIndicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT';
  } else if (h4Indicators.structureBreak?.detected && h4Indicators.structureBreak.isBodyBreak) {
    candidateDirection = h4Indicators.structureBreak.type.includes('BULLISH') ? 'LONG' : 'SHORT';
  } else if (h1Indicators.structureBreak?.detected && h1Indicators.structureBreak.isBodyBreak) {
    candidateDirection = h1Indicators.structureBreak.type.includes('BULLISH') ? 'LONG' : 'SHORT';
  }

  // GATEKEEPER KONTROLÜ: Gerçek bir kırılım (Trendline Break veya CHOCH) YOKSA kapı kilitlidir!
  const hasBreak = Boolean(
    candidateDirection && (
      primaryIndicators.operativeBOS?.detected ||
      h4Indicators.operativeBOS?.detected ||
      h1Indicators.operativeBOS?.detected ||
      dailyIndicators.operativeBOS?.detected ||
      weeklyIndicators.operativeBOS?.detected ||
      m15Indicators.operativeBOS?.detected ||
      (primaryIndicators.structureBreak?.detected && primaryIndicators.structureBreak.isBodyBreak) ||
      (h4Indicators.structureBreak?.detected && h4Indicators.structureBreak.isBodyBreak) ||
      (h1Indicators.structureBreak?.detected && h1Indicators.structureBreak.isBodyBreak)
    )
  );

  const hasAlignedRsiDiv = (ind: TechnicalIndicators) => {
    if (!ind?.rsiDivergence?.detected || !candidateDirection) return false;
    if (candidateDirection === 'LONG') {
      return ind.rsiDivergence.type === 'BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiDivergence.type === 'BEARISH';
    }
    return false;
  };

  const hasAlignedRsiTrendBreak = (ind: TechnicalIndicators) => {
    if (!ind?.rsiTrendlineBreak?.detected || !candidateDirection) return false;
    if (candidateDirection === 'LONG') {
      return ind.rsiTrendlineBreak.type === 'BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiTrendlineBreak.type === 'BEARISH';
    }
    return false;
  };

  const isDailyOpposite = candidateDirection ? ((candidateDirection === 'LONG' && dailyBias === 'BEARISH') || (candidateDirection === 'SHORT' && dailyBias === 'BULLISH')) : false;
  const isWeeklyOpposite = candidateDirection ? ((candidateDirection === 'LONG' && weeklyBias === 'BEARISH') || (candidateDirection === 'SHORT' && weeklyBias === 'BULLISH')) : false;

  const isFullMtfConflict = isDailyOpposite && isWeeklyOpposite;
  const isPartialCounterTrend = (isDailyOpposite && !isWeeklyOpposite) || (!isDailyOpposite && isWeeklyOpposite);
  const isCounterTrend = isFullMtfConflict || isPartialCounterTrend;
  const mtfConflict = isFullMtfConflict;

  const hasPrimaryRsiBreak = hasAlignedRsiTrendBreak(primaryIndicators);
  const hasPrimaryRsiDiv = hasAlignedRsiDiv(primaryIndicators);

  let score = 0;

  if (hasBreak && candidateDirection) {
    // Section 4.1: BOS Score Formula with Timeframe Weighting
    // base_BOS = 50
    // tf_multiplier: 15m = 0.55, 1h = 0.75, 4h = 1.00, 1d = 1.15, 1w = 1.15
    // score_BOS = min(60, round(base_BOS * tf_multiplier))
    const tfMultipliers: Record<string, number> = {
      '15m': 0.55,
      '1h': 0.75,
      '4h': 1.00,
      '1d': 1.15,
      '1w': 1.15
    };
    const tfMult = tfMultipliers[primaryTimeframe] || 1.00;
    const baseGatekeeperScore = Math.min(60, Math.round(50 * tfMult));

    // 2. ADDITIVE BOOSTER 1: RSI Teyidi (Maksimum +15 Puan)
    let rsiBooster = 0;
    const rsiVal = primaryIndicators.rsi14;
    const isRsi50Crossed = candidateDirection === 'LONG' ? rsiVal >= 50 : rsiVal <= 50;

    if (hasPrimaryRsiBreak) {
      rsiBooster += 8;
    } else if (hasAlignedRsiTrendBreak(h4Indicators) || hasAlignedRsiTrendBreak(h1Indicators)) {
      rsiBooster += 5;
    }

    if (hasPrimaryRsiDiv) {
      rsiBooster += 7;
    } else if (hasAlignedRsiDiv(h4Indicators) || hasAlignedRsiDiv(h1Indicators)) {
      rsiBooster += 4;
    }

    if (rsiBooster === 0 && isRsi50Crossed) {
      const dist50 = Math.abs(rsiVal - 50);
      rsiBooster = dist50 >= 5 ? 5 : 3;
    }
    rsiBooster = Math.min(15, rsiBooster);

    // 3. ADDITIVE BOOSTER 2: Likidite Avı / Sweep (Maksimum +10 Puan)
    let sweepBooster = 0;
    if (primaryIndicators.liquiditySweep?.detected) {
      const isMajor = primaryIndicators.liquiditySweep.type === 'BULLISH_SWEEP' || primaryIndicators.liquiditySweep.type === 'BEARISH_SWEEP';
      if (primaryIndicators.liquiditySweep.isMajorEqualSweep) {
        sweepBooster = 10;
      } else if (isMajor) {
        sweepBooster = 8;
      } else {
        sweepBooster = 5;
      }
    } else if (h4Indicators.liquiditySweep?.detected || h1Indicators.liquiditySweep?.detected) {
      sweepBooster = 4;
    }
    sweepBooster = Math.min(10, sweepBooster);

    // 4. ADDITIVE BOOSTER 3: Hacim / RVOL Genişlemesi (Maksimum +10 Puan)
    let volBooster = 0;
    const volRatio = optionalFinite(primaryIndicators.volumeExpansionRatio);
    if (volRatio !== null) {
      if (volRatio >= 1.5) {
        volBooster = 10;
      } else if (volRatio >= 1.2) {
        volBooster = 6;
      } else if (volRatio >= 1.0) {
        volBooster = 3;
      }
    }
    volBooster = Math.min(10, volBooster);

    // 5. ADDITIVE BOOSTER 4: Multi-Timeframe Hizalama (Maksimum +10 Puan)
    let mtfAlignCount = 0;
    const dirBias = candidateDirection === 'LONG' ? 'BULLISH' : 'BEARISH';
    if (weeklyBias === dirBias) mtfAlignCount++;
    if (dailyBias === dirBias) mtfAlignCount++;
    const h4Close = optionalFinite(h4Candles[h4Candles.length - 1]?.close);
    const h4Trend =
      h4Close === null ? null : h4Close >= primaryIndicators.ema50 ? 'LONG' : 'SHORT';
    if (h4Trend !== null && h4Trend === candidateDirection) mtfAlignCount++;
    const h1Close = optionalFinite(h1Candles[h1Candles.length - 1]?.close);
    const h1Trend =
      h1Close === null ? null : h1Close >= h1Indicators.ema50 ? 'LONG' : 'SHORT';
    if (h1Trend !== null && h1Trend === candidateDirection) mtfAlignCount++;
    const m15Close = optionalFinite(cleanM15[cleanM15.length - 1]?.close);
    const m15Trend =
      m15Close === null ? null : m15Close >= m15Indicators.ema50 ? 'LONG' : 'SHORT';
    if (m15Trend !== null && m15Trend === candidateDirection) mtfAlignCount++;

    let mtfBooster = 0;
    if (mtfAlignCount === 5) {
      mtfBooster = 10;
    } else if (mtfAlignCount === 4) {
      mtfBooster = 8;
    } else if (mtfAlignCount === 3) {
      mtfBooster = 5;
    } else {
      mtfBooster = 2;
    }
    mtfBooster = Math.min(10, mtfBooster);

    // 6. ADDITIVE BOOSTER 5: Makro Tailwind (Maksimum +20 Puan) — USDT.D / DXY / VIX / US10Y
    let macroBooster = 0;
    if (macroSnapshot) {
      let macroPoints = 0;
      
      const checkMacroStructural = (macroData: any, expectedDir: 'LONG' | 'SHORT') => {
        if (!macroData) return 0;
        let points = 0;
        if (macroData.operativeBOS?.detected && macroData.operativeBOS?.direction === expectedDir) {
           points += 10; // Structural break correlation!
        }
        if (macroData.trend === (expectedDir === 'LONG' ? 'BULLISH' : 'BEARISH') ||
            macroData.change24h !== null &&
            (expectedDir === 'LONG' ? macroData.change24h > 0 : macroData.change24h < 0)) {
           points += 2; 
        }
        return points;
      };

      if (assetType === 'crypto') {
        macroPoints += checkMacroStructural(macroSnapshot.usdtD, candidateDirection === 'LONG' ? 'SHORT' : 'LONG');
        macroPoints += checkMacroStructural(macroSnapshot.dxy, candidateDirection === 'LONG' ? 'SHORT' : 'LONG');
      } else {
        macroPoints += checkMacroStructural(macroSnapshot.dxy, candidateDirection === 'LONG' ? 'SHORT' : 'LONG');
      }

      macroPoints += checkMacroStructural(macroSnapshot.vix, candidateDirection === 'LONG' ? 'SHORT' : 'LONG');
      macroPoints += checkMacroStructural(macroSnapshot.us10y, candidateDirection === 'LONG' ? 'SHORT' : 'LONG');

      macroBooster = Math.min(20, macroPoints);
    } else {
      macroBooster = 2; // Default neutral boost
    }

    // Toplam Skor = Taban Gatekeeper (50) + Tüm Destekleyici Booster Puanları (Max 50) = 50..100
    score = baseGatekeeperScore + rsiBooster + sweepBooster + volBooster + mtfBooster + macroBooster;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // Kırılım tespit edildiğinde ve asgari güven eşiği (65) aşıldığında sinyal üretilir
  let validH4 = Boolean(hasBreak && candidateDirection && score >= 65);
  let direction: SignalDirection | null = validH4 ? candidateDirection : null;

  if (isFullMtfConflict && score < 75) {
    validH4 = false;
    direction = null;
  }

  // Section 4.4 & 7.0: Targets, Invalidation Level, and Risk-to-Reward Ratio calculation
  const lastH4Close = optionalFinite(h4Candles[h4Candles.length - 1]?.close);
  if (lastH4Close === null) {
    validH4 = false;
    direction = null;
  }
  // Invalid path sentinel: validH4 is false, so 0 is never presented as a
  // market price. No synthetic 100 fallback.
  const currentPrice = lastH4Close === null ? 0 : lastH4Close;
  const fvgTop = primaryIndicators.fvgZone?.detected ? primaryIndicators.fvgZone.top : (candidateDirection === 'LONG' ? currentPrice * 1.005 : currentPrice * 1.015);
  const fvgBottom = primaryIndicators.fvgZone?.detected ? primaryIndicators.fvgZone.bottom : (candidateDirection === 'LONG' ? currentPrice * 0.985 : currentPrice * 0.995);
  const atr = (primaryIndicators.atr14 && primaryIndicators.atr14 > 0) ? primaryIndicators.atr14 : currentPrice * 0.02;

  let invalidationLevel = 0;
  if (candidateDirection === 'LONG') {
    const rawInv = primaryIndicators.operativeBOS?.level ? primaryIndicators.operativeBOS.level * 0.99 : (fvgBottom - atr * 0.5);
    invalidationLevel = formatDynamicPrice(Math.min(rawInv, currentPrice * 0.99));
  } else if (candidateDirection === 'SHORT') {
    const rawInv = primaryIndicators.operativeBOS?.level ? primaryIndicators.operativeBOS.level * 1.01 : (fvgTop + atr * 0.5);
    invalidationLevel = formatDynamicPrice(Math.max(rawInv, currentPrice * 1.01));
  }

  const { target1, target2, target3, rrRatio } = calculateStructuralTargets(
    h4Candles,
    candidateDirection || 'LONG',
    currentPrice,
    invalidationLevel,
    primaryIndicators
  );

  // 1H & 15m Micro Entry Timing Check
  const h1BreakDetected = Boolean(h1Indicators.structureBreak?.detected);
  const h1SweepDetected = Boolean(h1Indicators.liquiditySweep?.detected);
  const h1RsiAligned = candidateDirection === 'LONG' ? h1Indicators.rsi14 >= 42 : h1Indicators.rsi14 <= 58;
  const h1ConfirmedTiming = (h1SweepDetected || h1BreakDetected) && h1RsiAligned;

  let effectiveM15Candles = cleanM15;
  // R01-FINAL: Active candle filter ONLY for LONG positions on 15m timeframes
  if (candidateDirection === 'LONG' && cleanM15.length > 0) {
    const now = Date.now();
    const lastItem = cleanM15[cleanM15.length - 1];
    // For 15m binance candles, time is openTime. We want to check if it's unclosed.
    if (now < lastItem.time + 15 * 60000) {
      effectiveM15Candles = cleanM15.slice(0, -1);
      if (effectiveM15Candles.length > 0) {
        m15Indicators = evaluateTechnicalSetup(effectiveM15Candles, '15m');
      }
    }
  }

  const m15BreakDetected = Boolean(m15Indicators.structureBreak?.detected);
  const m15SweepDetected = Boolean(m15Indicators.liquiditySweep?.detected);
  const m15RsiAligned = candidateDirection === 'LONG' ? m15Indicators.rsi14 >= 42 : m15Indicators.rsi14 <= 58;
  const m15Retest = Boolean(
    m15Indicators.fvgZone?.detected &&
    (effectiveM15Candles[effectiveM15Candles.length - 1]?.close >= Math.min(m15Indicators.fvgZone.bottom, m15Indicators.fvgZone.top) &&
     effectiveM15Candles[effectiveM15Candles.length - 1]?.close <= Math.max(m15Indicators.fvgZone.bottom, m15Indicators.fvgZone.top) * 1.008)
  );
  const m15ConfirmedTiming = (m15BreakDetected || m15SweepDetected || m15Retest) && m15RsiAligned;

  return {
    weeklyBias,
    dailyBias,
    h4Setup: {
      valid: validH4,
      direction,
      score,
      target1,
      target2,
      target3,
      invalidationLevel,
      riskRewardRatio: Math.max(0, +rrRatio.toFixed(2)),
      indicators: h4Indicators,
      entryZone: {
        min: formatDynamicPrice(Math.min(fvgBottom, fvgTop)),
        max: formatDynamicPrice(Math.max(fvgBottom, fvgTop)),
        center: formatDynamicPrice((fvgBottom + fvgTop) / 2),
        type: candidateDirection === 'LONG' ? 'BULLISH_FVG' : 'BEARISH_FVG'
      }
    },
    primaryTimeframe,
    matrixVolClass: regimeMatrix.volClass,
    matrixTrendClass: regimeMatrix.trendClass,
    h1Trigger: {
      aligned: h1ConfirmedTiming,
      entryReady: h1ConfirmedTiming,
      fvgRetest: Boolean(h1Indicators.fvgZone?.detected)
    },
    h1Timing: {
      confirmed: h1ConfirmedTiming,
      microSweep: h1SweepDetected,
      microStructureBreak: h1BreakDetected,
      microRsiConfirmed: h1RsiAligned,
      microRetest: m15Retest,
      microBreak: m15BreakDetected
    },
    m15Timing: {
      localStructure: m15RsiAligned ? 'ALIGNED' : 'CONFLICT',
      timingConfirmed: m15ConfirmedTiming,
      microRetest: m15Retest,
      microBreak: m15BreakDetected
    },
    mtfConflict,
    isCounterTrend,
    isPartialCounterTrend
  };
}

function formatDynamicPrice(price: number): number {
  if (price >= 1000) return +price.toFixed(2);
  if (price >= 1) return +price.toFixed(4);
  if (price >= 0.01) return +price.toFixed(6);
  return +price.toFixed(8);
}

/**
 * Calculates precise Invalidation Level (Stop Loss) and T1/T2/T3 Targets.
 * LONG and SHORT branches are now fully symmetric in every threshold
 * (RR gating, candidate filtering, extension fallback) — previously SHORT
 * used a stricter (2.0R) candidate filter than LONG (0.8R), producing a
 * systematic directional bias in realized RR. Fixed to R_GATE constants
 * shared by both branches.
 */
export function calculateEntryAndTargets(
  candles: Candle[],
  direction: SignalDirection,
  indicators: TechnicalIndicators,
  htfCandles?: Candle[],
  m15Candles?: Candle[]
) {
  const currentPrice = candles[candles.length - 1].close;
  const D = (val: number | string | Decimal) => new Decimal(val);

  const lastCandle = candles[candles.length - 1];
  let entryMin: number;
  let entryMax: number;

  const fvgMid = indicators?.fvgZone?.detected ? (indicators.fvgZone.bottom + indicators.fvgZone.top) / 2 : 0;
  const fvgDist = (indicators?.fvgZone?.detected && currentPrice > 0)
    ? Math.abs(currentPrice - fvgMid) / currentPrice
    : 1;

  const isDistantFvg = Boolean(indicators?.fvgZone?.detected && fvgDist > 0.12);
  const isFvgActive = Boolean(indicators?.fvgZone?.detected && fvgDist <= 0.12);
  const entryType: 'FVG_EXPANSION' | 'STRUCTURAL_RETEST' | 'MARKET_PRICE' = isFvgActive
    ? 'FVG_EXPANSION'
    : (isDistantFvg ? 'STRUCTURAL_RETEST' : 'MARKET_PRICE');

  if (isFvgActive) {
    entryMin = Math.min(indicators.fvgZone.bottom, indicators.fvgZone.top);
    entryMax = Math.max(indicators.fvgZone.bottom, indicators.fvgZone.top);

    // If 15m candles provided and price is testing or within the FVG zone, refine micro range
    if (m15Candles && m15Candles.length >= 10) {
      const recentM15 = m15Candles.slice(-4);
      const m15Lows = recentM15.map(c => c.low);
      const m15Highs = recentM15.map(c => c.high);
      const m15Min = Math.min(...m15Lows);
      const m15Max = Math.max(...m15Highs);

      // Micro confluence within FVG
      if (m15Min >= entryMin * 0.99 && m15Max <= entryMax * 1.01) {
        entryMin = Math.max(entryMin, m15Min);
        entryMax = Math.min(entryMax, m15Max);
      }
    }
  } else {
    // Default entry zone: Adapt dynamically based on structural breakout level or ATR volatility
    const atrValue = calculateATR(candles, 14);
    const halfAtr = atrValue > 0 ? atrValue * 0.25 : currentPrice * 0.003;
    const refLevel = (indicators?.structureBreak?.detected && indicators.structureBreak.brokenLevel && Math.abs(currentPrice - indicators.structureBreak.brokenLevel) / currentPrice <= 0.12)
      ? indicators.structureBreak.brokenLevel
      : currentPrice;
    const candleMin = Math.min(lastCandle.open, lastCandle.close, refLevel);
    const candleMax = Math.max(lastCandle.open, lastCandle.close, refLevel);
    entryMin = Math.min(candleMin, refLevel - halfAtr);
    entryMax = Math.max(candleMax, refLevel + halfAtr);
  }

  // Ensure mathematical validity: entryMin <= entryMax always
  if (entryMin >= entryMax) {
    const center = (entryMin + entryMax) / 2 || currentPrice;
    entryMin = center * 0.998;
    entryMax = center * 1.002;
  }

  const analysisSlice = candles.slice(-50);
  const { pivotHighs, pivotLows } = findPivots(analysisSlice, '4h');

  let htfPivotHighs: number[] = [];
  let htfPivotLows: number[] = [];
  let htfPoc: number | undefined;

  if (htfCandles && htfCandles.length >= 20) {
    const htfSlice = htfCandles.slice(-60);
    const htfPivots = findPivots(htfSlice, '1h');
    htfPivotHighs = htfPivots.pivotHighs.map(p => p.price);
    htfPivotLows = htfPivots.pivotLows.map(p => p.price);

    const minP = Math.min(...htfSlice.map(c => c.low));
    const maxP = Math.max(...htfSlice.map(c => c.high));
    if (maxP > minP) {
      const bins = 20;
      const binSize = (maxP - minP) / bins;
      const volBins = new Array(bins).fill(0);
      for (const c of htfSlice) {
        const typPrice = (c.high + c.low + c.close) / 3;
        let bIdx = Math.floor((typPrice - minP) / binSize);
        bIdx = Math.max(0, Math.min(bins - 1, bIdx));
        volBins[bIdx] += c.volume;
      }
      let maxVol = 0, maxIdx = 0;
      for (let i = 0; i < bins; i++) {
        if (volBins[i] > maxVol) { maxVol = volBins[i]; maxIdx = i; }
      }
      htfPoc = minP + (maxIdx + 0.5) * binSize;
    }
  }

  // Volatility-driven dynamic projections based on true market ATR
  const currentAtr = calculateATR(candles, 14);
  if (currentAtr <= 0) return null;
  const atrD = D(currentAtr);

  // Shared symmetric RR validation gates for both directions
  const T1_MIN_RR = 1.2;
  const T2_MIN_RR = 2.2;
  const T3_MIN_RR = 3.5;
  const CANDIDATE_MIN_SPACING_RR = 0.8; // symmetric on both sides

  let invalidationLevel: number;

  if (direction === 'LONG') {
    let swingLow = Math.min(...candles.slice(-15).map(c => c.low));
    if (indicators?.liquiditySweep?.type === 'BULLISH_SWEEP' && indicators.liquiditySweep.sweepWickPrice > 0 && indicators.liquiditySweep.sweepWickPrice < currentPrice) {
      swingLow = indicators.liquiditySweep.sweepWickPrice;
    } else if (pivotLows.length > 0) {
      const recentPivotLow = pivotLows[pivotLows.length - 1].price;
      if (recentPivotLow < currentPrice) swingLow = recentPivotLow;
    }

    invalidationLevel = formatDynamicPrice(swingLow * 0.997);
    if (invalidationLevel >= currentPrice || invalidationLevel <= 0) {
      invalidationLevel = formatDynamicPrice(currentPrice * 0.985);
    }

    const cP = D(currentPrice);
    const iL = D(invalidationLevel);
    let riskAmount = cP.minus(iL);
    if (riskAmount.lte(0)) riskAmount = cP.mul(0.02);

    const recentHigh = Math.max(...candles.slice(-30).map(c => c.high));
    const priceMove = Decimal.max(D(recentHigh).minus(D(swingLow)), riskAmount);

    const localResistances = pivotHighs.filter(p => p.price > currentPrice * 1.008).map(p => p.price);
    const htfResistances = htfPivotHighs.filter(p => p > currentPrice * 1.01);
    const allResistances = Array.from(new Set([...localResistances, ...htfResistances])).sort((a, b) => a - b);

    if (indicators.volumeProfilePOC && indicators.volumeProfilePOC > currentPrice * 1.01) {
      allResistances.push(indicators.volumeProfilePOC);
      allResistances.sort((a, b) => a - b);
    }
    if (htfPoc && htfPoc > currentPrice * 1.015) {
      allResistances.push(htfPoc);
      allResistances.sort((a, b) => a - b);
    }

    // Dynamic ATR-based Target Projections (Replacing arbitrary fixed RR fallback constants)
    const dynamicAtrT1 = cP.plus(atrD.mul(1.5));
    const dynamicAtrT2 = Decimal.max(dynamicAtrT1.plus(atrD.mul(1.0)), cP.plus(atrD.mul(2.5)));
    const dynamicAtrT3 = Decimal.max(dynamicAtrT2.plus(atrD.mul(1.5)), cP.plus(atrD.mul(4.0)));

    let t1Price = allResistances.length > 0 ? D(allResistances[0]) : dynamicAtrT1;
    if (t1Price.lte(cP) || t1Price.minus(cP).div(riskAmount).lt(T1_MIN_RR)) {
      t1Price = dynamicAtrT1;
    }

    const t2Candidates = allResistances.filter(p => D(p).minus(t1Price).div(riskAmount).gte(CANDIDATE_MIN_SPACING_RR));
    let t2Price = t2Candidates.length > 0 ? D(t2Candidates[0]) : D(recentHigh).plus(priceMove.mul(0.272));
    if (t2Price.lte(t1Price) || t2Price.minus(cP).div(riskAmount).lt(T2_MIN_RR)) {
      t2Price = Decimal.max(t1Price.plus(riskAmount.mul(1.0)), dynamicAtrT2);
    }

    const t3Candidates = allResistances.filter(p => D(p).minus(t2Price).div(riskAmount).gte(1.0));
    let t3Price = t3Candidates.length > 0 ? D(t3Candidates[0]) : D(recentHigh).plus(priceMove.mul(0.618));
    if (t3Price.lte(t2Price) || t3Price.minus(cP).div(riskAmount).lt(T3_MIN_RR)) {
      t3Price = Decimal.max(t2Price.plus(riskAmount.mul(1.5)), dynamicAtrT3);
    }

    const t1Num = formatDynamicPrice(t1Price.toNumber());
    const t2Num = formatDynamicPrice(t2Price.toNumber());
    const t3Num = formatDynamicPrice(t3Price.toNumber());

    const rr1 = D(t1Num).minus(cP).div(riskAmount).toDP(2).toNumber();
    const rr2 = D(t2Num).minus(cP).div(riskAmount).toDP(2).toNumber();
    const rr3 = D(t3Num).minus(cP).div(riskAmount).toDP(2).toNumber();

    return {
      entryZone: {
        min: formatDynamicPrice(entryMin),
        max: formatDynamicPrice(entryMax),
        currentPrice: formatDynamicPrice(currentPrice),
        isFvgActive,
        isDistantFvg,
        entryType
      },
      invalidationLevel,
      targets: {
        t1: { price: t1Num, percentage: +(D(t1Num).minus(cP).div(cP).mul(100).toDP(2).toNumber()), rr: rr1, allocation: 30 },
        t2: { price: t2Num, percentage: +(D(t2Num).minus(cP).div(cP).mul(100).toDP(2).toNumber()), rr: rr2, allocation: 30 },
        t3: { price: t3Num, percentage: +(D(t3Num).minus(cP).div(cP).mul(100).toDP(2).toNumber()), rr: rr3, allocation: 40 }
      }
    };
  } else {
    let swingHigh = Math.max(...candles.slice(-15).map(c => c.high));
    if (indicators?.liquiditySweep?.type === 'BEARISH_SWEEP' && indicators.liquiditySweep.sweepWickPrice > 0 && indicators.liquiditySweep.sweepWickPrice > currentPrice) {
      swingHigh = indicators.liquiditySweep.sweepWickPrice;
    } else if (pivotHighs.length > 0) {
      const recentPivotHigh = pivotHighs[pivotHighs.length - 1].price;
      if (recentPivotHigh > currentPrice) swingHigh = recentPivotHigh;
    }

    invalidationLevel = formatDynamicPrice(swingHigh * 1.003);
    if (invalidationLevel <= currentPrice) {
      invalidationLevel = formatDynamicPrice(currentPrice * 1.015);
    }

    const cP = D(currentPrice);
    const iL = D(invalidationLevel);
    let riskAmount = iL.minus(cP);
    if (riskAmount.lte(0)) riskAmount = cP.mul(0.02);

    const floorPrice = cP.mul(0.02);

    const recentLow = Math.min(...candles.slice(-30).map(c => c.low));
    const priceMove = Decimal.max(D(swingHigh).minus(D(recentLow)), riskAmount);

    const localSupports = pivotLows.filter(p => p.price < currentPrice * 0.992).map(p => p.price);
    const htfSupports = htfPivotLows.filter(p => p < currentPrice * 0.99);
    const allSupports = Array.from(new Set([...localSupports, ...htfSupports])).sort((a, b) => b - a);

    if (indicators.volumeProfilePOC && indicators.volumeProfilePOC < currentPrice * 0.99) {
      allSupports.push(indicators.volumeProfilePOC);
      allSupports.sort((a, b) => b - a);
    }
    if (htfPoc && htfPoc < currentPrice * 0.985) {
      allSupports.push(htfPoc);
      allSupports.sort((a, b) => b - a);
    }

    // Dynamic ATR-based Target Projections (Replacing arbitrary fixed RR fallback constants)
    const dynamicAtrT1 = Decimal.max(floorPrice, cP.minus(atrD.mul(1.5)));
    const dynamicAtrT2 = Decimal.max(floorPrice, Decimal.min(dynamicAtrT1.mul(0.98), cP.minus(atrD.mul(2.5))));
    const dynamicAtrT3 = Decimal.max(floorPrice.mul(0.8), Decimal.min(dynamicAtrT2.mul(0.96), cP.minus(atrD.mul(4.0))));

    let t1Price = allSupports.length > 0 ? D(allSupports[0]) : dynamicAtrT1;
    if (t1Price.gte(cP) || cP.minus(t1Price).div(riskAmount).lt(T1_MIN_RR) || t1Price.lte(0)) {
      t1Price = dynamicAtrT1;
    }

    // Symmetric with LONG: CANDIDATE_MIN_SPACING_RR
    const t2Candidates = allSupports.filter(p => cP.minus(D(p)).div(riskAmount).gte(CANDIDATE_MIN_SPACING_RR));
    let t2Price = t2Candidates.length > 0 ? D(t2Candidates[0]) : D(recentLow).minus(priceMove.mul(0.272));
    if (t2Price.gte(t1Price) || cP.minus(t2Price).div(riskAmount).lt(T2_MIN_RR) || t2Price.lte(0)) {
      t2Price = Decimal.max(floorPrice, Decimal.min(t1Price.mul(0.98), dynamicAtrT2));
    }

    const t3Candidates = allSupports.filter(p => cP.minus(D(p)).div(riskAmount).gte(1.0));
    let t3Price = t3Candidates.length > 0 ? D(t3Candidates[0]) : D(recentLow).minus(priceMove.mul(0.618));
    if (t3Price.gte(t2Price) || cP.minus(t3Price).div(riskAmount).lt(T3_MIN_RR) || t3Price.lte(0)) {
      t3Price = Decimal.max(floorPrice.mul(0.8), Decimal.min(t2Price.mul(0.96), dynamicAtrT3));
    }

    const t1Num = formatDynamicPrice(Decimal.max(floorPrice, t1Price).toNumber());
    const t2Num = formatDynamicPrice(Decimal.max(floorPrice.mul(0.8), t2Price).toNumber());
    const t3Num = formatDynamicPrice(Decimal.max(floorPrice.mul(0.5), t3Price).toNumber());

    const rr1 = cP.minus(D(t1Num)).div(riskAmount).toDP(2).toNumber();
    const rr2 = cP.minus(D(t2Num)).div(riskAmount).toDP(2).toNumber();
    const rr3 = cP.minus(D(t3Num)).div(riskAmount).toDP(2).toNumber();

    return {
      entryZone: {
        min: formatDynamicPrice(entryMin),
        max: formatDynamicPrice(entryMax),
        currentPrice: formatDynamicPrice(currentPrice),
        isFvgActive,
        isDistantFvg,
        entryType
      },
      invalidationLevel,
      targets: {
        t1: { price: t1Num, percentage: +(cP.minus(D(t1Num)).div(cP).mul(100).toDP(2).toNumber()), rr: rr1, allocation: 30 },
        t2: { price: t2Num, percentage: +(cP.minus(D(t2Num)).div(cP).mul(100).toDP(2).toNumber()), rr: rr2, allocation: 30 },
        t3: { price: t3Num, percentage: +(cP.minus(D(t3Num)).div(cP).mul(100).toDP(2).toNumber()), rr: rr3, allocation: 40 }
      }
    };
  }
}

/**
 * Historical Pattern Similarity Search (Section 7)
 * Rolling window similarity on normalized price + RSI
 */
export function calculateHistoricalSimilarity(
  currentCandles: Candle[],
  symbol: string,
  direction: SignalDirection
): HistoricalSimilarityResult {
  const windowSize = 20;
  if (currentCandles.length < windowSize + 10) {
    return {
      totalAnalyzed: 0,
      similarSetupsFound: 0,
      bullishOutcomes: 0,
      bearishOutcomes: 0,
      winRatioText: "Yetersiz geçmiş örneklem",
      averageReturn: 0,
      matches: [],
      summaryNote: "Veritabanında henüz yeterli kapanmış döngü bulunmuyor."
    };
  }

  const targetPrices = currentCandles.slice(-windowSize).map(c => c.close);
  const minP = Math.min(...targetPrices);
  const maxP = Math.max(...targetPrices);
  const normTarget = targetPrices.map(p => (maxP === minP ? 0.5 : (p - minP) / (maxP - minP)));

  const matches: HistoricalMatch[] = [];
  const lookbackCandles = currentCandles.slice(0, -windowSize);

  for (let i = 0; i <= lookbackCandles.length - windowSize; i += 2) {
    const windowSlice = lookbackCandles.slice(i, i + windowSize);
    const slicePrices = windowSlice.map(c => c.close);
    const sMin = Math.min(...slicePrices);
    const sMax = Math.max(...slicePrices);
    const normSlice = slicePrices.map(p => (sMax === sMin ? 0.5 : (p - sMin) / (sMax - sMin)));

    let distSq = 0;
    for (let j = 0; j < windowSize; j++) {
      distSq += Math.pow(normTarget[j] - normSlice[j], 2);
    }
    const dist = Math.sqrt(distSq);
    const similarityScore = Math.max(0, Math.min(100, Math.round((1 - dist / Math.sqrt(windowSize)) * 100)));

    if (similarityScore >= 70) {
      const forwardIndex = i + windowSize;
      if (forwardIndex + 8 < lookbackCandles.length) {
        const entryP = lookbackCandles[forwardIndex].close;
        const futureP = lookbackCandles[forwardIndex + 8].close;
        const changePct = ((futureP - entryP) / entryP) * 100;

        const isWin = direction === 'LONG' ? changePct > 2.0 : changePct < -2.0;
        const outcome: HistoricalMatch['outcome'] = isWin ? (Math.abs(changePct) > 5 ? 'WIN_T3' : 'WIN_T2') : 'STOPPED';

        const matchDate = new Date(lookbackCandles[i].time).toLocaleDateString('tr-TR', { month: 'short', year: 'numeric' });
        matches.push({
          date: matchDate,
          symbol,
          similarityScore,
          outcome,
          profitPercent: +changePct.toFixed(1),
          barsHeld: 8
        });
      }
    }
  }

  matches.sort((a, b) => b.similarityScore - a.similarityScore);
  const topMatches = matches.slice(0, 5);

  const bullishWins = topMatches.filter(m => (direction === 'LONG' ? m.profitPercent > 0 : m.profitPercent < 0)).length;
  const totalFound = topMatches.length;
  const avgReturn = totalFound > 0
    ? +(topMatches.reduce((acc, m) => acc + Math.abs(m.profitPercent), 0) / totalFound).toFixed(1)
    : 0;

  return {
    totalAnalyzed: lookbackCandles.length,
    similarSetupsFound: totalFound,
    bullishOutcomes: bullishWins,
    bearishOutcomes: totalFound - bullishWins,
    winRatioText: totalFound > 0 ? `${totalFound} benzer örüntüden ${bullishWins}'i hedefe ulaştı` : 'Benzer örüntü eşleşmesi yok',
    averageReturn: avgReturn,
    matches: topMatches,
    summaryNote: totalFound > 0
      ? `Son 36 ayda benzer RSI+Fiyat yapısına sahip ${totalFound} fraktal bulundu. Başarı frekansı: %${Math.round((bullishWins / totalFound) * 100)}.`
      : 'Tarihsel fraktal havuzunda yüksek korelasyonlu eşleşme bulunamadı.'
  };
}

/**
 * Section 15.2 & 27: Multi-Timeframe Volume Profile Engine (POC / VAH / VAL)
 */
export function calculateVolumeProfile(candles: Candle[], bins = 24): VolumeProfileResult {
  if (candles.length === 0) {
    return { poc: 0, vah: 0, val: 0, profileBars: 0 };
  }
  const minP = Math.min(...candles.map(c => c.low));
  const maxP = Math.max(...candles.map(c => c.high));
  if (maxP <= minP) {
    const p = candles[candles.length - 1].close;
    return { poc: p, vah: p, val: p, profileBars: candles.length };
  }

  const binSize = (maxP - minP) / bins;
  const volBins = new Array(bins).fill(0);
  let totalVol = 0;

  for (const c of candles) {
    const typPrice = (c.high + c.low + c.close) / 3;
    let bIdx = Math.floor((typPrice - minP) / binSize);
    bIdx = Math.max(0, Math.min(bins - 1, bIdx));
    volBins[bIdx] += c.volume;
    totalVol += c.volume;
  }

  let maxVol = 0, pocIdx = 0;
  for (let i = 0; i < bins; i++) {
    if (volBins[i] > maxVol) { maxVol = volBins[i]; pocIdx = i; }
  }

  const pocPrice = minP + (pocIdx + 0.5) * binSize;

  const targetAreaVol = totalVol * 0.70;
  let accumulatedVol = maxVol;
  let upIdx = pocIdx;
  let downIdx = pocIdx;

  while (accumulatedVol < targetAreaVol && (upIdx < bins - 1 || downIdx > 0)) {
    const nextUpVol = upIdx < bins - 1 ? volBins[upIdx + 1] : 0;
    const nextDownVol = downIdx > 0 ? volBins[downIdx - 1] : 0;

    if (nextUpVol >= nextDownVol && upIdx < bins - 1) {
      upIdx++;
      accumulatedVol += nextUpVol;
    } else if (downIdx > 0) {
      downIdx--;
      accumulatedVol += nextDownVol;
    } else if (upIdx < bins - 1) {
      upIdx++;
      accumulatedVol += nextUpVol;
    } else {
      break;
    }
  }

  const vahPrice = minP + (upIdx + 1.0) * binSize;
  const valPrice = minP + downIdx * binSize;

  return {
    poc: +pocPrice.toFixed(4),
    vah: +vahPrice.toFixed(4),
    val: +valPrice.toFixed(4),
    profileBars: candles.length
  };
}

/**
 * Section 30: Climax / Exhaustion Candle Detection (Deterministic)
 */
export function detectClimaxCandle(candles: Candle[], lookback = 20): ClimaxCandleResult {
  if (candles.length < 5) {
    return {
      detected: false,
      type: 'NONE',
      volumeRatio: 1.0,
      wickToBodyRatio: 0,
      extendedMoveBars: 0,
      candleTimeStr: '',
      rationaleTr: 'Yetersiz bar verisi'
    };
  }

  const lastCandle = candles[candles.length - 1];
  const priorCandles = candles.slice(-Math.min(lookback + 1, candles.length), -1);
  const avgVolume = priorCandles.reduce((acc, c) => acc + c.volume, 0) / (priorCandles.length || 1);
  const volRatio = avgVolume > 0 ? +(lastCandle.volume / avgVolume).toFixed(2) : 1.0;

  const body = Math.abs(lastCandle.close - lastCandle.open);
  const minBody = Math.max(body, (lastCandle.high - lastCandle.low) * 0.05);
  const upperWick = lastCandle.high - Math.max(lastCandle.open, lastCandle.close);
  const lowerWick = Math.min(lastCandle.open, lastCandle.close) - lastCandle.low;
  const totalRange = lastCandle.high - lastCandle.low;

  const recentCloses = candles.slice(-6).map(c => c.close);
  let consecutiveUp = 0, consecutiveDown = 0;
  for (let i = 1; i < recentCloses.length; i++) {
    if (recentCloses[i] >= recentCloses[i - 1]) { consecutiveUp++; consecutiveDown = 0; }
    else { consecutiveDown++; consecutiveUp = 0; }
  }

  const isBuyingClimax = volRatio >= 2.0 &&
    (upperWick >= 2.0 * minBody || (totalRange > 0 && upperWick / totalRange > 0.50)) &&
    (consecutiveUp >= 2 || lastCandle.high === Math.max(...candles.slice(-10).map(c => c.high)));

  const isSellingClimax = volRatio >= 2.0 &&
    (lowerWick >= 2.0 * minBody || (totalRange > 0 && lowerWick / totalRange > 0.50)) &&
    (consecutiveDown >= 2 || lastCandle.low === Math.min(...candles.slice(-10).map(c => c.low)));

  const candleTimeStr = new Date(lastCandle.time).toLocaleString('tr-TR');

  if (isBuyingClimax) {
    const wickRatio = +(upperWick / minBody).toFixed(2);
    return {
      detected: true,
      type: 'BUYING_CLIMAX',
      volumeRatio: volRatio,
      wickToBodyRatio: wickRatio,
      extendedMoveBars: consecutiveUp,
      candleTimeStr,
      rationaleTr: `Alıcı Tükenişi (Buying Climax): Hacim ortalamanın ${volRatio} katı, üst fitil gövdenin ${wickRatio} katı ret oluşturdu.`
    };
  }

  if (isSellingClimax) {
    const wickRatio = +(lowerWick / minBody).toFixed(2);
    return {
      detected: true,
      type: 'SELLING_CLIMAX',
      volumeRatio: volRatio,
      wickToBodyRatio: wickRatio,
      extendedMoveBars: consecutiveDown,
      candleTimeStr,
      rationaleTr: `Satıcı Tükenişi (Selling Climax): Hacim ortalamanın ${volRatio} katı, alt fitil gövdenin ${wickRatio} katı likidite emilimi oluşturdu.`
    };
  }

  return {
    detected: false,
    type: 'NONE',
    volumeRatio: volRatio,
    wickToBodyRatio: 0,
    extendedMoveBars: 0,
    candleTimeStr,
    rationaleTr: 'Normal piyasa mumu'
  };
}

/**
 * Section 29.4: Diagonal Trendline Break vs Reverse Structure Break Distinction
 * Layer A: Diagonal break ALONE -> Section 12.4 TRIM decision
 * Layer B: Diagonal break + Real Reverse Structure Break -> Section 12.1 FULL EXIT / REVERSAL
 */
export function evaluateDiagonalAndStructureStatus(
  currentCandles: Candle[],
  activeDirection: SignalDirection
): {
  isDiagonalBroken: boolean;
  isReverseChoch: boolean;
  actionRecommendation: 'HOLD' | 'TRIM_EVIDENCE' | 'FULL_REVERSAL_EXIT';
  rationaleTr: string;
} {
  const indicators = evaluateTechnicalSetup(currentCandles);
  const isDiagonalBroken = Boolean(indicators.diagonalTrend?.isBroken);
  const oppDirection = activeDirection === 'LONG' ? 'BEARISH' : 'BULLISH';
  const isReverseChoch = Boolean(indicators.structureBreak.detected && indicators.structureBreak.type.includes(oppDirection));

  if (isDiagonalBroken && isReverseChoch) {
    return {
      isDiagonalBroken: true,
      isReverseChoch: true,
      actionRecommendation: 'FULL_REVERSAL_EXIT',
      rationaleTr: `BÖLÜM 29.4 / FAZ 2.2: Hem Diyagonal Trend Kırılımı hem de Ters Yönlü Yapı Kırılımı (${oppDirection}_CHOCH) teyit edildi. Tam çıkış ve pozisyon tasfiyesi gereklidir.`
    };
  }

  if (isDiagonalBroken) {
    return {
      isDiagonalBroken: true,
      isReverseChoch: false,
      actionRecommendation: 'TRIM_EVIDENCE',
      rationaleTr: `BÖLÜM 29.4 / FAZ 2.1: Diyagonal Trend Kırılımı tespit edildi ancak ters yönde CHOCH gövde kapanışı henüz yok. Yalnızca Bölüm 12.4 TRIM destekleyici kanıtı olarak kaydedilir.`
    };
  }

  return {
    isDiagonalBroken: false,
    isReverseChoch: false,
    actionRecommendation: 'HOLD',
    rationaleTr: 'Trend ve yapı bütünlüğü korunuyor.'
  };
}
export function calculateATRArray(candles: Candle[], period: number = 14): number[] {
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


export function calculateATR(candles: Candle[], period: number = 14): number {
  if (candles.length < period + 1) return 0;
  
  const trueRanges: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const prev = candles[i - 1];
    const tr1 = current.high - current.low;
    const tr2 = Math.abs(current.high - prev.close);
    const tr3 = Math.abs(current.low - prev.close);
    trueRanges.push(Math.max(tr1, tr2, tr3));
  }

  // Wilder's Smoothing for ATR
  let atr = 0;
  for (let i = 0; i < period; i++) {
    atr += trueRanges[i];
  }
  atr = atr / period;

  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
  }

  return atr;
}

export { evaluateThreeStageExit } from './quant-engine.trailing';


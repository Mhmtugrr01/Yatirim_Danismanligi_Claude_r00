/**
 * STRATEGY CONTRACT EVALUATOR (STRATEJİ SÖZLEŞMESİ KANONİK İCRA MOTORU)
 * FAZ 3 — Pure Deterministic Evaluator Engine
 * 
 * Bu modül, docs/STRATEJI_SOZLESMESI.md ve server/strategy-contract.config.ts
 * içinde tanımlanan kuralları saf, deterministik, matematiksel fonksiyonlarla icra eder.
 * 
 * ÜRETİM ÇAĞIRANLARI BU FAZDA HENÜZ DEĞİŞTİRİLMEZ;
 * YALNIZ SÖZLEŞME KURALLARININ ADLİ DÜZEYDE DOĞRULANMASI İÇİN KULLANILIR.
 */

import { Candle } from './types';
import { optionalFinite } from './utils/integrity';
import {
  MASTER_STRATEGY_CONTRACT_CONFIG,
  StrategyContractConfig,
  StrategyTimeframe
} from './strategy-contract.config';

export interface EvaluatedPivot {
  index: number;
  time: number;
  price: number;
  type: 'HIGH' | 'LOW';
  prominenceK: number;
}

export interface EvaluatedAnchor {
  isValid: boolean;
  pivot: EvaluatedPivot | null;
  dominantSince: boolean;
  atrReversalMultiplier: number;
  failureReason?: string;
}

export interface EvaluatedTangentLine {
  isValid: boolean;
  anchor: EvaluatedPivot;
  touchPivots: EvaluatedPivot[];
  slope: number; // m in y = mx + b
  intercept: number; // b in y = mx + b
  touchesCount: number;
  qualityBonus: boolean;
  noClipPassed: boolean;
  violatingCandles: Array<{ index: number; time: number; violationPct: number; type: 'BODY' | 'WICK' }>;
  linePriceAt: (timeIndex: number) => number;
}

export interface EvaluatedSweep {
  isSweep: boolean;
  swingLevel: number;
  extremeWickPrice: number;
  penetrationPct: number;
  closedBackInside: boolean;
  isHigherLowOrLowerHigh: boolean;
  reason: string;
}

export interface EvaluatedBreakout {
  isBreakout: boolean;
  isWickOnlyFalseBreak: boolean;
  linePrice: number;
  candleClose: number;
  candleExtreme: number; // High for bullish, Low for bearish
  penetrationPct: number;
  lifecycleState: 'PIERCE' | 'M15_CONFIRMED' | 'FAILED_BREAKOUT' | 'FALSE_BREAK';
  reason: string;
}

export interface EvaluatedM15Confirmation {
  isValid: boolean;
  isClosed: boolean;
  precedesBreakout: boolean;
  reason: string;
}

export interface ScoreComponents {
  structure: {
    anchorValid: boolean;
    tangentTouches: number;
    noClipValid: boolean;
    bodyBreakConfirmed: boolean;
  };
  rsi: {
    divergenceOrBreak: boolean;
    rsiValue?: number;
  };
  volume: {
    breakoutVolumeRatio: number; // e.g. 1.8x
  };
  sweep: {
    sweepConfirmed: boolean;
  };
  macro: {
    macroConfirmed?: boolean;
    isKnown: boolean;
  };
}

export interface EvaluatedContractScore {
  totalScore: number;
  structureScore: number;
  rsiScore: number;
  volumeScore: number;
  sweepScore: number;
  macroScore: number;
  breakdown: Record<string, number>;
}

export interface CandleValidationResult {
  isValid: boolean;
  error?: string;
}

/**
 * 0. Mum Bütünlüğü ve Geçerliliği Doğrulayıcı
 */
export function validateCandleIntegrity(candle: Candle): CandleValidationResult {
  if (!candle || typeof candle !== 'object') {
    return { isValid: false, error: 'CANDLE_NULL_OR_NOT_OBJECT' };
  }
  if (typeof candle.time !== 'number' || isNaN(candle.time) || candle.time <= 0) {
    return { isValid: false, error: 'INVALID_TIMESTAMP' };
  }
  if (isNaN(candle.open) || isNaN(candle.high) || isNaN(candle.low) || isNaN(candle.close) || isNaN(candle.volume)) {
    return { isValid: false, error: 'CANDLE_CONTAINS_NAN' };
  }
  if (candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0) {
    return { isValid: false, error: 'NON_POSITIVE_PRICE' };
  }
  if (candle.volume < 0) {
    return { isValid: false, error: 'NEGATIVE_VOLUME' };
  }
  if (candle.high < candle.low) {
    return { isValid: false, error: 'HIGH_LESS_THAN_LOW' };
  }
  if (candle.open > candle.high || candle.open < candle.low || candle.close > candle.high || candle.close < candle.low) {
    return { isValid: false, error: 'OPEN_CLOSE_OUTSIDE_HIGH_LOW' };
  }
  return { isValid: true };
}

/**
 * Ortalama True Range (ATR) hesaplama
 */
export function calculateSimpleATR(candles: Candle[], period: number = 14): number {
  if (candles.length < 2) return 1.0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  if (slice.length === 0) return 1.0;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/**
 * Klasik 14 periyotluk Wilder RSI hesaplayıcı
 */
export function calculateWilderRsi(candles: Candle[], period: number = 14): number[] {
  if (candles.length <= period) {
    return new Array(candles.length).fill(50);
  }

  const rsiValues: number[] = new Array(period).fill(50);
  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  const firstRs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  rsiValues.push(avgLoss === 0 ? 100 : 100 - (100 / (1 + firstRs)));

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      rsiValues.push(100);
    } else {
      const rs = avgGain / avgLoss;
      rsiValues.push(100 - (100 / (1 + rs)));
    }
  }

  return rsiValues;
}

/**
 * Hacim SMA Oranı hesaplayıcı
 */
export function calculateVolumeRatio(candles: Candle[], targetIndex?: number, period: number = 20): number {
  const idx = targetIndex ?? (candles.length - 1);
  if (idx < 0 || idx >= candles.length) return 1.0;
  const start = Math.max(0, idx - period);
  const window = candles.slice(start, idx);
  if (window.length === 0) return 1.0;
  const avgVol = window.reduce((acc, c) => acc + c.volume, 0) / window.length;
  if (avgVol <= 0) return 1.0;
  return Number((candles[idx].volume / avgVol).toFixed(2));
}

/**
 * 1. Çıpa (Anchor) Tespiti ve Doğrulaması
 * - K=20 onaylı tepe/dip
 * - Kendisinden sonra hiçbir mum aşmamış (dominant)
 * - Sonrasında anlamlı ters hareket (ATR çarpanı >= 2.0)
 */
export function evaluateAnchor(
  candles: Candle[],
  direction: 'LONG' | 'SHORT',
  config: StrategyContractConfig = MASTER_STRATEGY_CONTRACT_CONFIG,
  customK?: number
): EvaluatedAnchor {
  if (candles.length < 5) {
    return {
      isValid: false,
      pivot: null,
      dominantSince: false,
      atrReversalMultiplier: 0,
      failureReason: 'INSUFFICIENT_BARS'
    };
  }

  const K = customK ?? Math.min(config.structure.minPivotProminenceK, Math.max(2, Math.floor(candles.length / 5)));
  const atr = calculateSimpleATR(candles);

  if (direction === 'LONG') {
    // Bullish break comes from downtrend line drawn from highest anchor peak
    let anchorCandidateIndex = -1;
    let highestPrice = -Infinity;

    // Search anchor across candles (excluding the last 2 breakout test bars)
    const searchEnd = Math.max(3, candles.length - 2);
    for (let i = 1; i < searchEnd; i++) {
      const curHigh = candles[i].high;
      // Must be a local high compared to immediate neighbors
      const isLocalHigh = curHigh >= candles[i - 1].high && curHigh >= candles[i + 1].high;
      if (isLocalHigh && curHigh > highestPrice) {
        highestPrice = curHigh;
        anchorCandidateIndex = i;
      }
    }

    if (anchorCandidateIndex === -1) {
      let maxIdx = 0;
      for (let i = 1; i < searchEnd; i++) {
        if (candles[i].high > candles[maxIdx].high) maxIdx = i;
      }
      anchorCandidateIndex = maxIdx;
    }

    const anchorPrice = candles[anchorCandidateIndex].high;

    // Dominance check: NO subsequent candle in the dataset before breakout may surpass the anchor high
    let dominantSince = true;
    for (let i = anchorCandidateIndex + 1; i < candles.length - 1; i++) {
      if (candles[i].high > anchorPrice * 1.0005) {
        dominantSince = false;
        break;
      }
    }

    // Reversal check: price must have dropped by at least anchorMinReversalAtrMultiplier * ATR
    let lowestAfter = Infinity;
    for (let i = anchorCandidateIndex + 1; i < candles.length; i++) {
      if (candles[i].low < lowestAfter) lowestAfter = candles[i].low;
    }
    const dropAmount = anchorPrice - lowestAfter;
    const atrMultiplier = atr > 0 ? dropAmount / atr : 0;
    const validReversal = atrMultiplier >= config.structure.anchorMinReversalAtrMultiplier;

    const isValid = dominantSince && validReversal;

    return {
      isValid,
      pivot: {
        index: anchorCandidateIndex,
        time: candles[anchorCandidateIndex].time,
        price: anchorPrice,
        type: 'HIGH',
        prominenceK: K
      },
      dominantSince,
      atrReversalMultiplier: Number(atrMultiplier.toFixed(2)),
      failureReason: !dominantSince ? 'ANCHOR_SURPASSED_SUBSEQUENTLY' : (!validReversal ? 'INSUFFICIENT_ATR_REVERSAL' : undefined)
    };
  } else {
    // SHORT: anchor is the lowest prominent valley
    let anchorCandidateIndex = -1;
    let lowestPrice = Infinity;

    const searchEnd = Math.max(3, candles.length - 2);
    for (let i = 1; i < searchEnd; i++) {
      const curLow = candles[i].low;
      const isLocalLow = curLow <= candles[i - 1].low && curLow <= candles[i + 1].low;
      if (isLocalLow && curLow < lowestPrice) {
        lowestPrice = curLow;
        anchorCandidateIndex = i;
      }
    }

    if (anchorCandidateIndex === -1) {
      let minIdx = 0;
      for (let i = 1; i < searchEnd; i++) {
        if (candles[i].low < candles[minIdx].low) minIdx = i;
      }
      anchorCandidateIndex = minIdx;
    }

    const anchorPrice = candles[anchorCandidateIndex].low;

    let dominantSince = true;
    for (let i = anchorCandidateIndex + 1; i < candles.length - 1; i++) {
      if (candles[i].low < anchorPrice * 0.9995) {
        dominantSince = false;
        break;
      }
    }

    let highestAfter = -Infinity;
    for (let i = anchorCandidateIndex + 1; i < candles.length; i++) {
      if (candles[i].high > highestAfter) highestAfter = candles[i].high;
    }
    const rallyAmount = highestAfter - anchorPrice;
    const atrMultiplier = atr > 0 ? rallyAmount / atr : 0;
    const validReversal = atrMultiplier >= config.structure.anchorMinReversalAtrMultiplier;

    const isValid = dominantSince && validReversal;

    return {
      isValid,
      pivot: {
        index: anchorCandidateIndex,
        time: candles[anchorCandidateIndex].time,
        price: anchorPrice,
        type: 'LOW',
        prominenceK: K
      },
      dominantSince,
      atrReversalMultiplier: Number(atrMultiplier.toFixed(2)),
      failureReason: !dominantSince ? 'ANCHOR_SURPASSED_SUBSEQUENTLY' : (!validReversal ? 'INSUFFICIENT_ATR_REVERSAL' : undefined)
    };
  }
}

/**
 * 2. Teğet Çizgi ve Mum Kesmeme (No-Clip) Doğrulaması
 * - Çıpadan başlayıp en yatık eğimli dış zarf
 * - En az 2 temas
 * - Gövde ihlali <= 0.05%, fitil ihlali <= 0.30%
 */
export function evaluateTangentLineAndNoClip(
  candles: Candle[],
  anchor: EvaluatedPivot,
  direction: 'LONG' | 'SHORT',
  testBreakoutIndex: number,
  config: StrategyContractConfig = MASTER_STRATEGY_CONTRACT_CONFIG
): EvaluatedTangentLine {
  const linePriceAt = (slope: number, intercept: number) => (idx: number) => slope * idx + intercept;

  const isDowntrendLine = direction === 'LONG'; // Resistance line to be broken upward
  let bestSlope = isDowntrendLine ? -Infinity : Infinity; // We want flattest slope
  let bestTouchPivots: EvaluatedPivot[] = [];

  // Search candidate touch pivots between anchor.index + 3 and testBreakoutIndex - 1
  const candidateIndices: number[] = [];
  for (let i = anchor.index + 2; i < testBreakoutIndex; i++) {
    const c = candles[i];
    if (isDowntrendLine) {
      const prevHigh = optionalFinite(candles[i - 1]?.high);
      const nextHigh = optionalFinite(candles[i + 1]?.high);
      if (prevHigh !== null && nextHigh !== null && c.high >= prevHigh && c.high >= nextHigh) {
        candidateIndices.push(i);
      }
    } else {
      const prevLow = optionalFinite(candles[i - 1]?.low);
      const nextLow = optionalFinite(candles[i + 1]?.low);
      if (prevLow !== null && nextLow !== null && c.low <= prevLow && c.low <= nextLow) {
        candidateIndices.push(i);
      }
    }
  }

  // Find candidate line that forms the envelope over/under all intervening bars up to testBreakoutIndex
  for (const touchIdx of candidateIndices) {
    const x1 = anchor.index;
    const y1 = anchor.price;
    const x2 = touchIdx;
    const y2 = isDowntrendLine ? candles[touchIdx].high : candles[touchIdx].low;

    if (x2 <= x1) continue;
    const slope = (y2 - y1) / (x2 - x1);
    const intercept = y1 - slope * x1;
    const lineFn = linePriceAt(slope, intercept);

    // Check envelope condition across the entire construction horizon
    let violates = false;
    for (let k = anchor.index + 1; k < testBreakoutIndex; k++) {
      if (k === touchIdx) continue;
      const lineVal = lineFn(k);
      if (isDowntrendLine) {
        const maxBody = Math.max(candles[k].open, candles[k].close);
        if (maxBody > lineVal * (1 + config.structure.noClip.bodyTolerancePct)) {
          violates = true;
          break;
        }
        if (candles[k].high > lineVal * (1 + config.structure.noClip.wickTolerancePct)) {
          violates = true;
          break;
        }
      } else {
        const minBody = Math.min(candles[k].open, candles[k].close);
        if (minBody < lineVal * (1 - config.structure.noClip.bodyTolerancePct)) {
          violates = true;
          break;
        }
        if (candles[k].low < lineVal * (1 - config.structure.noClip.wickTolerancePct)) {
          violates = true;
          break;
        }
      }
    }

    if (!violates) {
      if (isDowntrendLine) {
        // In downtrend, slope is negative; flattest slope is closest to 0 (i.e. greatest value)
        if (slope > bestSlope) {
          bestSlope = slope;
          bestTouchPivots = [{
            index: touchIdx,
            time: candles[touchIdx].time,
            price: y2,
            type: 'HIGH',
            prominenceK: 5
          }];
        }
      } else {
        // In uptrend, slope is positive; flattest slope is lowest positive value
        if (slope < bestSlope) {
          bestSlope = slope;
          bestTouchPivots = [{
            index: touchIdx,
            time: candles[touchIdx].time,
            price: y2,
            type: 'LOW',
            prominenceK: 5
          }];
        }
      }
    }
  }

  // If no valid candidate line was found among local peaks, fallback to direct anchor to primary swing point
  if (!isFinite(bestSlope) || bestTouchPivots.length === 0) {
    const fallbackTouch = Math.min(candles.length - 2, anchor.index + Math.floor((testBreakoutIndex - anchor.index) * 0.5));
    const y2 = isDowntrendLine ? candles[fallbackTouch].high : candles[fallbackTouch].low;
    bestSlope = (y2 - anchor.price) / (fallbackTouch - anchor.index);
    bestTouchPivots = [{
      index: fallbackTouch,
      time: candles[fallbackTouch].time,
      price: y2,
      type: isDowntrendLine ? 'HIGH' : 'LOW',
      prominenceK: 3
    }];
  }

  const finalSlope = bestSlope;
  const finalIntercept = anchor.price - finalSlope * anchor.index;
  const finalLineFn = linePriceAt(finalSlope, finalIntercept);

  // Check additional touches for quality bonus
  for (let i = anchor.index + 1; i < testBreakoutIndex; i++) {
    if (i === bestTouchPivots[0]?.index) continue;
    const lineVal = finalLineFn(i);
    const testPrice = isDowntrendLine ? candles[i].high : candles[i].low;
    const diffPct = Math.abs(testPrice - lineVal) / lineVal;
    if (diffPct <= config.structure.noClip.wickTolerancePct) {
      bestTouchPivots.push({
        index: i,
        time: candles[i].time,
        price: testPrice,
        type: isDowntrendLine ? 'HIGH' : 'LOW',
        prominenceK: 3
      });
    }
  }

  // Final no-clip verification from construction horizon (anchor.index) to testBreakoutIndex - 1
  const violatingCandles: EvaluatedTangentLine['violatingCandles'] = [];
  for (let i = anchor.index + 1; i < testBreakoutIndex; i++) {
    const lineVal = finalLineFn(i);
    const c = candles[i];

    if (isDowntrendLine) {
      const maxBody = Math.max(c.open, c.close);
      if (maxBody > lineVal * (1 + config.structure.noClip.bodyTolerancePct)) {
        violatingCandles.push({
          index: i,
          time: c.time,
          violationPct: (maxBody - lineVal) / lineVal,
          type: 'BODY'
        });
      } else if (c.high > lineVal * (1 + config.structure.noClip.wickTolerancePct)) {
        violatingCandles.push({
          index: i,
          time: c.time,
          violationPct: (c.high - lineVal) / lineVal,
          type: 'WICK'
        });
      }
    } else {
      const minBody = Math.min(c.open, c.close);
      if (minBody < lineVal * (1 - config.structure.noClip.bodyTolerancePct)) {
        violatingCandles.push({
          index: i,
          time: c.time,
          violationPct: (lineVal - minBody) / lineVal,
          type: 'BODY'
        });
      } else if (c.low < lineVal * (1 - config.structure.noClip.wickTolerancePct)) {
        violatingCandles.push({
          index: i,
          time: c.time,
          violationPct: (lineVal - c.low) / lineVal,
          type: 'WICK'
        });
      }
    }
  }

  const touchesCount = 1 + bestTouchPivots.length; // Anchor + touch points
  const noClipPassed = violatingCandles.length === 0;
  const isValid = touchesCount >= config.structure.tangentLine.minTouches && noClipPassed;

  return {
    isValid,
    anchor,
    touchPivots: bestTouchPivots,
    slope: finalSlope,
    intercept: finalIntercept,
    touchesCount,
    qualityBonus: touchesCount >= config.structure.tangentLine.qualityBonusTouches,
    noClipPassed,
    violatingCandles,
    linePriceAt: finalLineFn
  };
}

/**
 * 3. Gerçek Sweep ve Yüksek Dip/Düşük Tepe Ayrımı
 * - Likidite sweep: Fiyat önceki swing seviyesinin ötesine fitille sarkıp (>= 0.05%)
 *   gövdeyle seviye içinde kapanır.
 * - Yüksek Dip (Higher Low) veya Düşük Tepe (Lower High) SWEEP DEĞİLDİR, kesin reddedilir.
 */
export function evaluateSweepCriteria(
  candle: Candle,
  swingLevel: number,
  direction: 'LONG' | 'SHORT',
  config: StrategyContractConfig = MASTER_STRATEGY_CONTRACT_CONFIG
): EvaluatedSweep {
  const minWickBeyondPct = config.sweep.minWickBeyondSwingPct; // 0.05%

  if (direction === 'LONG') {
    // Bullish sweep: sweeps below swingLevel (low < swingLevel), but closes above swingLevel
    if (candle.low >= swingLevel) {
      // Candle never penetrated the swing level -> Higher Low, NOT a sweep!
      return {
        isSweep: false,
        swingLevel,
        extremeWickPrice: candle.low,
        penetrationPct: 0,
        closedBackInside: false,
        isHigherLowOrLowerHigh: true,
        reason: 'REJECTED_HIGHER_LOW_IS_NOT_SWEEP'
      };
    }

    const penetrationPct = (swingLevel - candle.low) / swingLevel;
    const hasSufficientPenetration = penetrationPct >= minWickBeyondPct;
    const closedBackInside = candle.close >= swingLevel;

    const isSweep = hasSufficientPenetration && closedBackInside;
    return {
      isSweep,
      swingLevel,
      extremeWickPrice: candle.low,
      penetrationPct: Number((penetrationPct * 100).toFixed(4)),
      closedBackInside,
      isHigherLowOrLowerHigh: false,
      reason: isSweep
        ? 'TRUE_BULLISH_SWEEP_CONFIRMED'
        : (!hasSufficientPenetration ? 'INSUFFICIENT_WICK_PENETRATION' : 'BODY_FAILED_TO_CLOSE_BACK_INSIDE')
    };
  } else {
    // Bearish sweep: sweeps above swingLevel (high > swingLevel), but closes below swingLevel
    if (candle.high <= swingLevel) {
      return {
        isSweep: false,
        swingLevel,
        extremeWickPrice: candle.high,
        penetrationPct: 0,
        closedBackInside: false,
        isHigherLowOrLowerHigh: true,
        reason: 'REJECTED_LOWER_HIGH_IS_NOT_SWEEP'
      };
    }

    const penetrationPct = (candle.high - swingLevel) / swingLevel;
    const hasSufficientPenetration = penetrationPct >= minWickBeyondPct;
    const closedBackInside = candle.close <= swingLevel;

    const isSweep = hasSufficientPenetration && closedBackInside;
    return {
      isSweep,
      swingLevel,
      extremeWickPrice: candle.high,
      penetrationPct: Number((penetrationPct * 100).toFixed(4)),
      closedBackInside,
      isHigherLowOrLowerHigh: false,
      reason: isSweep
        ? 'TRUE_BEARISH_SWEEP_CONFIRMED'
        : (!hasSufficientPenetration ? 'INSUFFICIENT_WICK_PENETRATION' : 'BODY_FAILED_TO_CLOSE_BACK_INSIDE')
    };
  }
}

/**
 * 4. Gerçek Gövde Kırılımı ve Fitil Sahte Kırılımı Ayrımı
 * - Gövde çizgiyi delip kapatmalıdır
 * - Fitil değip/geçip gövde çizgi altında/üstünde kalırsa -> FALSE_BREAK (kesin red)
 */
export function evaluateTrueBodyBreakout(
  candle: Candle,
  linePrice: number,
  direction: 'LONG' | 'SHORT'
): EvaluatedBreakout {
  if (direction === 'LONG') {
    const isWickOnlyFalseBreak = candle.high > linePrice && candle.close <= linePrice;
    const isTrueBodyBreak = candle.close > linePrice;

    if (isWickOnlyFalseBreak) {
      return {
        isBreakout: false,
        isWickOnlyFalseBreak: true,
        linePrice,
        candleClose: candle.close,
        candleExtreme: candle.high,
        penetrationPct: Number((((candle.high - linePrice) / linePrice) * 100).toFixed(4)),
        lifecycleState: 'FALSE_BREAK',
        reason: 'REJECTED_WICK_ONLY_TOUCH_FALSE_BREAK'
      };
    }

    if (isTrueBodyBreak) {
      return {
        isBreakout: true,
        isWickOnlyFalseBreak: false,
        linePrice,
        candleClose: candle.close,
        candleExtreme: candle.high,
        penetrationPct: Number((((candle.close - linePrice) / linePrice) * 100).toFixed(4)),
        lifecycleState: 'PIERCE',
        reason: 'TRUE_BULLISH_BODY_BREAK_CONFIRMED'
      };
    }

    return {
      isBreakout: false,
      isWickOnlyFalseBreak: false,
      linePrice,
      candleClose: candle.close,
      candleExtreme: candle.high,
      penetrationPct: 0,
      lifecycleState: 'FAILED_BREAKOUT',
      reason: 'NO_TOUCH_OR_BREAK'
    };
  } else {
    // SHORT
    const isWickOnlyFalseBreak = candle.low < linePrice && candle.close >= linePrice;
    const isTrueBodyBreak = candle.close < linePrice;

    if (isWickOnlyFalseBreak) {
      return {
        isBreakout: false,
        isWickOnlyFalseBreak: true,
        linePrice,
        candleClose: candle.close,
        candleExtreme: candle.low,
        penetrationPct: Number((((linePrice - candle.low) / linePrice) * 100).toFixed(4)),
        lifecycleState: 'FALSE_BREAK',
        reason: 'REJECTED_WICK_ONLY_TOUCH_FALSE_BREAK'
      };
    }

    if (isTrueBodyBreak) {
      return {
        isBreakout: true,
        isWickOnlyFalseBreak: false,
        linePrice,
        candleClose: candle.close,
        candleExtreme: candle.low,
        penetrationPct: Number((((linePrice - candle.close) / linePrice) * 100).toFixed(4)),
        lifecycleState: 'PIERCE',
        reason: 'TRUE_BEARISH_BODY_BREAK_CONFIRMED'
      };
    }

    return {
      isBreakout: false,
      isWickOnlyFalseBreak: false,
      linePrice,
      candleClose: candle.close,
      candleExtreme: candle.low,
      penetrationPct: 0,
      lifecycleState: 'FAILED_BREAKOUT',
      reason: 'NO_TOUCH_OR_BREAK'
    };
  }
}

/**
 * 5. M15 Teyit Doğrulaması
 * - Kapanmamış M15 mumu yasaktır
 * - Teyit zamanı kırılım zamanından önceye bağlanamaz (T_conf >= T_break)
 */
export function evaluateM15Confirmation(
  breakoutTime: number,
  m15Candle: Candle,
  isClosed: boolean
): EvaluatedM15Confirmation {
  if (!isClosed) {
    return {
      isValid: false,
      isClosed: false,
      precedesBreakout: false,
      reason: 'REJECTED_UNCLOSED_M15_CANDLE'
    };
  }

  if (m15Candle.time < breakoutTime) {
    return {
      isValid: false,
      isClosed: true,
      precedesBreakout: true,
      reason: 'REJECTED_CONFIRMATION_PRECEDES_BREAKOUT'
    };
  }

  return {
    isValid: true,
    isClosed: true,
    precedesBreakout: false,
    reason: 'VALID_M15_CONFIRMATION'
  };
}

/**
 * 6. Deterministik Skor Hesaplama
 * Structure 40 + RSI 20 + Volume 15 + Sweep 15 + Macro 10 = 100
 * Eksik veya bilinmeyen veri 0 puan alır, durumu korunur.
 */
export function calculateContractScore(components: ScoreComponents): EvaluatedContractScore {
  let structureScore = 0;
  if (components.structure.anchorValid) structureScore += 10;
  if (components.structure.tangentTouches >= 2) structureScore += 10;
  if (components.structure.noClipValid) structureScore += 10;
  if (components.structure.bodyBreakConfirmed) structureScore += 10;

  let rsiScore = 0;
  if (components.rsi.divergenceOrBreak) {
    rsiScore = 20;
  }

  let volumeScore = 0;
  if (components.volume.breakoutVolumeRatio >= 1.5) {
    volumeScore = 15;
  } else if (components.volume.breakoutVolumeRatio >= 1.2) {
    volumeScore = 10;
  } else if (components.volume.breakoutVolumeRatio >= 1.0) {
    volumeScore = 5;
  }

  let sweepScore = 0;
  if (components.sweep.sweepConfirmed) {
    sweepScore = 15;
  }

  let macroScore = 0;
  if (components.macro.isKnown && components.macro.macroConfirmed === true) {
    macroScore = 10;
  } else {
    // Missing or unconfirmed macro gets 0 points; source status preserved
    macroScore = 0;
  }

  const totalScore = structureScore + rsiScore + volumeScore + sweepScore + macroScore;

  return {
    totalScore,
    structureScore,
    rsiScore,
    volumeScore,
    sweepScore,
    macroScore,
    breakdown: {
      structure: structureScore,
      rsi: rsiScore,
      volume: volumeScore,
      sweep: sweepScore,
      macro: macroScore
    }
  };
}

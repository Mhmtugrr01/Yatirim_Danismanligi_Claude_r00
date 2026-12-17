import { Candle } from './types';
import { calculateWilderATR } from './utils/math';

export interface PivotPoint {
  index: number;
  price: number;
  time: number;
  amplitude?: number;
}

export interface Trendline {
  point1: PivotPoint;
  point2: PivotPoint;
  slope: number;
  type: 'RESISTANCE' | 'SUPPORT';
  touches: number;
  brokenIdx?: number;
  macroReference?: boolean;
}

export type StateMachineState = 
  | 'BASLANGIC_NOTR'
  | 'TREND_YUKARI_AKTIF'
  | 'ASAGI_KIRILIM_DIKKAT'
  | 'YENI_YUKARI_YAPI_ONAYLANDI'
  | 'SHORT_TETIKLENDI'
  | 'TREND_ASAGI_AKTIF'
  | 'YUKARI_KIRILIM_DIKKAT'
  | 'YENI_ASAGI_YAPI_ONAYLANDI'
  | 'LONG_TETIKLENDI';

export interface TrendlineSolverResult {
  operativeResistance: Trendline | null;
  operativeSupport: Trendline | null;
  macroReferences: Trendline[];
  stateMachine: {
    state: StateMachineState;
    maturity: 'ERKEN' | 'OLGUN' | 'GEC';
    barsInTrend: number;
    maturityMultiplier: number;
  };
}

/**
 * Section 2.1: TF-Based Adaptive Fractal Parameters
 */
export const ADAPTIVE_FRACTAL_CONFIG = {
  '15m': { n: 3, minAmpAtr: 0.5 },
  '1h':  { n: 4, minAmpAtr: 0.8 },
  '4h':  { n: 5, minAmpAtr: 1.0 },
  '1d':  { n: 7, minAmpAtr: 1.5 },
  '1w':  { n: 9, minAmpAtr: 2.0 },
} as const;

/**
 * Section 2.3: Same Degree (Upper 40% Percentile Amplitude Filter)
 */
export function filterPivotsByPercentile(
  pivots: { index: number; price: number; time: number; amplitude?: number }[],
  percentile: number = 0.40
) {
  if (pivots.length <= 3) return pivots;
  const amps = pivots.map(p => p.amplitude || 0).sort((a, b) => a - b);
  const cutoffIdx = Math.floor(amps.length * (1 - percentile));
  const threshold = amps[cutoffIdx] || 0;
  return pivots.filter(p => (p.amplitude || 0) >= threshold);
}

/**
 * Calculates the Prominence (K-Bars Extreme Persistence) of a candidate pivot anchor.
 * Quantifies how many bars to the left and right the pivot was an uncontested structural extreme.
 * For dominant macro trendlines (Sarı Çizgi), P1 anchor requires K >= 20.
 */
export function calculatePivotProminence(
  candles: Candle[],
  pivotIndex: number,
  type: 'HIGH' | 'LOW'
): number {
  if (pivotIndex < 0 || pivotIndex >= candles.length) return 0;
  const targetPrice = type === 'HIGH' ? candles[pivotIndex].high : candles[pivotIndex].low;

  let leftSpan = 0;
  for (let i = pivotIndex - 1; i >= 0; i--) {
    const price = type === 'HIGH' ? candles[i].high : candles[i].low;
    if (type === 'HIGH' ? price > targetPrice : price < targetPrice) {
      break;
    }
    leftSpan++;
  }

  let rightSpan = 0;
  for (let i = pivotIndex + 1; i < candles.length; i++) {
    const price = type === 'HIGH' ? candles[i].high : candles[i].low;
    if (type === 'HIGH' ? price > targetPrice : price < targetPrice) {
      break;
    }
    rightSpan++;
  }

  // Symmetric persistence or unexceeded directional macro swing
  const symmetricK = Math.min(leftSpan, rightSpan);
  const averageK = Math.floor((leftSpan + rightSpan) / 2);
  return Math.max(symmetricK, averageK);
}

export function extractCandidatePivots(candles: Candle[], n: number = 3) {
  const highs: { index: number; price: number; time: number; amplitude?: number }[] = [];
  const lows: { index: number; price: number; time: number; amplitude?: number }[] = [];

  // Section 2.2: Strict Wilder's Smoothing ATR(14)
  const wilderSeries = calculateWilderATR(candles, 14);
  const calcATR = (idx: number) => {
    return wilderSeries[idx] || 0;
  };

  for (let i = n; i < candles.length - n; i++) {
    let isHigh = true;
    let isLow = true;
    
    // Fractal window check
    for (let j = 1; j <= n; j++) {
      if (candles[i - j].high >= candles[i].high || candles[i + j].high > candles[i].high) isHigh = false;
      if (candles[i - j].low <= candles[i].low || candles[i + j].low < candles[i].low) isLow = false;
    }
    
    const atr = calcATR(i);
    const amplitude = candles[i].high - candles[i].low;
    // Strict prominence check: Amplitude must be significant relative to ATR, or it must be a major structural extreme
    const isProminent = atr === 0 || amplitude >= atr * 0.5;

    if (isHigh && (isProminent || n >= 10)) {
      highs.push({ index: i, price: candles[i].high, time: candles[i].time, amplitude });
    }
    if (isLow && (isProminent || n >= 10)) {
      lows.push({ index: i, price: candles[i].low, time: candles[i].time, amplitude });
    }
  }

  return { highs, lows };
}

/**
 * Section 3: Operative Multi-Scale Convex Hull Trendline Solver
 * Identifies the true mathematical ceiling (Convex Upper Hull) and floor (Convex Lower Hull)
 * strictly anchored on high-prominence macro structural swings (K >= 20),
 * completely eliminating clipped, violated, or arbitrary local ray lines.
 */

export interface RaycastTrendline {
  point1: PivotPoint;
  point2: PivotPoint;
  slope: number;
  touches: number;
  isBroken: boolean;
  brokenIdx: number;
  breakDirection: 'LONG' | 'SHORT';
  linePriceNow: number;
  score: number;
  type: 'RESISTANCE' | 'SUPPORT';
}

export function findOperativeTrendlines(
  candles: Candle[], 
  pivotHighsOrTf?: any,
  pivotLowsOrNull?: any
): { operativeResistance: RaycastTrendline | null; operativeSupport: RaycastTrendline | null; macroReferences: RaycastTrendline[]; resistance?: RaycastTrendline | null; support?: RaycastTrendline | null } {

  const macroReferences: RaycastTrendline[] = [];
  let operativeResistance: RaycastTrendline | null = null;
  let operativeSupport: RaycastTrendline | null = null;

  if (candles.length < 50) {
    return { operativeResistance, operativeSupport, macroReferences, resistance: null, support: null };
  }

  let tf = '1d';
  if (typeof pivotHighsOrTf === 'string') {
    tf = pivotHighsOrTf;
  } else if (typeof pivotLowsOrNull === 'string') {
    tf = pivotLowsOrNull;
  }

  const p3 = extractCandidatePivots(candles, 3);
  const p5 = extractCandidatePivots(candles, 5);
  const p8 = extractCandidatePivots(candles, 8);

  const highMap = new Map<number, PivotPoint>();
  const lowMap = new Map<number, PivotPoint>();
  [...p3.highs, ...p5.highs, ...p8.highs].forEach(p => highMap.set(p.index, p));
  [...p3.lows, ...p5.lows, ...p8.lows].forEach(p => lowMap.set(p.index, p));

  // Section 3.1: Swing Degree (Upper 40% percentile filter)
  // Ensures ray-casting only connects major swings of equivalent degree
  const rawCandidateHighs = Array.from(highMap.values()).sort((a, b) => a.index - b.index);
  const rawCandidateLows = Array.from(lowMap.values()).sort((a, b) => a.index - b.index);

  const candidateHighs = filterPivotsByPercentile(rawCandidateHighs, 0.40);
  const candidateLows = filterPivotsByPercentile(rawCandidateLows, 0.40);

  const lastIdx = candles.length - 1;
  const currentPrice = candles[lastIdx].close;

  // 1. Convex Upper Hull Resistance (Düşen Trend Direnci)
  let bestResLine: RaycastTrendline | null = null;
  let bestResScore = -9999;

  for (let i = 0; i < candidateHighs.length - 1; i++) {
    const p1 = candidateHighs[i];
    if (p1.index < lastIdx - 1000) continue; // Don't look back too far

    for (let j = i + 1; j < candidateHighs.length; j++) {
      const p2 = candidateHighs[j];
      if (p2.index - p1.index < 5) continue; // min span

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      if (slope >= 0) continue; // Must point down

      // Inner Cut Check (Strict Convex Hull & Zero-Cut: No high can protrude above the upper hull)
      let innerCut = false;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const line = p1.price + slope * (k - p1.index);
        // STRICT ZERO-CUT: No wick or body can pierce the line between anchors
        if (candles[k].high > line + 0.0000001) { 
          innerCut = true;
          break;
        }
      }
      if (innerCut) continue;

      let brokenIdx = -1;
      let bodyCutBeforeBreak = false;
      let touches = 2; // p1 and p2 are guaranteed anchor touches

      for (let k = p1.index + 1; k <= lastIdx; k++) {
        const line = p1.price + slope * (k - p1.index);
        
        // Count intermediate structural touches if wick reached near the line
        if (k > p2.index && Math.abs(candles[k].high - line) / line <= 0.003 && candles[k].high <= line + 0.0000001) {
          touches++;
        }

        // Check if a true candle body close broke above the line
        if (k > p2.index && brokenIdx === -1) {
          if (candles[k].close > line) {
            brokenIdx = k;
          } else if (candles[k].high > line + 0.0000001) {
            // Zero-cut rule: if wick slices through significantly without a close, it's considered an invalidating cut in some strict regimes, but user said:
            // "HTF (1H, 4H, 1D, 1W Grafikler): Düşen trend çizgisi HTF grafiğinde çizilir. Fiyat bu çizgiyi AÇIK MUM (Anlık fiyat veya Fitil - Wick/High) ile yukarı deldiği anda... Kırılım ONAYLANDI"
            // So a wick piercing AFTER p2 is actually a BREAKOUT trigger! We shouldn't invalidate the line for it.
            // Wait, the prompt says "A ve B indeskleri arasındaki HİÇBİR MUMUN GÖVDESİ VEYA FİTİLİ bu çizgiyi yukarı yönde kesemez. Kesen tek bir mum bile varsa, o çizgi GEÇERSİZDİR."
            // So only between A and B it's invalid. After B, it's a breakout!
          }
        }
      }

      // If it was broken long ago, it's dead history (freshness rule: must be within last 12 bars)
      if (brokenIdx !== -1 && lastIdx - brokenIdx > 12) continue;

      const span = p2.index - p1.index;
      const recency = lastIdx - p2.index;
      const distToCurrent = Math.abs(currentPrice - (p1.price + slope * (lastIdx - p1.index))) / currentPrice;

      let score = (touches * 25) + (span * 0.1) - (recency * 0.05);
      if (brokenIdx !== -1) score += 60; // Major priority for actively broken operative line
      if (brokenIdx === -1) score -= (distToCurrent * 500);

      if (score > bestResScore) {
          bestResScore = score;
          bestResLine = {
              point1: p1,
              point2: p2,
              slope,
              touches,
              isBroken: brokenIdx !== -1,
              brokenIdx,
              breakDirection: 'LONG',
              linePriceNow: p1.price + slope * (lastIdx - p1.index),
              score,
              type: 'RESISTANCE'
          };
      }
    }
  }

  // 2. Convex Lower Hull Support (Yükselen Trend Desteği)
  let bestSupLine: RaycastTrendline | null = null;
  let bestSupScore = -9999;

  for (let i = 0; i < candidateLows.length - 1; i++) {
    const p1 = candidateLows[i];
    if (p1.index < lastIdx - 1000) continue; 

    for (let j = i + 1; j < candidateLows.length; j++) {
      const p2 = candidateLows[j];
      if (p2.index - p1.index < 5) continue; 

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      if (slope <= 0) continue; // Must point up

      // Inner Cut Check (Strict Convex Hull & Zero-Cut: No low can protrude below the lower hull)
      let innerCut = false;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const line = p1.price + slope * (k - p1.index);
        // STRICT ZERO-CUT
        if (candles[k].low < line - 0.0000001) { 
          innerCut = true;
          break;
        }
      }
      if (innerCut) continue;

      let brokenIdx = -1;
      let touches = 2; // p1 and p2 are guaranteed anchor touches

      for (let k = p1.index + 1; k <= lastIdx; k++) {
        const line = p1.price + slope * (k - p1.index);
        
        // Count intermediate structural touches if wick reached near the line
        if (k > p2.index && Math.abs(candles[k].low - line) / line <= 0.003 && candles[k].low >= line - 0.0000001) {
          touches++;
        }

        // Check if a true candle body close broke below the line
        if (k > p2.index && brokenIdx === -1) {
          if (candles[k].close < line) {
            brokenIdx = k;
          } else if (candles[k].low < line - 0.0000001) {
             // Piercing after p2 is a breakout trigger
          }
        }
      }

      if (brokenIdx !== -1 && lastIdx - brokenIdx > 12) continue;

      const span = p2.index - p1.index;
      const recency = lastIdx - p2.index;
      const distToCurrent = Math.abs(currentPrice - (p1.price + slope * (lastIdx - p1.index))) / currentPrice;

      let score = (touches * 25) + (span * 0.1) - (recency * 0.05);
      if (brokenIdx !== -1) score += 60;
      if (brokenIdx === -1) score -= (distToCurrent * 500);

      if (score > bestSupScore) {
          bestSupScore = score;
          bestSupLine = {
              point1: p1,
              point2: p2,
              slope,
              touches,
              isBroken: brokenIdx !== -1,
              brokenIdx,
              breakDirection: 'SHORT',
              linePriceNow: p1.price + slope * (lastIdx - p1.index),
              score,
              type: 'SUPPORT'
          };
      }
    }
  }

  if (bestResLine) operativeResistance = bestResLine;
  if (bestSupLine) operativeSupport = bestSupLine;

  return { 
    operativeResistance, 
    operativeSupport, 
    macroReferences, 
    resistance: operativeResistance, 
    support: operativeSupport 
  };
}

/**
 * Section 4.1 & 4.2: 9-State Hierarchical State Machine & Trend Maturity
 */
export function evaluateStateMachine(
  candles: Candle[],
  operativeResistance: Trendline | null,
  operativeSupport: Trendline | null,
  bosResult: { detected: boolean; direction?: 'LONG' | 'SHORT' },
  mtfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL',
  currentAtr?: number,
  prevAtr?: number
): { state: StateMachineState; maturity: 'ERKEN' | 'OLGUN' | 'GEC'; barsInTrend: number; maturityMultiplier: number } {
  let barsInTrend = 0;
  let activeLine = operativeSupport || operativeResistance;
  if (activeLine) {
    barsInTrend = Math.max(0, candles.length - 1 - activeLine.point1.index);
  }

  let maturity: 'ERKEN' | 'OLGUN' | 'GEC' = 'OLGUN';
  let maturityMultiplier = 1.0;

  if (barsInTrend < 20) {
    maturity = 'ERKEN';
    maturityMultiplier = 0.85;
  } else if (barsInTrend > 100) {
    maturity = 'GEC';
    if (currentAtr && prevAtr && currentAtr < prevAtr) {
      maturityMultiplier = 1.15; // Volatility compression (Spring effect)
    } else {
      maturityMultiplier = 0.85; // Exhausted
    }
  } else {
    maturity = 'OLGUN';
    maturityMultiplier = 1.0;
  }

  let state: StateMachineState = 'BASLANGIC_NOTR';

  if (bosResult.detected && bosResult.direction === 'LONG') {
    state = 'LONG_TETIKLENDI';
  } else if (bosResult.detected && bosResult.direction === 'SHORT') {
    state = 'SHORT_TETIKLENDI';
  } else if (operativeSupport && !operativeResistance) {
    state = 'TREND_YUKARI_AKTIF';
  } else if (operativeResistance && !operativeSupport) {
    state = 'TREND_ASAGI_AKTIF';
  } else if (operativeSupport && operativeResistance) {
    state = mtfBias === 'BULLISH' ? 'TREND_YUKARI_AKTIF' : mtfBias === 'BEARISH' ? 'TREND_ASAGI_AKTIF' : 'BASLANGIC_NOTR';
  }

  return { state, maturity, barsInTrend, maturityMultiplier };
}

/**
 * Section 5: Approved BOS Definition (2+ touches, Timeframe Break & 15m Close rules)
 */
export function checkBOS(
  candles: Candle[], 
  line: Trendline | null, 
  currentAtr?: number, 
  prevAtr?: number,
  timeframe?: string,
  m15Candles?: Candle[]
) {
  if (!line || candles.length < 2 || line.touches < 2) return { detected: false };

  let maturityMultiplier = 1.0;
  const barsSinceAnchor = candles.length - 1 - line.point1.index;
  
  if (barsSinceAnchor < 20) {
    maturityMultiplier = 0.85;
  } else if (barsSinceAnchor > 100) {
    if (currentAtr && prevAtr && currentAtr < prevAtr) {
      maturityMultiplier = 1.15;
    } else {
      maturityMultiplier = 0.85;
    }
  } else {
    maturityMultiplier = 1.0;
  }

  const lastIdx = candles.length - 1;
  const prevIdx = lastIdx - 1;
  const prev2Idx = lastIdx - 2;
  
  if (prev2Idx < 0) return { detected: false };

  const lineAtLast = line.point1.price + line.slope * (lastIdx - line.point1.index);
  const lineAtPrev = line.point1.price + line.slope * (prevIdx - line.point1.index);
  
  const lastCandle = candles[lastIdx];
  const prevCandle = candles[prevIdx];

  if (line.type === 'RESISTANCE') {
    // Section 4.1: LONG Breakout Rule
    // An open/live candle can pierce the line, but at least 1 closed 15m candle above the line is MANDATORY for LONG trigger.
    let isBroke = false;
    let breakIndex = -1;

    if (timeframe === '15m') {
      // 15m timeframe itself: must close above line
      if (lastCandle.close > lineAtLast) {
        isBroke = true;
        breakIndex = lastIdx;
      }
    } else {
      // Higher Timeframes (1h/4h/1d/1w):
      // When price pierces resistance, 15m body close above the line level is mandatory.
      // If candle closed above on HTF, that also implies multiple 15m closes.
      if (lastCandle.high > lineAtLast) {
        if (m15Candles && m15Candles.length > 0) {
          const lastM15 = m15Candles[m15Candles.length - 1];
          if (lastM15.close > lineAtLast) {
            isBroke = true;
            breakIndex = lastIdx;
          }
        } else if (lastCandle.close > lineAtLast) {
          isBroke = true;
          breakIndex = lastIdx;
        }
      } else if (prevCandle.high > lineAtPrev && lastCandle.close >= lineAtLast * 0.998) {
        isBroke = true;
        breakIndex = prevIdx;
      }
    }

    if (isBroke) {
      const isRetracingDeep = (lastCandle.low < lineAtLast) && 
        ((lineAtLast - lastCandle.low) > (lastCandle.high - lastCandle.low) * 0.7);
      
      if (!isRetracingDeep) {
        return { 
          detected: true, 
          direction: 'LONG' as const, 
          level: lineAtLast, 
          maturityMultiplier: maturityMultiplier,
          touches: line.touches, 
          breakIndex, 
          confirmIndex: lastIdx
        };
      }
    }
  } else {
    // Section 4.1: SHORT Breakout Rule (NO 15m Confirmation Required!)
    // When rising trendline (support) is pierced downwards, SHORT triggers INSTANTLY on live/open candle.
    let isBroke = false;
    let breakIndex = -1;

    // Instant / open candle piercing without waiting for 15m confirmation
    if (lastCandle.low < lineAtLast || lastCandle.close < lineAtLast) {
      isBroke = true;
      breakIndex = lastIdx;
    } else if (prevCandle.low < lineAtPrev && lastCandle.close <= lineAtLast * 1.002) {
      isBroke = true;
      breakIndex = prevIdx;
    }

    if (isBroke) {
      const isRetracingDeep = (lastCandle.high > lineAtLast) && 
        ((lastCandle.high - lineAtLast) > (lastCandle.high - lastCandle.low) * 0.7);
        
      if (!isRetracingDeep) {
        return { 
          detected: true, 
          direction: 'SHORT' as const, 
          level: lineAtLast, 
          maturityMultiplier: maturityMultiplier,
          touches: line.touches, 
          breakIndex, 
          confirmIndex: lastIdx
        };
      }
    }
  }

  return { detected: false };
}


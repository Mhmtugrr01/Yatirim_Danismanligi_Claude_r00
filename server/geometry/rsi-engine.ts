/**
 * CANONICAL RSI ENGINE
 * FAZ 7 — Pure Deterministic Canonical RSI Evidence Producer
 * 
 * KRİTİK GÖREV VE PRENSİPLER:
 * 1. 14 barlık Wilder smoothing RSI hesaplar.
 * 2. Kanonik pivot ve mum serisi üzerinden RSI divergence (uyumsuzluk) ve RSI trendline break kanıtını üretir.
 * 3. Eski RSI uyumsuzluk/trend-çizgisi alanlarını açık bir dönüştürücüyle (adapter)
 *    ForensicNumericEvidence yapısına taşır.
 * 4. Çıplak sayı dönmez: değer, kaynak, kaynak-zamanı, TF, kaynak-türü,
 *    anlık-görüntü kimliği, hesaplama-versiyonu, durum taşır.
 * 5. UNKNOWN/UNAVAILABLE/STALE/INVALID durumlarında ilgili bileşen 0 puan alır;
 *    ?? 1.2, ?? 5 gibi varsayılanlar kesinlikle yasaktır.
 */

import crypto from "crypto";
import {
  CanonicalCandle,
  Timeframe,
  ForensicNumericEvidence,
  ForensicEvidenceStatus
} from "./types";
import { ConfirmedPivot } from "./types";

export const CANONICAL_RSI_ENGINE_VERSION = "FAZ_7_RSI_V1.0";

export interface CanonicalRsiResult {
  readonly rsiSeries: number[];
  readonly currentRsi: number;
  readonly divergence: {
    readonly detected: boolean;
    readonly type: "BULLISH" | "BEARISH" | "NONE";
    readonly strength: "STRONG" | "MODERATE" | "NONE";
    readonly pivotPrices: [number, number];
    readonly pivotRsi: [number, number];
    readonly rsiDelta: number;
  };
  readonly trendlineBreak: {
    readonly detected: boolean;
    readonly type: "BULLISH" | "BEARISH" | "NONE";
    readonly breakAngle?: number;
  };
  readonly evidence: ForensicNumericEvidence<{
    rsiValue: number;
    divergenceDetected: boolean;
    divergenceType: string;
    trendlineBreakDetected: boolean;
  }>;
}

/**
 * Standard Wilder's smoothed 14-period RSI
 */
export function computeCanonicalRsiSeries(candles: CanonicalCandle[], period = 14): number[] {
  if (!candles || candles.length <= period) {
    return candles ? new Array(candles.length).fill(NaN) : [];
  }

  const rsi: number[] = new Array(candles.length).fill(NaN);
  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  rsi[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const currentGain = diff > 0 ? diff : 0;
    const currentLoss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;

    rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return rsi;
}

/**
 * Generates canonical RSI evidence from canonical candles
 */
export function generateCanonicalRsiEvidence(
  candles: CanonicalCandle[],
  timeframe: Timeframe,
  symbol: string,
  asOfIndex?: number
): CanonicalRsiResult {
  const evalIdx = asOfIndex !== undefined && asOfIndex >= 0 ? asOfIndex : candles.length - 1;
  const snapshotId = crypto
    .createHash("sha256")
    .update(`${symbol}:${timeframe}:${evalIdx}:${candles[evalIdx]?.time || 0}`)
    .digest("hex")
    .substring(0, 16);

  if (!candles || candles.length < 20 || evalIdx < 14) {
    const fallbackEvidence: ForensicNumericEvidence<{
      rsiValue: number;
      divergenceDetected: boolean;
      divergenceType: string;
      trendlineBreakDetected: boolean;
    }> = {
      value: {
        rsiValue: 0,
        divergenceDetected: false,
        divergenceType: "NONE",
        trendlineBreakDetected: false
      },
      source: "RSI_ENGINE",
      sourceTime: candles[evalIdx]?.time || Date.now(),
      timeframe,
      sourceType: "RSI_ENGINE",
      snapshotId,
      calculationVersion: CANONICAL_RSI_ENGINE_VERSION,
      status: "UNAVAILABLE",
      rejectionReason: "Insufficient closed candle history for 14-period RSI (<20 bars)"
    };

    return {
      rsiSeries: [],
      currentRsi: 0,
      divergence: {
        detected: false,
        type: "NONE",
        strength: "NONE",
        pivotPrices: [0, 0],
        pivotRsi: [0, 0],
        rsiDelta: 0
      },
      trendlineBreak: {
        detected: false,
        type: "NONE"
      },
      evidence: fallbackEvidence
    };
  }

  const rsiSeries = computeCanonicalRsiSeries(candles.slice(0, evalIdx + 1), 14);
  const computedVal = rsiSeries[evalIdx];
  if (computedVal === undefined || isNaN(computedVal)) {
    return {
      rsiSeries: [],
      currentRsi: 0,
      divergence: {
        detected: false,
        type: "NONE",
        strength: "NONE",
        pivotPrices: [0, 0],
        pivotRsi: [0, 0],
        rsiDelta: 0
      },
      trendlineBreak: {
        detected: false,
        type: "NONE"
      },
      evidence: {
        value: {
          rsiValue: 0,
          divergenceDetected: false,
          divergenceType: "NONE",
          trendlineBreakDetected: false
        },
        source: "RSI_ENGINE",
        sourceTime: candles[evalIdx]?.time || Date.now(),
        timeframe,
        sourceType: "RSI_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_RSI_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "RSI value undefined or NaN at evaluation bar index"
      }
    };
  }
  const currentRsi = Number(computedVal.toFixed(2));
  const sourceTime = candles[evalIdx].time;

  // Local RSI peak/trough detection (3-left, 3-right discrete fractal)
  const rsiPivots: { index: number; rsi: number; price: number; type: "PEAK" | "TROUGH" }[] = [];
  const lookbackStart = Math.max(14, evalIdx - 100);

  for (let i = lookbackStart + 2; i <= evalIdx - 1; i++) {
    const rVal = rsiSeries[i];
    const isPeak =
      rVal > rsiSeries[i - 1] &&
      rVal > rsiSeries[i - 2] &&
      rVal >= rsiSeries[i + 1] &&
      (i + 2 <= evalIdx ? rVal >= rsiSeries[i + 2] : true);
    const isTrough =
      rVal < rsiSeries[i - 1] &&
      rVal < rsiSeries[i - 2] &&
      rVal <= rsiSeries[i + 1] &&
      (i + 2 <= evalIdx ? rVal <= rsiSeries[i + 2] : true);

    if (isPeak) {
      rsiPivots.push({ index: i, rsi: rVal, price: candles[i].high, type: "PEAK" });
    } else if (isTrough) {
      rsiPivots.push({ index: i, rsi: rVal, price: candles[i].low, type: "TROUGH" });
    }
  }

  // 1. Divergence evaluation
  let divDetected = false;
  let divType: "BULLISH" | "BEARISH" | "NONE" = "NONE";
  let divStrength: "STRONG" | "MODERATE" | "NONE" = "NONE";
  let pivotPrices: [number, number] = [0, 0];
  let pivotRsi: [number, number] = [0, 0];
  let rsiDelta = 0;

  const troughs = rsiPivots.filter((p) => p.type === "TROUGH");
  if (troughs.length >= 2) {
    const p1 = troughs[troughs.length - 2];
    const p2 = troughs[troughs.length - 1];
    // Regular Bullish Divergence: Price Lower Low, RSI Higher Low
    if (p2.price < p1.price && p2.rsi > p1.rsi + 1.5) {
      divDetected = true;
      divType = "BULLISH";
      rsiDelta = Number((p2.rsi - p1.rsi).toFixed(2));
      divStrength = rsiDelta > 6 ? "STRONG" : "MODERATE";
      pivotPrices = [p1.price, p2.price];
      pivotRsi = [p1.rsi, p2.rsi];
    }
  }

  const peaks = rsiPivots.filter((p) => p.type === "PEAK");
  if (!divDetected && peaks.length >= 2) {
    const p1 = peaks[peaks.length - 2];
    const p2 = peaks[peaks.length - 1];
    // Regular Bearish Divergence: Price Higher High, RSI Lower High
    if (p2.price > p1.price && p2.rsi < p1.rsi - 1.5) {
      divDetected = true;
      divType = "BEARISH";
      rsiDelta = Number((p1.rsi - p2.rsi).toFixed(2));
      divStrength = rsiDelta > 6 ? "STRONG" : "MODERATE";
      pivotPrices = [p1.price, p2.price];
      pivotRsi = [p1.rsi, p2.rsi];
    }
  }

  // 2. Trendline Breakout on RSI series
  let tlBreakDetected = false;
  let tlBreakType: "BULLISH" | "BEARISH" | "NONE" = "NONE";

  if (peaks.length >= 2) {
    const p1 = peaks[peaks.length - 2];
    const p2 = peaks[peaks.length - 1];
    if (p2.index > p1.index && p2.rsi < p1.rsi) {
      // Descending resistance on RSI
      const slope = (p2.rsi - p1.rsi) / (p2.index - p1.index);
      const expectedRsi = p2.rsi + slope * (evalIdx - p2.index);
      if (currentRsi > expectedRsi + 1.0) {
        tlBreakDetected = true;
        tlBreakType = "BULLISH";
      }
    }
  }

  if (!tlBreakDetected && troughs.length >= 2) {
    const p1 = troughs[troughs.length - 2];
    const p2 = troughs[troughs.length - 1];
    if (p2.index > p1.index && p2.rsi > p1.rsi) {
      // Ascending support on RSI
      const slope = (p2.rsi - p1.rsi) / (p2.index - p1.index);
      const expectedRsi = p2.rsi + slope * (evalIdx - p2.index);
      if (currentRsi < expectedRsi - 1.0) {
        tlBreakDetected = true;
        tlBreakType = "BEARISH";
      }
    }
  }

  const evidence: ForensicNumericEvidence<{
    rsiValue: number;
    divergenceDetected: boolean;
    divergenceType: string;
    trendlineBreakDetected: boolean;
    trendlineBreakType: "BULLISH" | "BEARISH" | "NONE";
  }> = {
    value: {
      rsiValue: currentRsi,
      divergenceDetected: divDetected,
      divergenceType: divType,
      trendlineBreakDetected: tlBreakDetected,
      // Direction of the RSI line break: consumers must not count a break against the trade.
      trendlineBreakType: tlBreakType
    },
    source: "CANONICAL_RSI_ENGINE",
    sourceTime,
    timeframe,
    sourceType: "RSI_ENGINE",
    snapshotId,
    calculationVersion: CANONICAL_RSI_ENGINE_VERSION,
    status: "VALID"
  };

  return {
    rsiSeries,
    currentRsi,
    divergence: {
      detected: divDetected,
      type: divType,
      strength: divStrength,
      pivotPrices,
      pivotRsi,
      rsiDelta
    },
    trendlineBreak: {
      detected: tlBreakDetected,
      type: tlBreakType
    },
    evidence
  };
}

/**
 * ADAPTER: Converts legacy technical indicator RSI fields into canonical ForensicNumericEvidence.
 * Eliminates unverified raw/undefined objects before passing to canonical scoring.
 */
export function adaptLegacyRsiToCanonicalEvidence(
  legacyRsi: {
    rsi14?: number;
    rsiDivergence?: {
      detected: boolean;
      type: string;
      strength?: string;
      pivotPrices?: [number, number];
      pivotRsi?: [number, number];
    };
    rsiTrendlineBreak?: {
      detected: boolean;
      type: string;
    };
  } | undefined,
  timeframe: Timeframe,
  sourceTime: number,
  symbol: string
): ForensicNumericEvidence<{
  rsiValue: number;
  divergenceDetected: boolean;
  divergenceType: string;
  trendlineBreakDetected: boolean;
}> {
  const snapshotId = crypto
    .createHash("sha256")
    .update(`${symbol}:${timeframe}:LEGACY_ADAPT:${sourceTime}`)
    .digest("hex")
    .substring(0, 16);

  if (!legacyRsi || typeof legacyRsi.rsi14 !== "number" || isNaN(legacyRsi.rsi14)) {
    return {
      value: {
        rsiValue: 0,
        divergenceDetected: false,
        divergenceType: "NONE",
        trendlineBreakDetected: false
      },
      source: "LEGACY_RSI_ADAPTER",
      sourceTime,
      timeframe,
      sourceType: "RSI_ENGINE",
      snapshotId,
      calculationVersion: CANONICAL_RSI_ENGINE_VERSION,
      status: "UNAVAILABLE",
      rejectionReason: "Legacy RSI structure missing or contains NaN rsi14 value"
    };
  }

  const divDetected = Boolean(legacyRsi.rsiDivergence?.detected);
  const tlDetected = Boolean(legacyRsi.rsiTrendlineBreak?.detected);

  return {
    value: {
      rsiValue: Number(legacyRsi.rsi14.toFixed(2)),
      divergenceDetected: divDetected,
      divergenceType: legacyRsi.rsiDivergence?.type || "NONE",
      trendlineBreakDetected: tlDetected
    },
    source: "LEGACY_RSI_ADAPTER",
    sourceTime,
    timeframe,
    sourceType: "RSI_ENGINE",
    snapshotId,
    calculationVersion: CANONICAL_RSI_ENGINE_VERSION,
    status: "VALID"
  };
}

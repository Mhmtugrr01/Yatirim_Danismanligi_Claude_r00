import { Candle } from './types';
import { optionalFinite } from './utils/integrity';

/**
 * Section 2.6: Data Anomaly & Integrity Control Formula
 * - Tested series: bar-over-bar percentage return r_i = (close_i - close_{i-1}) / close_{i-1}
 *   and bar volume v_i, tested separately.
 * - Window: last 20 closed bars (i-20 to i-1).
 * - mean_r, std_r = sample mean and sample std deviation (N-1 degrees of freedom) of r.
 *   Same for mean_v, std_v.
 * - Z_r = (r_i - mean_r) / std_r, Z_v = (v_i - mean_v) / std_v.
 * - If |Z_r| > 3.5 OR |Z_v| > 3.5, bar is flagged as anomaly (isAnomaly = true).
 * - If std_r == 0 or std_v == 0, test is skipped, bar is normal.
 */
export function markAnomalies(
  candles: Candle[],
  windowSize: number = 20,
  zThreshold: number = 3.5
): Candle[] {
  if (!candles || candles.length === 0) return [];

  // Calculate bar-over-bar returns
  const r: number[] = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    r[i] = prevClose > 0 ? (candles[i].close - prevClose) / prevClose : 0;
  }

  for (let i = 0; i < candles.length; i++) {
    // Non-positive or missing prices are automatic anomalies
    if (candles[i].close <= 0 || candles[i].low <= 0 || candles[i].high <= 0 || candles[i].open <= 0) {
      candles[i].isAnomaly = true;
      continue;
    }

    if (i < windowSize + 1) {
      candles[i].isAnomaly = false;
      continue;
    }

    // Window: [i - windowSize, i - 1]
    const windowR: number[] = [];
    const windowV: number[] = [];

    for (let k = i - windowSize; k < i; k++) {
      if (!candles[k].isAnomaly) {
        windowR.push(r[k]);
        const vol = optionalFinite(candles[k].volume);
        if (vol !== null) windowV.push(vol);
      }
    }

    if (windowR.length < Math.floor(windowSize / 2)) {
      candles[i].isAnomaly = false;
      continue;
    }

    // Calculate mean and sample std for returns
    const meanR = windowR.reduce((a, b) => a + b, 0) / windowR.length;
    let varR = 0;
    for (let val of windowR) {
      varR += (val - meanR) ** 2;
    }
    const stdR = windowR.length > 1 ? Math.sqrt(varR / (windowR.length - 1)) : 0;

    // Calculate mean and sample std for volume. Missing volume is excluded.
    let meanV: number | null = null;
    let stdV = 0;
    if (windowV.length > 0) {
      meanV = windowV.reduce((a, b) => a + b, 0) / windowV.length;
      let varV = 0;
      for (let val of windowV) {
        varV += (val - meanV) ** 2;
      }
      stdV = windowV.length > 1 ? Math.sqrt(varV / (windowV.length - 1)) : 0;
    }

    let isAnomaly = false;

    // Check Z_r
    if (stdR > 1e-9) {
      const zR = (r[i] - meanR) / stdR;
      if (Math.abs(zR) > zThreshold) {
        isAnomaly = true;
      }
    }

    // Check Z_v (no volume => no volume z-score)
    const currentVol = optionalFinite(candles[i].volume);
    if (!isAnomaly && stdV > 1e-9 && meanV !== null && currentVol !== null) {
      const zV = (currentVol - meanV) / stdV;
      if (Math.abs(zV) > zThreshold) {
        isAnomaly = true;
      }
    }

    candles[i].isAnomaly = isAnomaly;
  }

  return candles;
}

export function cleanCandles(candles: Candle[]): Candle[] {
  const marked = markAnomalies(candles);
  return marked.filter(c => !c.isAnomaly);
}

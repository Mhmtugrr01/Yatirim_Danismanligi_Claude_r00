import Decimal from 'decimal.js';

// Strict financial precision settings
// Rounding mode: ROUND_HALF_UP is standard for finance
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export const D = (value: number | string | Decimal) => new Decimal(value);

export function formatDec(value: number | string | Decimal, places: number = 2): number {
  return D(value).toDecimalPlaces(places).toNumber();
}

/**
 * Section 2.2: Wilder's Smoothing ATR(14) calculation
 * TR_i = max(high_i - low_i, |high_i - close_{i-1}|, |low_i - close_{i-1}|)
 * ATR_1 = average(TR_1..TR_14) (simple average of first 14 bars)
 * ATR_i = (ATR_{i-1} * 13 + TR_i) / 14 (for i > 14)
 */
export function calculateWilderATR(
  candles: { high: number; low: number; close: number }[],
  period: number = 14
): number[] {
  if (candles.length < 2) return candles.map(() => 0);
  const atrs: number[] = new Array(candles.length).fill(0);
  const trs: number[] = new Array(candles.length).fill(0);

  trs[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < candles.length; i++) {
    const high = candles[i].high;
    const low = candles[i].low;
    const prevClose = candles[i - 1].close;
    trs[i] = Math.max(
      high - low,
      Math.abs(high - prevClose),
      Math.abs(low - prevClose)
    );
  }

  if (candles.length <= period) {
    const avg = trs.reduce((a, b) => a + b, 0) / trs.length;
    atrs.fill(avg);
    return atrs;
  }

  // First ATR is the simple moving average of the first 'period' TRs
  let firstAtr = 0;
  for (let i = 1; i <= period; i++) {
    firstAtr += trs[i];
  }
  firstAtr /= period;
  atrs[period] = firstAtr;

  // Backfill indices prior to period with firstAtr for consistency
  for (let i = 0; i < period; i++) {
    atrs[i] = firstAtr;
  }

  // Wilder's Smoothing recurrence: ATR_i = (ATR_{i-1} * (period - 1) + TR_i) / period
  for (let i = period + 1; i < candles.length; i++) {
    atrs[i] = (atrs[i - 1] * (period - 1) + trs[i]) / period;
  }

  return atrs;
}

export function getSingleWilderATR(
  candles: { high: number; low: number; close: number }[],
  period: number = 14
): number {
  if (candles.length < 2) return 0;
  const series = calculateWilderATR(candles, period);
  return series[series.length - 1] || 0;
}

import Decimal from 'decimal.js';

// Strict financial precision settings
// Rounding mode: ROUND_HALF_UP is standard for finance
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export const D = (value: number | string | Decimal) => new Decimal(value);

export function formatDec(value: number | string | Decimal, places: number = 2): number {
  try {
    return D(value).toDecimalPlaces(places).toNumber();
  } catch {
    return 0;
  }
}

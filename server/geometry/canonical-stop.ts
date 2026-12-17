/**
 * CANONICAL STOP ENGINE
 * FAZ 8 — Pure Deterministic Canonical Stop Determination
 * 
 * KRİTİK GÖREV VE PRENSİPLER:
 * 1. Stop yalnız gerçek kanıttan üretilir:
 *    - Onaylı karşıt kanonik pivot (Confirmed opposing pivot)
 *    - Canonical geçersizlik seviyesi (Ledger invalidationPrice)
 *    - Doğrulanmış sweep fitili (Verified sweep wick price)
 * 2. ATR risk ölçümünün kalitesi için kullanılabilir, ancak stop seviyesini
 *    güncelFiyat * 0.985 gibi keyfi bir çarpanla icat etmek kesinlikle yasaktır.
 * 3. Gerçek yapısal stop yoksa -> NO_VALID_STOP.
 * 4. LONG için stop < entryPrice; SHORT için stop > entryPrice.
 *    Yanlış taraftaysa veya risk <= 0 ise geçersiz sayılır.
 */

import {
  CanonicalStopResult,
  ConfirmedPivot,
  Timeframe
} from "./types";

export const CANONICAL_STOP_ENGINE_VERSION = "FAZ_8_STOP_V1.0";

export interface CanonicalStopInput {
  readonly direction: "LONG" | "SHORT" | "UP" | "DOWN";
  readonly entryPrice: number;
  readonly opposingPivots?: ConfirmedPivot[];
  readonly ledgerInvalidationPrice?: number | null;
  readonly verifiedSweepWick?: {
    readonly wickPrice: number;
    readonly sourceTime: number;
    readonly evidenceId: string;
    readonly quality: string;
  } | null;
  readonly atr?: number;
}

/**
 * Calculates canonical structural stop from authentic market evidence.
 */
export function calculateCanonicalStop(input: CanonicalStopInput): CanonicalStopResult {
  const { direction, entryPrice, opposingPivots, ledgerInvalidationPrice, verifiedSweepWick, atr } = input;
  const isLong = direction === "LONG" || direction === "UP";

  if (!entryPrice || typeof entryPrice !== "number" || isNaN(entryPrice) || entryPrice <= 0) {
    return {
      valid: false,
      stopPrice: null,
      sourceType: "NO_VALID_STOP",
      sourceId: "",
      sourceTime: 0,
      evidenceId: "",
      failureReason: "Entry price is invalid, non-positive or undefined"
    };
  }

  // 1. Priority 1: Verified structural sweep wick price
  if (
    verifiedSweepWick &&
    typeof verifiedSweepWick.wickPrice === "number" &&
    verifiedSweepWick.wickPrice > 0 &&
    verifiedSweepWick.quality === "REAL_WICK"
  ) {
    const wickP = verifiedSweepWick.wickPrice;
    const buffer = atr && atr > 0 ? atr * 0.1 : 0;
    const finalStop = isLong ? wickP - buffer : wickP + buffer;

    // Directional orientation verification
    if ((isLong && finalStop < entryPrice) || (!isLong && finalStop > entryPrice)) {
      if (finalStop > 0) {
        return {
          valid: true,
          stopPrice: Number(finalStop.toFixed(4)),
          sourceType: "VERIFIED_SWEEP_WICK",
          sourceId: `swp-wick-${verifiedSweepWick.sourceTime}`,
          sourceTime: verifiedSweepWick.sourceTime,
          evidenceId: verifiedSweepWick.evidenceId
        };
      }
    }
  }

  // 2. Priority 2: Confirmed opposing canonical pivot
  if (opposingPivots && opposingPivots.length > 0) {
    // For LONG: Opposing pivot is LOW (below entry)
    // For SHORT: Opposing pivot is HIGH (above entry)
    const targetDirection = isLong ? "LOW" : "HIGH";
    const matchingPivots = opposingPivots.filter(
      (p) => p.direction === targetDirection && (isLong ? p.price < entryPrice : p.price > entryPrice)
    );

    if (matchingPivots.length > 0) {
      // Find the most protective recent opposing pivot (highest degree or most recent swing)
      // Sort by degree descending, then confirmationTime descending
      const sorted = [...matchingPivots].sort((a, b) => {
        if (b.degree !== a.degree) return b.degree - a.degree;
        return b.confirmationTime - a.confirmationTime;
      });

      const selected = sorted[0];
      const buffer = atr && atr > 0 ? atr * 0.15 : 0;
      const finalStop = isLong ? selected.price - buffer : selected.price + buffer;

      if ((isLong && finalStop < entryPrice) || (!isLong && finalStop > entryPrice)) {
        if (finalStop > 0) {
          return {
            valid: true,
            stopPrice: Number(finalStop.toFixed(4)),
            sourceType: "CONFIRMED_OPPOSING_PIVOT",
            sourceId: selected.id,
            sourceTime: selected.pivotTime,
            evidenceId: `piv-${selected.id}`
          };
        }
      }
    }
  }

  // 3. Priority 3: Canonical ledger invalidation level (from break_event_ledger)
  if (
    ledgerInvalidationPrice &&
    typeof ledgerInvalidationPrice === "number" &&
    ledgerInvalidationPrice > 0
  ) {
    if (
      (isLong && ledgerInvalidationPrice < entryPrice) ||
      (!isLong && ledgerInvalidationPrice > entryPrice)
    ) {
      return {
        valid: true,
        stopPrice: Number(ledgerInvalidationPrice.toFixed(4)),
        sourceType: "CANONICAL_INVALIDATION_LEVEL",
        sourceId: `ledger-inv-${ledgerInvalidationPrice}`,
        sourceTime: Date.now(),
        evidenceId: `ledger-inv`
      };
    }
  }

  // No valid authentic structural stop found -> Fail closed!
  return {
    valid: false,
    stopPrice: null,
    sourceType: "NO_VALID_STOP",
    sourceId: "",
    sourceTime: 0,
    evidenceId: "",
    failureReason: "No authentic structural stop found (opposing pivot, sweep wick or ledger invalidation)"
  };
}

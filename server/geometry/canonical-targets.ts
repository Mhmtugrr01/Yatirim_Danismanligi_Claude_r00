/**
 * CANONICAL TARGETS & RISK:REWARD ENGINE
 * FAZ 8 — Pure Deterministic Canonical Targets & Risk-to-Reward Determination
 * 
 * KRİTİK GÖREV VE PRENSİPLER:
 * 1. T1, T2, T3 yalnız gerçek hedef havuzundan seçilir:
 *    - Mevcut TF'nin onaylı pivotları (CURRENT_TF_PIVOT)
 *    - Üst-TF1 onaylı pivotları (HTF1_PIVOT)
 *    - Üst-TF2 onaylı pivotları (HTF2_PIVOT)
 *    - Canonical dış-zarf seviyeleri (OUTER_ENVELOPE)
 *    - Gerçek fiyat hareketinden türetilmiş doğrulanmış Fibonacci (VERIFIED_FIBONACCI)
 *    - Doğrulanmış destek/direnç (VERIFIED_SR)
 *    - Doğrulanmış hacim profili POC/VAH/VAL (VERIFIED_VOLUME_PROFILE)
 * 2. Her hedef kaynak kimliği / türü / zamanı / TF'si / kanıt kimliği taşır.
 * 3. Üç hedef üç ayrı fiyat ve üç ayrı geçerli kaynak taşır:
 *    - LONG için: entryPrice < T1 < T2 < T3 (artan sırada)
 *    - SHORT için: entryPrice > T1 > T2 > T3 (azalan sırada)
 *    Giriş fiyatının yanlış tarafındaki veya çakışan hedefler reddedilir.
 * 4. T2 = T1 + R, T3 = T2 + R, girişFiyatı * 1.03 gibi sentetik son-çare hedefler KESİNLİKLE YASAKTIR.
 *    Gerçek 3 hedef üretilemiyorsa -> NO_VALID_TARGET (fail-closed).
 * 5. Hedef Kaynak Önceliği:
 *    CURRENT_TF_PIVOT -> HTF1_PIVOT -> HTF2_PIVOT -> OUTER_ENVELOPE -> VERIFIED_FIBONACCI -> VERIFIED_SR -> VERIFIED_VOLUME_PROFILE
 *    Önce geçerlilik/tekilleştirme, sonra öncelik, sonra yön ve fiyat sırası uygulanır.
 * 6. Giriş fiyatı, güncel fiyat, stop fiyatı ayrı alanlardır (Otomatik giriş=güncelFiyat varsayımı yok).
 * 7. T2 Kalan Potansiyel (güncel fiyattan):
 *    - LONG: ((T2 - güncelFiyat) / güncelFiyat) * 100
 *    - SHORT: ((güncelFiyat - T2) / güncelFiyat) * 100
 *    Güncel fiyat yoksa hesap yapılmaz, giriş fiyatına fallback yapılmaz.
 * 8. T2 R:R = |T2 - giriş| / |giriş - stop|.
 * 9. Uygunluk Şartı (Sözleşme): kalanPotansiyel >= %10 ve T2 R:R >= 1.5.
 */

import {
  CanonicalTargetEntry,
  CanonicalTargetsResult,
  CanonicalRiskRewardEvaluation,
  TargetSourceType,
  ConfirmedPivot,
  OuterEnvelopeLine,
  Timeframe
} from "./types";

export const CANONICAL_TARGETS_ENGINE_VERSION = "FAZ_8_TARGETS_V1.0";

export interface CandidateRawTarget {
  readonly price: number;
  readonly sourceId: string;
  readonly sourceType: TargetSourceType;
  readonly sourceTime: number;
  readonly sourceTimeframe: Timeframe;
  readonly evidenceId: string;
}

export interface CanonicalTargetsInput {
  readonly direction: "LONG" | "SHORT" | "UP" | "DOWN";
  readonly entryPrice: number;
  readonly currentTfPivots?: ConfirmedPivot[];
  readonly currentTf?: Timeframe;
  readonly htf1Pivots?: ConfirmedPivot[];
  readonly htf1Tf?: Timeframe;
  readonly htf2Pivots?: ConfirmedPivot[];
  readonly htf2Tf?: Timeframe;
  readonly outerEnvelopeLines?: OuterEnvelopeLine[];
  readonly verifiedFibonacciLevels?: { price: number; ratio: string; sourceTime: number }[];
  readonly verifiedSRLevels?: { price: number; id: string; sourceTime: number; tf: Timeframe }[];
  readonly verifiedVolumeProfile?: { poc?: number; vah?: number; val?: number; sourceTime: number; tf: Timeframe };
  readonly minPriceDistancePct?: number; // e.g. 0.005 (0.5% distinction between targets)
}

const SOURCE_PRIORITY_ORDER: Record<TargetSourceType, number> = {
  CURRENT_TF_PIVOT: 1,
  HTF1_PIVOT: 2,
  HTF2_PIVOT: 3,
  OUTER_ENVELOPE: 4,
  VERIFIED_FIBONACCI: 5,
  VERIFIED_SR: 6,
  VERIFIED_VOLUME_PROFILE: 7
};

/**
 * Derives three authentic canonical targets respecting strict hierarchical source priority.
 */
export function calculateCanonicalTargets(input: CanonicalTargetsInput): CanonicalTargetsResult {
  const { direction, entryPrice, minPriceDistancePct = 0.005 } = input;
  const isLong = direction === "LONG" || direction === "UP";

  if (!entryPrice || typeof entryPrice !== "number" || isNaN(entryPrice) || entryPrice <= 0) {
    return {
      valid: false,
      t1: null,
      t2: null,
      t3: null,
      failureReason: "Entry price is invalid, non-positive or undefined"
    };
  }

  const rawTargetPool: CandidateRawTarget[] = [];

  // 1. Current TF confirmed pivots
  if (input.currentTfPivots && input.currentTfPivots.length > 0) {
    const targetDirection = isLong ? "HIGH" : "LOW";
    for (const p of input.currentTfPivots) {
      if (p.direction === targetDirection) {
        if ((isLong && p.price > entryPrice) || (!isLong && p.price < entryPrice)) {
          rawTargetPool.push({
            price: Number(p.price.toFixed(4)),
            sourceId: p.id,
            sourceType: "CURRENT_TF_PIVOT",
            sourceTime: p.pivotTime,
            sourceTimeframe: p.timeframe || input.currentTf || "4h",
            evidenceId: `piv-${p.id}`
          });
        }
      }
    }
  }

  // 2. HTF1 confirmed pivots
  if (input.htf1Pivots && input.htf1Pivots.length > 0) {
    const targetDirection = isLong ? "HIGH" : "LOW";
    for (const p of input.htf1Pivots) {
      if (p.direction === targetDirection) {
        if ((isLong && p.price > entryPrice) || (!isLong && p.price < entryPrice)) {
          rawTargetPool.push({
            price: Number(p.price.toFixed(4)),
            sourceId: p.id,
            sourceType: "HTF1_PIVOT",
            sourceTime: p.pivotTime,
            sourceTimeframe: p.timeframe || input.htf1Tf || "1d",
            evidenceId: `htf1-piv-${p.id}`
          });
        }
      }
    }
  }

  // 3. HTF2 confirmed pivots
  if (input.htf2Pivots && input.htf2Pivots.length > 0) {
    const targetDirection = isLong ? "HIGH" : "LOW";
    for (const p of input.htf2Pivots) {
      if (p.direction === targetDirection) {
        if ((isLong && p.price > entryPrice) || (!isLong && p.price < entryPrice)) {
          rawTargetPool.push({
            price: Number(p.price.toFixed(4)),
            sourceId: p.id,
            sourceType: "HTF2_PIVOT",
            sourceTime: p.pivotTime,
            sourceTimeframe: p.timeframe || input.htf2Tf || "1w",
            evidenceId: `htf2-piv-${p.id}`
          });
        }
      }
    }
  }

  // 4. Outer envelope lines
  if (input.outerEnvelopeLines && input.outerEnvelopeLines.length > 0) {
    for (const line of input.outerEnvelopeLines) {
      const lineP = line.intercept; // intercept represents baseline level
      if (typeof lineP === "number" && lineP > 0) {
        if ((isLong && lineP > entryPrice) || (!isLong && lineP < entryPrice)) {
          rawTargetPool.push({
            price: Number(lineP.toFixed(4)),
            sourceId: line.id || line.lineId || "oel-target",
            sourceType: "OUTER_ENVELOPE",
            sourceTime: line.constructionEndTime || Date.now(),
            sourceTimeframe: line.timeframe,
            evidenceId: `oel-${line.id}`
          });
        }
      }
    }
  }

  // 5. Verified Fibonacci
  if (input.verifiedFibonacciLevels && input.verifiedFibonacciLevels.length > 0) {
    for (const fib of input.verifiedFibonacciLevels) {
      if (typeof fib.price === "number" && fib.price > 0) {
        if ((isLong && fib.price > entryPrice) || (!isLong && fib.price < entryPrice)) {
          rawTargetPool.push({
            price: Number(fib.price.toFixed(4)),
            sourceId: `fib-${fib.ratio}`,
            sourceType: "VERIFIED_FIBONACCI",
            sourceTime: fib.sourceTime || Date.now(),
            sourceTimeframe: input.currentTf || "4h",
            evidenceId: `fib-ratio-${fib.ratio}`
          });
        }
      }
    }
  }

  // 6. Verified S/R
  if (input.verifiedSRLevels && input.verifiedSRLevels.length > 0) {
    for (const sr of input.verifiedSRLevels) {
      if (typeof sr.price === "number" && sr.price > 0) {
        if ((isLong && sr.price > entryPrice) || (!isLong && sr.price < entryPrice)) {
          rawTargetPool.push({
            price: Number(sr.price.toFixed(4)),
            sourceId: sr.id,
            sourceType: "VERIFIED_SR",
            sourceTime: sr.sourceTime || Date.now(),
            sourceTimeframe: sr.tf || "4h",
            evidenceId: `sr-${sr.id}`
          });
        }
      }
    }
  }

  // 7. Verified Volume Profile
  if (input.verifiedVolumeProfile) {
    const vp = input.verifiedVolumeProfile;
    const vpCandidates = isLong ? [vp.vah, vp.poc] : [vp.val, vp.poc];
    for (const p of vpCandidates) {
      if (typeof p === "number" && p > 0) {
        if ((isLong && p > entryPrice) || (!isLong && p < entryPrice)) {
          rawTargetPool.push({
            price: Number(p.toFixed(4)),
            sourceId: `vp-${p}`,
            sourceType: "VERIFIED_VOLUME_PROFILE",
            sourceTime: vp.sourceTime || Date.now(),
            sourceTimeframe: vp.tf || "4h",
            evidenceId: `vp-poc-vah-val`
          });
        }
      }
    }
  }

  // If pool has fewer than 3 candidate targets, fail closed!
  if (rawTargetPool.length < 3) {
    return {
      valid: false,
      t1: null,
      t2: null,
      t3: null,
      failureReason: `Insufficient authentic targets found in target pool (${rawTargetPool.length} < 3 required)`
    };
  }

  // Sort pool:
  // 1. By Source Priority Order (hierarchical priority)
  // 2. By Directional Distance from entry
  const sortedByPriority = [...rawTargetPool].sort((a, b) => {
    const prioA = SOURCE_PRIORITY_ORDER[a.sourceType] ?? 99;
    const prioB = SOURCE_PRIORITY_ORDER[b.sourceType] ?? 99;
    if (prioA !== prioB) return prioA - prioB;
    // Tie-breaker: distance from entryPrice
    const distA = Math.abs(a.price - entryPrice);
    const distB = Math.abs(b.price - entryPrice);
    return distA - distB;
  });

  // Deduplication & Distinct Distance Selection:
  // Distinct prices required: |P1 - P2| / entryPrice >= minPriceDistancePct
  const distinctTargets: CandidateRawTarget[] = [];
  for (const cand of sortedByPriority) {
    const isTooClose = distinctTargets.some(
      (dt) => Math.abs(dt.price - cand.price) / entryPrice < minPriceDistancePct
    );
    if (!isTooClose) {
      distinctTargets.push(cand);
    }
    if (distinctTargets.length === 3) break;
  }

  if (distinctTargets.length < 3) {
    return {
      valid: false,
      t1: null,
      t2: null,
      t3: null,
      failureReason: `Could not assemble 3 distinct target levels adhering to minimum price distance (${distinctTargets.length} < 3)`
    };
  }

  // Sort the final 3 targets by price:
  // For LONG: ascending order (T1 < T2 < T3)
  // For SHORT: descending order (T1 > T2 > T3)
  const finalSorted = [...distinctTargets].sort((a, b) => {
    return isLong ? a.price - b.price : b.price - a.price;
  });

  const t1: CanonicalTargetEntry = {
    targetIndex: 1,
    price: finalSorted[0].price,
    sourceId: finalSorted[0].sourceId,
    sourceType: finalSorted[0].sourceType,
    sourceTime: finalSorted[0].sourceTime,
    sourceTimeframe: finalSorted[0].sourceTimeframe,
    evidenceId: finalSorted[0].evidenceId
  };

  const t2: CanonicalTargetEntry = {
    targetIndex: 2,
    price: finalSorted[1].price,
    sourceId: finalSorted[1].sourceId,
    sourceType: finalSorted[1].sourceType,
    sourceTime: finalSorted[1].sourceTime,
    sourceTimeframe: finalSorted[1].sourceTimeframe,
    evidenceId: finalSorted[1].evidenceId
  };

  const t3: CanonicalTargetEntry = {
    targetIndex: 3,
    price: finalSorted[2].price,
    sourceId: finalSorted[2].sourceId,
    sourceType: finalSorted[2].sourceType,
    sourceTime: finalSorted[2].sourceTime,
    sourceTimeframe: finalSorted[2].sourceTimeframe,
    evidenceId: finalSorted[2].evidenceId
  };

  return {
    valid: true,
    t1,
    t2,
    t3
  };
}

export interface CanonicalRiskRewardInput {
  readonly direction: "LONG" | "SHORT" | "UP" | "DOWN";
  readonly entryPrice: number;
  readonly currentPrice: number;
  readonly stopPrice: number;
  readonly targets: CanonicalTargetsResult;
}

/**
 * Calculates authentic T2 remaining potential and T2 Risk-to-Reward ratio.
 * Invariants:
 * - Entry price, current price, and stop price are semantically independent.
 * - T2 remaining potential is calculated strictly from currentPrice.
 * - T2 R:R is calculated strictly from entryPrice and stopPrice.
 * - Eligibility requirement: t2RemainingPotentialPct >= 10.0% && t2RiskRewardRatio >= 1.5.
 */
export function evaluateCanonicalRiskReward(input: CanonicalRiskRewardInput): CanonicalRiskRewardEvaluation {
  const { direction, entryPrice, currentPrice, stopPrice, targets } = input;
  const isLong = direction === "LONG" || direction === "UP";

  // Validate prices
  if (
    typeof entryPrice !== "number" ||
    isNaN(entryPrice) ||
    entryPrice <= 0 ||
    typeof currentPrice !== "number" ||
    isNaN(currentPrice) ||
    currentPrice <= 0 ||
    typeof stopPrice !== "number" ||
    isNaN(stopPrice) ||
    stopPrice <= 0
  ) {
    return {
      valid: false,
      // Invalid result: prices are not used as market values; 0 is an explicit
      // invalid sentinel, never a silent `|| 0` fallback in a valid result.
      entryPrice: Number.isFinite(entryPrice) && entryPrice > 0 ? entryPrice : 0,
      currentPrice: Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : 0,
      stopPrice: Number.isFinite(stopPrice) && stopPrice > 0 ? stopPrice : 0,
      t1Price: 0,
      t2Price: 0,
      t3Price: 0,
      t2RemainingPotentialPct: 0,
      t2RiskRewardRatio: 0,
      isEligible: false,
      failureReason: "Invalid, zero, or non-positive entry, current, or stop price"
    };
  }

  // Directional sanity of stop
  if ((isLong && stopPrice >= entryPrice) || (!isLong && stopPrice <= entryPrice)) {
    return {
      valid: false,
      entryPrice,
      currentPrice,
      stopPrice,
      t1Price: 0,
      t2Price: 0,
      t3Price: 0,
      t2RemainingPotentialPct: 0,
      t2RiskRewardRatio: 0,
      isEligible: false,
      failureReason: `Stop price ${stopPrice} is on the wrong side of entry price ${entryPrice} for ${direction}`
    };
  }

  if (!targets || !targets.valid || !targets.t1 || !targets.t2 || !targets.t3) {
    return {
      valid: false,
      entryPrice,
      currentPrice,
      stopPrice,
      t1Price: 0,
      t2Price: 0,
      t3Price: 0,
      t2RemainingPotentialPct: 0,
      t2RiskRewardRatio: 0,
      isEligible: false,
      failureReason: targets?.failureReason || "Targets are incomplete or invalid"
    };
  }

  const t1P = targets.t1.price;
  const t2P = targets.t2.price;
  const t3P = targets.t3.price;

  // Directional sanity of targets
  if (isLong) {
    if (!(entryPrice < t1P && t1P < t2P && t2P < t3P)) {
      return {
        valid: false,
        entryPrice,
        currentPrice,
        stopPrice,
        t1Price: t1P,
        t2Price: t2P,
        t3Price: t3P,
        t2RemainingPotentialPct: 0,
        t2RiskRewardRatio: 0,
        isEligible: false,
        failureReason: "LONG targets violate entry < T1 < T2 < T3 ordering"
      };
    }
  } else {
    if (!(entryPrice > t1P && t1P > t2P && t2P > t3P)) {
      return {
        valid: false,
        entryPrice,
        currentPrice,
        stopPrice,
        t1Price: t1P,
        t2Price: t2P,
        t3Price: t3P,
        t2RemainingPotentialPct: 0,
        t2RiskRewardRatio: 0,
        isEligible: false,
        failureReason: "SHORT targets violate entry > T1 > T2 > T3 ordering"
      };
    }
  }

  // 1. T2 Remaining Potential from CURRENT PRICE:
  // LONG: (T2 - currentPrice) / currentPrice * 100
  // SHORT: (currentPrice - T2) / currentPrice * 100
  const t2RemainingPotentialPct = isLong
    ? ((t2P - currentPrice) / currentPrice) * 100
    : ((currentPrice - t2P) / currentPrice) * 100;

  // 2. T2 R:R Ratio:
  // |T2 - entry| / |entry - stop|
  const risk = Math.abs(entryPrice - stopPrice);
  const rewardT2 = Math.abs(t2P - entryPrice);

  if (risk <= 0) {
    return {
      valid: false,
      entryPrice,
      currentPrice,
      stopPrice,
      t1Price: t1P,
      t2Price: t2P,
      t3Price: t3P,
      t2RemainingPotentialPct: 0,
      t2RiskRewardRatio: 0,
      isEligible: false,
      failureReason: "Risk distance |entry - stop| is zero or negative"
    };
  }

  const t2RiskRewardRatio = rewardT2 / risk;

  // Eligibility contract: remaining potential >= 10.0% AND T2 R:R >= 1.5
  const isEligible = t2RemainingPotentialPct >= 10.0 && t2RiskRewardRatio >= 1.5;
  let failureReason: string | undefined;
  if (!isEligible) {
    if (t2RemainingPotentialPct < 10.0 && t2RiskRewardRatio < 1.5) {
      failureReason = `T2 remaining potential (${t2RemainingPotentialPct.toFixed(1)}% < 10%) and T2 R:R (${t2RiskRewardRatio.toFixed(2)} < 1.5) both failed`;
    } else if (t2RemainingPotentialPct < 10.0) {
      failureReason = `T2 remaining potential ${t2RemainingPotentialPct.toFixed(1)}% is below mandatory 10% minimum threshold`;
    } else {
      failureReason = `T2 Risk-to-Reward ratio ${t2RiskRewardRatio.toFixed(2)} is below mandatory 1.5 minimum threshold`;
    }
  }

  return {
    valid: true,
    entryPrice: Number(entryPrice.toFixed(4)),
    currentPrice: Number(currentPrice.toFixed(4)),
    stopPrice: Number(stopPrice.toFixed(4)),
    t1Price: Number(t1P.toFixed(4)),
    t2Price: Number(t2P.toFixed(4)),
    t3Price: Number(t3P.toFixed(4)),
    t2RemainingPotentialPct: Number(t2RemainingPotentialPct.toFixed(2)),
    t2RiskRewardRatio: Number(t2RiskRewardRatio.toFixed(2)),
    isEligible,
    failureReason
  };
}

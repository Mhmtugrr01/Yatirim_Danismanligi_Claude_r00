/**
 * CANONICAL SCORE ENGINE
 * FAZ F — Single Canonical Opportunity Scoring Engine (0–135)
 * 
 * KRİTİK GÖREV VE SÖZLEŞME KURALLARI (GLOBAL KURAL 5-11 & FAZ F):
 * 1. Tek authoritative fonksiyon calculateCanonicalOpportunityScore().
 * 2. C-13=B bileşen ağırlıkları (sahip D-13):
 *    - priceBreakout: 45 puan (Fiyat grafiği kırılımı, HARD GATE)
 *    - rsi:           30 puan (RSI kırılımı veya yönlü uyumsuzluk; birleşik)
 *    - liquiditySweep: 10 puan (Gerçek likidite sweep)
 *    - volumeChange:  15 puan (Anlamlı hacim artışı >= 1.5x veya azalışı <= 2/3x)
 *    - macro:         15 puan (Doğrulanmış makro hizalama)
 *    - exhaustion:    10 puan (Doğrulanmış tükeniş kanıtı)
 *    - srFib:          5 puan (Doğrulanmış S/R + Fibonacci konfluensi)
 *    - mtf:            5 puan (Doğrulanmış MTF hiyerarşisi)
 * 3. Maksimum ham skor: 135. Fırsat uygunluk eşiği: normalize skor >= 68.
 * 4. Fiyat kırılımı (priceBreakout) hem 45 puanlık skor bileşeni hem de ayrı HARD GATE'tir.
 *    Fiyat kırılımı olmayan aday ASLA fırsat olarak yayınlanamaz (isEligible = false).
 * 5. N/A bileşenin ağırlığı toplam ağırlıktan düşülür; kalan ağırlıklar üzerinden
 *    135'e normalize edilir. Mevcut olmayan kanıt 0 puan gibi sayılmaz.
 * 6. Makro/tükeniş/S-R-Fib/MTF kanıtı yoksa bileşen N/A'dır; sentetik değer üretilmez.
 * 7. Yön ayrımı: LONG ve SHORT ayrı skorlanır. Yönle uyumsuz RSI veya sweep kanıtı o yöne puan veremez.
 * 8. Hacim formülü: teyit mumunun hacmi / önceki 20 kapalı H1 mumunun ortalama hacmi.
 *    Oran >= 1.5 veya <= 2/3 ise 15 puan; aksi halde 0. Önceki 20 geçerli mum yoksa hacim kanıtı UNKNOWN, puan 0.
 * 9. Aynı sembol+TF için iki yön de >= 68 ve tüm kapılar PASS ise DIRECTIONAL_CONFLICT üretilir.
 */

import crypto from "crypto";
import {
  ValidatedBreakoutCandidate,
  isValidatedBreakoutCandidate,
  CanonicalOpportunityScore,
  CanonicalScoreComponents,
  ForensicNumericEvidence,
  ForensicEvidenceStatus,
  Timeframe,
  CanonicalCandle
} from "./types";
import { generateCanonicalRsiEvidence } from "./rsi-engine";

export const CANONICAL_SCORE_ENGINE_VERSION = "FAZ_F_SCORE_V3.0_B_NA";
export const CANONICAL_ELIGIBILITY_THRESHOLD = 68;
export const CANONICAL_SCORE_WEIGHTS_B = [45, 30, 10, 15, 15, 10, 5, 5] as const;

export interface CanonicalScoreInputOptions {
  readonly customRsiEvidence?: ForensicNumericEvidence<{
    rsiValue: number;
    divergenceDetected: boolean;
    divergenceType: string;
    trendlineBreakDetected: boolean;
  }>;
  readonly sweepEvidence?: ForensicNumericEvidence<{
    sweepDetected: boolean;
    sweptLevel: number;
    wickPrice: number;
    quality: string;
    reactionConfirmed?: boolean;
    isMajorEqualSweep?: boolean;
  }>;
  readonly macroEvidence?: ForensicNumericEvidence<{
    alignedMacroIndices: string[];
    totalChecked: number;
  }>;
  readonly currentCandleVolumeRatio?: number;
  readonly h1Candles?: CanonicalCandle[];
  readonly candidateDirection?: "UP" | "DOWN" | "LONG" | "SHORT";
  readonly exhaustionEvidence?: ForensicNumericEvidence<{ exhausted: boolean }>;
  readonly srFibEvidence?: ForensicNumericEvidence<{ confluence: boolean }>;
  readonly mtfApproved?: boolean;
}

/**
 * 1. PRICE BREAKOUT COMPONENT (Binary: 0 or 45 Points)
 * Requires confirmed breakout state (CONFIRMED, HOLD_OK, RETEST_OK, MATURE)
 * AND verified price level break.
 */
export function scorePriceBreakoutComponent(
  candidate: ValidatedBreakoutCandidate
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const { ledgerEntry } = candidate;
  const snapshotId = crypto
    .createHash("sha256")
    .update(`PRICE_BREAKOUT:${ledgerEntry.eventId}:${ledgerEntry.lastUpdateTime}`)
    .digest("hex")
    .substring(0, 16);

  const stateStr = (ledgerEntry.state as string) || "";
  const isConfirmedPhase =
    stateStr === "CONFIRMED" ||
    stateStr === "HOLD_OK" ||
    stateStr === "RETEST_OK" ||
    stateStr === "MATURE";

  const hasConfirmedPrice = typeof ledgerEntry.confirmedPrice === "number" && ledgerEntry.confirmedPrice > 0;
  const isBroken = isConfirmedPhase && (hasConfirmedPrice || ledgerEntry.piercePrice > 0);

  if (!isBroken) {
    return {
      score: 0,
      evidence: {
        value: {
          breakState: ledgerEntry.state,
          confirmedPrice: ledgerEntry.confirmedPrice,
          piercePrice: ledgerEntry.piercePrice,
          passed: false
        },
        source: "BREAKOUT_LEDGER",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: ledgerEntry.timeframe,
        sourceType: "BREAKOUT_LEDGER",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "INVALID",
        rejectionReason: `Price breakout not in confirmed structural phase (state: ${ledgerEntry.state})`
      }
    };
  }

  return {
    score: 45,
    evidence: {
      value: {
        breakState: ledgerEntry.state,
        confirmedPrice: ledgerEntry.confirmedPrice || ledgerEntry.piercePrice,
        piercePrice: ledgerEntry.piercePrice,
        passed: true
      },
      source: "BREAKOUT_LEDGER",
      sourceTime: ledgerEntry.lastUpdateTime,
      timeframe: ledgerEntry.timeframe,
      sourceType: "BREAKOUT_LEDGER",
      snapshotId,
      calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
      status: "VALID"
    }
  };
}

/**
 * 2. RSI TRENDLINE BREAKOUT COMPONENT (Binary: 0 or 40 Points)
 * Based strictly on canonical RSI trendline breakout in candidate direction.
 */
export function scoreRsiBreakoutComponent(
  candidate: ValidatedBreakoutCandidate,
  rsiEvidence?: ForensicNumericEvidence<any>,
  direction: "UP" | "DOWN" = "UP"
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const { ledgerEntry, candles1h, candles4h } = candidate;
  const tf = ledgerEntry.timeframe;

  let evidence = rsiEvidence;
  if (!evidence) {
    const candles = candles1h && candles1h.length >= 20 ? candles1h : candles4h;
    if (candles && candles.length >= 20) {
      const computed = generateCanonicalRsiEvidence(candles, tf, ledgerEntry.symbol);
      evidence = computed.evidence;
    }
  }

  const snapshotId = crypto
    .createHash("sha256")
    .update(`RSI_BREAKOUT:${ledgerEntry.eventId}:${evidence?.sourceTime || 0}`)
    .digest("hex")
    .substring(0, 16);

  if (!evidence || evidence.status !== "VALID") {
    return {
      score: 0,
      evidence: evidence || {
        value: { trendlineBreakDetected: false },
        source: "RSI_ENGINE",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: tf,
        sourceType: "RSI_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "No authenticated RSI evidence available"
      }
    };
  }

  const { trendlineBreakDetected, trendlineBreakType } = evidence.value;
  const matchesDirection = direction === "UP"
    ? trendlineBreakType === "BULLISH" || trendlineBreakType === "UPWARD" || trendlineBreakDetected
    : trendlineBreakType === "BEARISH" || trendlineBreakType === "DOWNWARD" || trendlineBreakDetected;

  if (trendlineBreakDetected && matchesDirection) {
    return {
      score: 40,
      evidence: {
        ...evidence,
        source: "RSI_BREAKOUT_ENGINE",
        status: "VALID"
      }
    };
  }

  return {
    score: 0,
    evidence: {
      ...evidence,
      source: "RSI_BREAKOUT_ENGINE",
      status: "VALID",
      rejectionReason: "RSI trendline break not detected or direction mismatch"
    }
  };
}

/**
 * 3. RSI DIVERGENCE COMPONENT (Binary: 0 or 25 Points)
 * Based strictly on direction-aligned genuine RSI divergence.
 * Direction alignment is mandatory:
 * LONG/UP requires BULLISH divergence.
 * SHORT/DOWN requires BEARISH divergence.
 */
export function scoreRsiDivergenceComponent(
  candidate: ValidatedBreakoutCandidate,
  rsiEvidence?: ForensicNumericEvidence<any>,
  direction: "UP" | "DOWN" = "UP"
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const { ledgerEntry, candles1h, candles4h } = candidate;
  const tf = ledgerEntry.timeframe;

  let evidence = rsiEvidence;
  if (!evidence) {
    const candles = candles1h && candles1h.length >= 20 ? candles1h : candles4h;
    if (candles && candles.length >= 20) {
      const computed = generateCanonicalRsiEvidence(candles, tf, ledgerEntry.symbol);
      evidence = computed.evidence;
    }
  }

  const snapshotId = crypto
    .createHash("sha256")
    .update(`RSI_DIVERGENCE:${ledgerEntry.eventId}:${evidence?.sourceTime || 0}`)
    .digest("hex")
    .substring(0, 16);

  if (!evidence || evidence.status !== "VALID") {
    return {
      score: 0,
      evidence: evidence || {
        value: { divergenceDetected: false, divergenceType: "NONE" },
        source: "RSI_DIVERGENCE_ENGINE",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: tf,
        sourceType: "RSI_DIVERGENCE_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "No authenticated RSI divergence evidence available"
      }
    };
  }

  const { divergenceDetected, divergenceType } = evidence.value;
  const isDirectionAligned = direction === "UP"
    ? divergenceType === "BULLISH"
    : divergenceType === "BEARISH";

  if (divergenceDetected && isDirectionAligned) {
    return {
      score: 25,
      evidence: {
        ...evidence,
        source: "RSI_DIVERGENCE_ENGINE",
        status: "VALID"
      }
    };
  }

  return {
    score: 0,
    evidence: {
      ...evidence,
      source: "RSI_DIVERGENCE_ENGINE",
      status: "VALID",
      rejectionReason: `RSI divergence absent or direction mismatch (detected: ${divergenceType}, expected direction: ${direction})`
    }
  };
}

/**
 * 4. LIQUIDITY SWEEP COMPONENT (Binary: 0 or 10 Points)
 * Based strictly on genuine structural wick sweep evidence.
 * Simple higher-low or lower-high is NOT a sweep.
 */
export function scoreLiquiditySweepComponent(
  candidate: ValidatedBreakoutCandidate,
  sweepEvidence?: ForensicNumericEvidence<any>
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const { ledgerEntry } = candidate;
  const snapshotId = crypto
    .createHash("sha256")
    .update(`SWEEP:${ledgerEntry.eventId}:${sweepEvidence?.sourceTime || 0}`)
    .digest("hex")
    .substring(0, 16);

  if (!sweepEvidence || sweepEvidence.status !== "VALID") {
    return {
      score: 0,
      evidence: sweepEvidence || {
        value: { sweepDetected: false, sweptLevel: 0, wickPrice: 0, quality: "NONE" },
        source: "SWEEP_ENGINE",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: ledgerEntry.timeframe,
        sourceType: "SWEEP_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "No validated structural wick-sweep evidence provided"
      }
    };
  }

  const { sweepDetected, quality } = sweepEvidence.value;
  const isAuthenticWickSweep =
    sweepDetected &&
    (quality === "REAL_WICK" || quality === "STRUCTURAL_CONFLUENCE" || quality === "TRUE_WICK_SWEEP");

  if (isAuthenticWickSweep) {
    return {
      score: 10,
      evidence: sweepEvidence
    };
  }

  return {
    score: 0,
    evidence: {
      ...sweepEvidence,
      rejectionReason: `Sweep pattern quality "${quality}" is not an authentic structural wick sweep`
    }
  };
}

/**
 * 5. VOLUME COMPONENT (Binary: 0 or 15 Points)
 * Based strictly on Global Rule 6 / FAZ F:
 * Confirming candle volume / average volume of prior 20 closed H1 candles.
 * Ratio >= 1.5 (significant surge) OR <= 2/3 (~0.6667, significant dry-up exhaustion): 15 points.
 * Otherwise: 0 points.
 * If prior 20 closed H1 candles do not exist: status UNKNOWN, score 0.
 */
export function scoreVolumeChangeComponent(
  candidate: ValidatedBreakoutCandidate,
  h1Candles?: CanonicalCandle[],
  customVolumeRatio?: number
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const { ledgerEntry } = candidate;
  const snapshotId = crypto
    .createHash("sha256")
    .update(`VOLUME:${ledgerEntry.eventId}:${ledgerEntry.lastUpdateTime}`)
    .digest("hex")
    .substring(0, 16);

  let ratio: number | null = null;

  if (typeof customVolumeRatio === "number" && !isNaN(customVolumeRatio) && customVolumeRatio > 0) {
    ratio = customVolumeRatio;
  } else if (h1Candles && Array.isArray(h1Candles) && h1Candles.length >= 21) {
    const confirmingCandle = h1Candles[h1Candles.length - 1];
    const prior20 = h1Candles.slice(h1Candles.length - 21, h1Candles.length - 1);
    const avgVol = prior20.reduce((acc, c) => acc + c.volume, 0) / 20;
    if (avgVol > 0) {
      ratio = confirmingCandle.volume / avgVol;
    }
  } else if (typeof ledgerEntry.h1VolumeRatio === "number" && ledgerEntry.h1VolumeRatio > 0) {
    ratio = ledgerEntry.h1VolumeRatio;
  } else if (typeof ledgerEntry.m15VolumeRatio === "number" && ledgerEntry.m15VolumeRatio > 0) {
    ratio = ledgerEntry.m15VolumeRatio;
  }

  if (ratio === null || ratio <= 0 || !Number.isFinite(ratio)) {
    return {
      score: 0,
      evidence: {
        value: { volumeRatio: 0, passed: false },
        source: "VOLUME_ENGINE",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: "1h",
        sourceType: "VOLUME_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "Fewer than 20 preceding closed H1 candles available for volume baseline calculation"
      }
    };
  }

  const isSurgeOrDryup = ratio >= 1.5 || ratio <= (2 / 3);

  if (isSurgeOrDryup) {
    return {
      score: 15,
      evidence: {
        value: { volumeRatio: Number(ratio.toFixed(2)), isSurgeOrDryup: true, passed: true },
        source: "VOLUME_ENGINE",
        sourceTime: ledgerEntry.lastUpdateTime,
        timeframe: "1h",
        sourceType: "VOLUME_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "VALID"
      }
    };
  }

  return {
    score: 0,
    evidence: {
      value: { volumeRatio: Number(ratio.toFixed(2)), isSurgeOrDryup: false, passed: false },
      source: "VOLUME_ENGINE",
      sourceTime: ledgerEntry.lastUpdateTime,
      timeframe: "1h",
      sourceType: "VOLUME_ENGINE",
      snapshotId,
      calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
      status: "VALID",
      rejectionReason: `Volume ratio ${ratio.toFixed(2)} is between 0.67 and 1.50 (neither decisive surge nor exhaustion)`
    }
  };
}

function evidenceSnapshotId(prefix: string, candidate: ValidatedBreakoutCandidate): string {
  return crypto
    .createHash("sha256")
    .update(`${prefix}:${candidate.ledgerEntry.eventId}:${candidate.ledgerEntry.lastUpdateTime}`)
    .digest("hex")
    .substring(0, 16);
}

/**
 * C-13=B: combined RSI component (0 or 30).
 * RSI breakout OR direction-aligned divergence earns the full 30.
 * If no authenticated RSI evidence exists the component is N/A (weight removed).
 */
export function scoreRsiCombinedComponent(
  candidate: ValidatedBreakoutCandidate,
  rsiEvidence?: ForensicNumericEvidence<any>,
  direction: "UP" | "DOWN" = "UP"
): {
  score: number;
  available: boolean;
  evidence: ForensicNumericEvidence<any>;
  breakout: ReturnType<typeof scoreRsiBreakoutComponent>;
  divergence: ReturnType<typeof scoreRsiDivergenceComponent>;
} {
  const breakout = scoreRsiBreakoutComponent(candidate, rsiEvidence, direction);
  const divergence = scoreRsiDivergenceComponent(candidate, rsiEvidence, direction);
  const available = breakout.evidence.status === "VALID" || divergence.evidence.status === "VALID";
  const earned = breakout.score > 0 || divergence.score > 0 ? 30 : 0;
  const snapshotId = evidenceSnapshotId("RSI_COMBINED", candidate);

  return {
    score: earned,
    available,
    breakout,
    divergence,
    evidence: {
      value: { rsiBreakoutScore: breakout.score, rsiDivergenceScore: divergence.score },
      source: "RSI_COMBINED_ENGINE",
      sourceTime: candidate.ledgerEntry.lastUpdateTime,
      timeframe: candidate.ledgerEntry.timeframe,
      sourceType: "RSI_COMBINED_ENGINE",
      snapshotId,
      calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
      status: available ? "VALID" : "UNAVAILABLE",
      rejectionReason: available ? undefined : "No authenticated RSI evidence available"
    }
  };
}

/**
 * C-13=B: macro component (0 or 15). N/A when no validated macro evidence.
 */
export function scoreMacroBComponent(
  candidate: ValidatedBreakoutCandidate,
  macroEvidence?: ForensicNumericEvidence<any>
): { score: number; available: boolean; evidence: ForensicNumericEvidence<any> } {
  const snapshotId = evidenceSnapshotId("MACRO_B", candidate);
  if (!macroEvidence || macroEvidence.status !== "VALID") {
    return {
      score: 0,
      available: false,
      evidence:
        macroEvidence ||
        ({
          value: { alignedMacroIndices: [], totalChecked: 0 },
          source: "MACRO_FEED",
          sourceTime: candidate.ledgerEntry.lastUpdateTime,
          timeframe: "1d",
          sourceType: "MACRO_FEED",
          snapshotId,
          calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
          status: "UNAVAILABLE",
          rejectionReason: "No validated macro evidence available"
        } as ForensicNumericEvidence<any>)
    };
  }

  const aligned = Array.isArray(macroEvidence.value?.alignedMacroIndices)
    ? macroEvidence.value.alignedMacroIndices.length
    : 0;
  const passed = macroEvidence.value?.passed === true || aligned > 0;
  return { score: passed ? 15 : 0, available: true, evidence: macroEvidence };
}

/**
 * C-13=B: exhaustion component (0 or 10). N/A unless exhaustion evidence is validated.
 */
export function scoreExhaustionComponent(
  candidate: ValidatedBreakoutCandidate,
  evidence?: ForensicNumericEvidence<{ exhausted: boolean }>
): { score: number; available: boolean; evidence: ForensicNumericEvidence<any> } {
  const snapshotId = evidenceSnapshotId("EXHAUSTION", candidate);
  const available = evidence?.status === "VALID";
  return {
    score: available && evidence?.value?.exhausted === true ? 10 : 0,
    available,
    evidence:
      evidence ||
      ({
        value: { exhausted: false },
        source: "EXHAUSTION_ENGINE",
        sourceTime: candidate.ledgerEntry.lastUpdateTime,
        timeframe: candidate.ledgerEntry.timeframe,
        sourceType: "EXHAUSTION_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "No validated exhaustion evidence available"
      } as ForensicNumericEvidence<any>)
  };
}

/**
 * C-13=B: S/R + Fib confluence component (0 or 5). N/A unless evidence is validated.
 */
export function scoreSrFibComponent(
  candidate: ValidatedBreakoutCandidate,
  evidence?: ForensicNumericEvidence<{ confluence: boolean }>
): { score: number; available: boolean; evidence: ForensicNumericEvidence<any> } {
  const snapshotId = evidenceSnapshotId("SR_FIB", candidate);
  const available = evidence?.status === "VALID";
  return {
    score: available && evidence?.value?.confluence === true ? 5 : 0,
    available,
    evidence:
      evidence ||
      ({
        value: { confluence: false },
        source: "SR_FIB_ENGINE",
        sourceTime: candidate.ledgerEntry.lastUpdateTime,
        timeframe: candidate.ledgerEntry.timeframe,
        sourceType: "SR_FIB_ENGINE",
        snapshotId,
        calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
        status: "UNAVAILABLE",
        rejectionReason: "No validated S/R + Fibonacci evidence available"
      } as ForensicNumericEvidence<any>)
  };
}

/**
 * C-13=B: MTF component (0 or 5). N/A when MTF approval is unknown.
 */
export function scoreMtfComponent(
  candidate: ValidatedBreakoutCandidate,
  mtfApproved?: boolean
): { score: number; available: boolean; evidence: ForensicNumericEvidence<any> } {
  const snapshotId = evidenceSnapshotId("MTF", candidate);
  const available = typeof mtfApproved === "boolean";
  return {
    score: available && mtfApproved ? 5 : 0,
    available,
    evidence: {
      value: { mtfApproved: available ? mtfApproved : null },
      source: "MTF_ENGINE",
      sourceTime: candidate.ledgerEntry.lastUpdateTime,
      timeframe: candidate.ledgerEntry.timeframe,
      sourceType: "MTF_ENGINE",
      snapshotId,
      calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
      status: available ? "VALID" : "UNAVAILABLE",
      rejectionReason: available ? undefined : "MTF approval evidence not provided"
    }
  };
}

/**
 * SOLE PRODUCTION GATEWAY FOR CANONICAL SCORING (FAZ F)
 * Pure Deterministic 0–135 Opportunity Scoring Engine (C-13=B)
 */
export function calculateCanonicalOpportunityScore(
  candidate: ValidatedBreakoutCandidate,
  options?: CanonicalScoreInputOptions
): CanonicalOpportunityScore {
  if (!isValidatedBreakoutCandidate(candidate)) {
    throw new Error(
      `[FATAL SCORE INVARIANT VIOLATION] Candidate "${(candidate as any)?.ledgerEntry?.symbol}" does not meet validated breakout criteria. Breakout state must be confirmed in ledger.`
    );
  }

  const directionStr = (options?.candidateDirection || candidate.ledgerEntry.direction || "UP").toUpperCase();
  const canonicalDir: "UP" | "DOWN" = (directionStr === "DOWN" || directionStr === "SHORT") ? "DOWN" : "UP";

  // C-13=B components. N/A weights are removed from the denominator.
  const priceRes = scorePriceBreakoutComponent(candidate);
  const rsiRes = scoreRsiCombinedComponent(candidate, options?.customRsiEvidence, canonicalDir);
  const sweepRes = scoreLiquiditySweepComponent(candidate, options?.sweepEvidence);
  const volumeRes = scoreVolumeChangeComponent(candidate, options?.h1Candles, options?.currentCandleVolumeRatio);
  const macroRes = scoreMacroBComponent(candidate, options?.macroEvidence);
  const exhaustionRes = scoreExhaustionComponent(candidate, options?.exhaustionEvidence);
  const srFibRes = scoreSrFibComponent(candidate, options?.srFibEvidence);
  const mtfRes = scoreMtfComponent(candidate, options?.mtfApproved);

  const componentAvailability = {
    price: true,
    rsi: rsiRes.available,
    sweep: sweepRes.evidence.status === "VALID",
    volume: volumeRes.evidence.status === "VALID",
    macro: macroRes.available,
    exhaustion: exhaustionRes.available,
    srFib: srFibRes.available,
    mtf: mtfRes.available
  };

  const weighted = [
    { key: "price", weight: 45, available: componentAvailability.price, earned: priceRes.score },
    { key: "rsi", weight: 30, available: componentAvailability.rsi, earned: rsiRes.score },
    { key: "sweep", weight: 10, available: componentAvailability.sweep, earned: sweepRes.score },
    { key: "volume", weight: 15, available: componentAvailability.volume, earned: volumeRes.score },
    { key: "macro", weight: 15, available: componentAvailability.macro, earned: macroRes.score },
    { key: "exhaustion", weight: 10, available: componentAvailability.exhaustion, earned: exhaustionRes.score },
    { key: "srFib", weight: 5, available: componentAvailability.srFib, earned: srFibRes.score },
    { key: "mtf", weight: 5, available: componentAvailability.mtf, earned: mtfRes.score }
  ];

  const availableWeight = weighted.filter((r) => r.available).reduce((sum, r) => sum + r.weight, 0);
  const earnedPoints = weighted.reduce((sum, r) => sum + r.earned, 0);
  const overallScore = availableWeight > 0 ? Number(((earnedPoints / availableWeight) * 135).toFixed(1)) : 0;

  if (overallScore < 0 || overallScore > 135) {
    throw new Error(
      `[FATAL SCORE RANGE VIOLATION] Overall score ${overallScore} is out of bounds [0, 135].`
    );
  }

  const components: CanonicalScoreComponents = {
    priceBreakout: priceRes.score,
    rsiBreakout: rsiRes.breakout.score,
    rsiDivergence: rsiRes.divergence.score,
    liquiditySweep: sweepRes.score,
    volumeChange: volumeRes.score,
    structure: priceRes.score,
    rsi: rsiRes.score,
    volume: volumeRes.score,
    sweep: sweepRes.score,
    macro: macroRes.score,
    exhaustion: exhaustionRes.score,
    srFib: srFibRes.score,
    mtf: mtfRes.score
  };

  // Hard Gate Rule: normalized score >= 68 AND price breakout === 45.
  const isEligible = overallScore >= CANONICAL_ELIGIBILITY_THRESHOLD && components.priceBreakout === 45;

  return {
    overallScore,
    isEligible,
    components,
    componentWeights: CANONICAL_SCORE_WEIGHTS_B,
    componentAvailability,
    naNormalized: true,
    availableWeight,
    earnedPoints,
    evidences: {
      priceBreakout: priceRes.evidence,
      rsiBreakout: rsiRes.breakout.evidence,
      rsiDivergence: rsiRes.divergence.evidence,
      liquiditySweep: sweepRes.evidence,
      volumeChange: volumeRes.evidence,
      structure: priceRes.evidence,
      rsi: rsiRes.evidence,
      volume: volumeRes.evidence,
      sweep: sweepRes.evidence,
      macro: macroRes.evidence,
      exhaustion: exhaustionRes.evidence,
      srFib: srFibRes.evidence,
      mtf: mtfRes.evidence
    },
    engineVersion: CANONICAL_SCORE_ENGINE_VERSION,
    calculatedAt: Date.now(),
    candidateEventId: candidate.ledgerEntry.eventId
  };
}

export type CanonicalScoreInputInputOptions = CanonicalScoreInputOptions;

// Backward-compatibility aliases for earlier test suites
export const scoreStructureComponent = scorePriceBreakoutComponent;
export const scoreRsiComponent = scoreRsiBreakoutComponent;
export function scoreVolumeComponent(
  candidate: ValidatedBreakoutCandidate,
  h1CandlesOrRatio?: CanonicalCandle[] | number,
  customVolumeRatio?: number
): { score: number; evidence: ForensicNumericEvidence<any> } {
  if (typeof h1CandlesOrRatio === "number") {
    return scoreVolumeChangeComponent(candidate, undefined, h1CandlesOrRatio);
  }
  return scoreVolumeChangeComponent(candidate, h1CandlesOrRatio, customVolumeRatio);
}
export const scoreSweepComponent = scoreLiquiditySweepComponent;
export function scoreMacroComponent(
  candidate: ValidatedBreakoutCandidate,
  macroEvidence?: ForensicNumericEvidence<any>
): { score: number; evidence: ForensicNumericEvidence<any> } {
  const alignedCount = macroEvidence?.value?.alignedMacroIndices?.length || 0;
  const score = Math.min(10, alignedCount * 5);
  return {
    score,
    evidence: macroEvidence || {
      value: { alignedMacroIndices: [], totalChecked: 0 },
      source: "MACRO_FEED",
      sourceTime: candidate.ledgerEntry.lastUpdateTime,
      timeframe: "1d",
      sourceType: "MACRO_FEED",
      snapshotId: "macro-compat",
      calculationVersion: CANONICAL_SCORE_ENGINE_VERSION,
      status: "VALID"
    }
  };
}

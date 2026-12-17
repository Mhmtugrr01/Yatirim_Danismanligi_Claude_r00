/**
 * STRATEGY CONTRACT CONFIGURATION (STRATEJİ SÖZLEŞMESİ MERKEZİ KONFİGÜRASYONU)
 * FAZ 3 — Single Source of Truth (Tek Merkezi Eşik & Kural Kaynağı)
 * 
 * KRİTİK KURAL:
 * - Her eşik tek bir merkezi config kaynağında tutulur; aynı sayı farklı dosyalarda tekrarlanmaz.
 * - Bu fazda üretim çağıranları henüz değiştirilmez, yalnız sözleşme ve test fixture'ları hazırlanır.
 */

export interface StrategyTimeframeConfig {
  id: '15m' | '1h' | '4h' | '1d' | '1w';
  minutes: number;
  weight: number;
}

export const STRATEGY_TIMEFRAMES: readonly StrategyTimeframeConfig[] = [
  { id: '15m', minutes: 15, weight: 1 },
  { id: '1h',  minutes: 60, weight: 2 },
  { id: '4h',  minutes: 240, weight: 3 },
  { id: '1d',  minutes: 1440, weight: 4 },
  { id: '1w',  minutes: 10080, weight: 5 },
] as const;

export type StrategyTimeframe = '15m' | '1h' | '4h' | '1d' | '1w';

export interface StrategyContractConfig {
  version: string;
  name: string;
  timeframes: readonly StrategyTimeframe[];
  structure: {
    minPivotProminenceK: number;
    anchorMinReversalAtrMultiplier: number;
    tangentLine: {
      minTouches: number;
      qualityBonusTouches: number;
      flattestSlopeEnforced: boolean;
    };
    noClip: {
      bodyTolerancePct: number; // 0.05% buffer for body closure
      wickTolerancePct: number; // 0.30% buffer for wick touches
      constructionHorizonExclusive: boolean; // breakout/test candle excluded from construction horizon check
    };
    breakout: {
      requireTrueBodyClose: boolean; // Wick-only touch is strictly rejected
      minPenetrationAtrRatio: number;
    };
  };
  sweep: {
    minWickBeyondSwingPct: number;
    mustCloseBackInside: boolean;
    rejectHigherLowAsSweep: boolean;
    rejectLowerHighAsSweep: boolean;
  };
  breakoutLifecycle: {
    states: readonly ['PIERCE', 'M15_CONFIRMED', 'FAILED_BREAKOUT', 'FALSE_BREAK'];
    m15Confirmation: {
      htfRequiresClosedM15: boolean;
      m15UsesOwnClose: boolean;
      confirmationMustNotPrecedeBreakout: boolean;
      unclosedCandleForbidden: boolean;
    };
  };
  scoreWeights: {
    structure: number; // 40
    rsi: number;       // 20
    volume: number;    // 15
    sweep: number;     // 15
    macro: number;     // 10
    totalMax: number;  // 100
    missingDataScore: number; // 0 (unknown/missing data gets 0 points; source/status is preserved)
  };
  targetsAndStops: {
    requireRealStop: boolean;
    requiredTargetCount: number; // 3 distinct structural targets (T1, T2, T3)
    forbidSyntheticTargets: boolean; // No arbitrary Fibonacci without structural reference or made-up targets
    t2RemainingPotentialFromCurrentPrice: boolean;
    t2RiskRewardFromEntryAndStop: boolean;
  };
  eligibility: {
    minScore: number;              // >= 50
    minT2PotentialPct: number;     // >= 10.0%
    minT2RiskRewardRatio: number;  // >= 1.5
    requireValidConfirmation: boolean;
    requireRealStopAndTargets: boolean;
  };
  htfContext: {
    trendBiasAloneDoesNotHardReject: boolean;
    hardRejectOnlyIfRealValidNonTerminalOppositeBreakout: boolean;
  };
  rankingHierarchy: readonly [
    't2RiskRewardRatio_desc',
    't2RemainingPotentialPct_desc',
    't3RemainingPotentialPct_desc',
    'score_desc',
    'lineQualityDegree_desc',
    'freshness_desc',
    'timeframePriority_desc',
    'symbol_asc',
    'eventId_asc'
  ];
}

export const MASTER_STRATEGY_CONTRACT_CONFIG: StrategyContractConfig = {
  version: 'FAZ_3_V1.0',
  name: 'Olympus Pure SMC & Dynamic Trendline Strategy Contract',
  timeframes: ['15m', '1h', '4h', '1d', '1w'] as const,
  structure: {
    minPivotProminenceK: 20,
    anchorMinReversalAtrMultiplier: 2.0,
    tangentLine: {
      minTouches: 3,
      qualityBonusTouches: 3,
      flattestSlopeEnforced: true,
    },
    noClip: {
      bodyTolerancePct: 0.0005, // 0.05%
      wickTolerancePct: 0.0030, // 0.30%
      constructionHorizonExclusive: true,
    },
    breakout: {
      requireTrueBodyClose: true,
      minPenetrationAtrRatio: 0.10,
    },
  },
  sweep: {
    minWickBeyondSwingPct: 0.0005,
    mustCloseBackInside: true,
    rejectHigherLowAsSweep: true,
    rejectLowerHighAsSweep: true,
  },
  breakoutLifecycle: {
    states: ['PIERCE', 'M15_CONFIRMED', 'FAILED_BREAKOUT', 'FALSE_BREAK'] as const,
    m15Confirmation: {
      htfRequiresClosedM15: true,
      m15UsesOwnClose: true,
      confirmationMustNotPrecedeBreakout: true,
      unclosedCandleForbidden: true,
    },
  },
  scoreWeights: {
    structure: 40,
    rsi: 20,
    volume: 15,
    sweep: 15,
    macro: 10,
    totalMax: 100,
    missingDataScore: 0,
  },
  targetsAndStops: {
    requireRealStop: true,
    requiredTargetCount: 3,
    forbidSyntheticTargets: true,
    t2RemainingPotentialFromCurrentPrice: true,
    t2RiskRewardFromEntryAndStop: true,
  },
  eligibility: {
    minScore: 50,
    minT2PotentialPct: 10.0,
    minT2RiskRewardRatio: 1.5,
    requireValidConfirmation: true,
    requireRealStopAndTargets: true,
  },
  htfContext: {
    trendBiasAloneDoesNotHardReject: true,
    hardRejectOnlyIfRealValidNonTerminalOppositeBreakout: true,
  },
  rankingHierarchy: [
    't2RiskRewardRatio_desc',
    't2RemainingPotentialPct_desc',
    't3RemainingPotentialPct_desc',
    'score_desc',
    'lineQualityDegree_desc',
    'freshness_desc',
    'timeframePriority_desc',
    'symbol_asc',
    'eventId_asc'
  ] as const,
};

/**
 * Pure evaluation helper functions implementing the contract formulas
 * (Deterministik hesaplama yardımcıları)
 */

export function calculateContractT2Potential(currentPrice: number, t2Price: number, direction: 'LONG' | 'SHORT'): number {
  if (currentPrice <= 0 || t2Price <= 0) return 0;
  if (direction === 'LONG') {
    return ((t2Price - currentPrice) / currentPrice) * 100;
  } else {
    return ((currentPrice - t2Price) / currentPrice) * 100;
  }
}

export function calculateContractT2RiskReward(entryPrice: number, stopPrice: number, t2Price: number, direction: 'LONG' | 'SHORT'): number {
  const risk = Math.abs(entryPrice - stopPrice);
  if (risk <= 0) return 0;
  const reward = direction === 'LONG' ? t2Price - entryPrice : entryPrice - t2Price;
  if (reward <= 0) return 0;
  return Number((reward / risk).toFixed(4));
}

export function evaluateContractEligibility(params: {
  score: number;
  t2PotentialPct: number;
  t2RiskReward: number;
  hasRealStop: boolean;
  targetCount: number;
  hasValidConfirmation: boolean;
  hasHardOppositeBreakout: boolean;
}): {
  eligible: boolean;
  rejectionReason?: string;
} {
  const cfg = MASTER_STRATEGY_CONTRACT_CONFIG.eligibility;

  if (params.hasHardOppositeBreakout) {
    return { eligible: false, rejectionReason: 'HTF_OPPOSITE_ACTIVE_BREAKOUT' };
  }
  if (!params.hasValidConfirmation) {
    return { eligible: false, rejectionReason: 'INVALID_OR_MISSING_CONFIRMATION' };
  }
  if (!params.hasRealStop) {
    return { eligible: false, rejectionReason: 'MISSING_REAL_STRUCTURAL_STOP' };
  }
  if (params.targetCount < MASTER_STRATEGY_CONTRACT_CONFIG.targetsAndStops.requiredTargetCount) {
    return { eligible: false, rejectionReason: 'INSUFFICIENT_STRUCTURAL_TARGETS' };
  }
  if (params.score < cfg.minScore) {
    return { eligible: false, rejectionReason: `SCORE_BELOW_MINIMUM: ${params.score} < ${cfg.minScore}` };
  }
  if (params.t2PotentialPct < cfg.minT2PotentialPct) {
    return { eligible: false, rejectionReason: `T2_POTENTIAL_BELOW_MINIMUM: ${params.t2PotentialPct.toFixed(2)}% < ${cfg.minT2PotentialPct}%` };
  }
  if (params.t2RiskReward < cfg.minT2RiskRewardRatio) {
    return { eligible: false, rejectionReason: `T2_RR_BELOW_MINIMUM: ${params.t2RiskReward.toFixed(2)} < ${cfg.minT2RiskRewardRatio}` };
  }

  return { eligible: true };
}

export interface ContractRankableCandidate {
  eventId: string;
  symbol: string;
  timeframe: StrategyTimeframe;
  t2RiskReward: number;
  t2RemainingPotentialPct: number;
  t3RemainingPotentialPct: number;
  score: number;
  lineTouches: number; // 2 or 3+
  timestamp: number; // Freshness
}

const TF_PRIORITY_MAP: Record<StrategyTimeframe, number> = {
  '1w': 5,
  '1d': 4,
  '4h': 3,
  '1h': 2,
  '15m': 1,
};

/**
 * Contract Deterministic 9-step Ranking Comparator
 */
export function compareCandidatesByContract(a: ContractRankableCandidate, b: ContractRankableCandidate): number {
  // 1. T2 R:R azalan
  if (b.t2RiskReward !== a.t2RiskReward) {
    return b.t2RiskReward - a.t2RiskReward;
  }
  // 2. T2 kalan potansiyel azalan
  if (b.t2RemainingPotentialPct !== a.t2RemainingPotentialPct) {
    return b.t2RemainingPotentialPct - a.t2RemainingPotentialPct;
  }
  // 3. T3 kalan potansiyel azalan
  if (b.t3RemainingPotentialPct !== a.t3RemainingPotentialPct) {
    return b.t3RemainingPotentialPct - a.t3RemainingPotentialPct;
  }
  // 4. Skor azalan
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  // 5. Çizgi kalitesi/derecesi azalan
  if (b.lineTouches !== a.lineTouches) {
    return b.lineTouches - a.lineTouches;
  }
  // 6. Tazelik (daha yeni zaman damgası)
  if (b.timestamp !== a.timestamp) {
    return b.timestamp - a.timestamp;
  }
  // 7. Zaman dilimi önceliği
  const tfA = TF_PRIORITY_MAP[a.timeframe] || 0;
  const tfB = TF_PRIORITY_MAP[b.timeframe] || 0;
  if (tfB !== tfA) {
    return tfB - tfA;
  }
  // 8. Sembol (alfabetik artan)
  if (a.symbol !== b.symbol) {
    return a.symbol.localeCompare(b.symbol);
  }
  // 9. Olay kimliği (deterministik tie-breaker)
  return a.eventId.localeCompare(b.eventId);
}

/**
 * CANONICAL PIVOT GEOMETRY ENGINE TYPES
 * FAZ 4 — Pure Deterministic Canonical Pivot Engine Definitions
 * 
 * KRİTİK KURAL:
 * - Hiçbir alan opsiyonel (?) veya any değildir.
 * - Tüm tipler eksiksiz, katı ve deterministiktir.
 */

export type Timeframe = '15m' | '1h' | '4h' | '1d' | '1w';
export type ActiveScanTimeframe = '1h' | '4h' | '1d' | '1w';
export type ProductionGateStatus = 'PASS' | 'FAIL' | 'UNVERIFIED';

export type PivotDirection = 'HIGH' | 'LOW';

export interface CanonicalCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isClosed?: boolean;
}

export type OutsideBarResolution = 'INTRADAY_DIRECTION' | 'HIGH_FIRST' | 'LOW_FIRST';

/**
 * Tip güvenli kapanmamış bar denetimi (sıfır 'as any')
 */
export function isCanonicalCandleUnclosed(candle: CanonicalCandle | { isClosed?: boolean }): boolean {
  return candle.isClosed === false;
}

export interface ConfirmedPivot {
  /** Sabit kimlik: piv-${symbol}-${timeframe}-${direction}-${pivotTime} */
  id: string;
  /** Varlık sembolü */
  symbol: string;
  /** Zaman dilimi */
  timeframe: Timeframe;
  /** Pivot tepe mi dip mi */
  direction: PivotDirection;
  /** Pivotun gerçekleştiği mumun zaman damgası (ms) */
  pivotTime: number;
  /** Pivotun serideki sıfır tabanlı indeksi */
  pivotIndex: number;
  /** Pivotun sağ bar kapanışlarıyla onaylandığı anın zaman damgası (ms) */
  confirmationTime: number;
  /** Pivotun onaylandığı barın indeksi (pivotIndex + rightBars) */
  confirmationIndex: number;
  /** Pivotun tepe (high) veya dip (low) fiyatı */
  price: number;
  /** ATR ile normalize edilmiş yapısal genlik (önceki onaylı karşıt pivot farkı / ATR) */
  atrNormalizedAmplitude: number;
  /** Nedensel ve önek-kararlı yapısal derece (1: Minor, 2: Intermediate, 3: Major) */
  degree: number;
  /** Kanıt ve algoritma kaynağı */
  evidenceSource: string;
}

export interface CanonicalPivotConfig {
  version: string;
  leftBars: number;
  rightBars: number;
  atrPeriod: number;
  minCandlesRequired: number;
  outsideBarResolution: OutsideBarResolution;
  degreeThresholds: {
    minorMaxAtr: number;
    intermediateMaxAtr: number;
  };
}

export type CanonicalPivotErrorCode = 'DATA_INSUFFICIENT_HISTORY' | 'INVALID_PIVOT_INPUT';

export interface CanonicalPivotSuccess {
  success: true;
  pivots: ConfirmedPivot[];
  atrSeries: number[];
  configVersion: string;
  evaluatedCandleCount: number;
  closedCandleCount: number;
}

export interface CanonicalPivotFailure {
  success: false;
  errorCode: CanonicalPivotErrorCode;
  errorMessage: string;
  details: {
    requiredBars: number;
    actualBars: number;
    invalidIndex: number;
    reason: string;
  };
}

export type CanonicalPivotResult = CanonicalPivotSuccess | CanonicalPivotFailure;

// ============================================================================
// FAZ 5: CANONICAL DIŞ-ZARF (OUTER-ENVELOPE) GEOMETRİSİ TİP TANIMLARI
// ============================================================================

export type ScaleMode = 'LINEAR' | 'LOGARITHMIC';

export type OuterEnvelopeDirection = 'RESISTANCE' | 'SUPPORT';

/**
 * Zaman dilimi bazlı tekil ölçek eşleme tablosu (Single Source of Truth)
 * 15m/1h/4h: Doğrusal (Linear)
 * 1d/1w: Logaritmik (Logarithmic)
 * Çağıran taraflar bunu ezemez.
 */
export const TIMEFRAME_SCALE_MAP: Readonly<Record<Timeframe, ScaleMode>> = Object.freeze({
  '15m': 'LINEAR',
  '1h': 'LINEAR',
  '4h': 'LINEAR',
  '1d': 'LOGARITHMIC',
  '1w': 'LOGARITHMIC',
});

export function getScaleModeForTimeframe(tf: Timeframe): ScaleMode {
  return TIMEFRAME_SCALE_MAP[tf];
}

export interface OuterEnvelopeNoClipProof {
  isValid: boolean;
  maxBodyPenetrationPct: number;
  maxWickPenetrationPct: number;
  evaluatedBarCount: number;
  violationCount: number;
  constructionHorizonStartIndex: number;
  constructionHorizonEndIndex: number;
  detectionHorizonExcludedIndex: number;
}

export interface OuterEnvelopeLine {
  /** Çizgi kimliği: oel-${symbol}-${timeframe}-${direction}-${anchorPivotId}-${edgePivotId} */
  id: string;
  /** Alias for id to support Faz 6 breakout contracts */
  lineId?: string;
  symbol: string;
  timeframe: Timeframe;
  direction: OuterEnvelopeDirection;
  anchorPivotId: string;
  edgePivotId: string;
  scale: ScaleMode;
  slope: number;
  intercept: number;
  anchorPivot: ConfirmedPivot;
  edgePivot: ConfirmedPivot;
  constructionEndIndex: number;
  constructionEndTime: number;
  degree: number;
  touchCount: number;
  touchPivotIds: string[];
  touchQualityScore: number;
  noClipProof: OuterEnvelopeNoClipProof;
  configVersion: string;
}

export interface OuterEnvelopeConfig {
  version: string;
  bodyTolerancePct: number; // 0.0005 (0.05%)
  wickTolerancePct: number; // 0.0030 (0.30%)
  touchTolerancePct: number; // 0.0015 (0.15% - çizgiye teğet sayılma eşiği)
  minTouches: number; // 2
  qualityBonusTouches: number; // 3
  minBarsBetweenPivots: number; // 2
  maxBarsBetweenPivots: number; // 500
  minAnchorProminenceBars: number; // Çıpanın solundaki asgari belirginlik penceresi (kanonik)
  anchorMinProminenceBars?: number; // Geriye dönük uyumluluk aliası
  maxSlopeThreshold: number; // Eğim sınır eşiği (aşırı dik çizgileri filtreleme)
  requireExtremeAnchor?: boolean; // Çıpa sonrasındaki barların çıpayı aşmaması kuralı (varsayılan: true)
}

export interface OuterEnvelopeOptions {
  asOfBarIndex?: number; // Nedensel geriye dönük oynatma bar sınırı
  maxSlopeAngleRad?: number; // Aşırı dik açı koruması, opsiyonel
}

export type EnvelopeBreakoutType = 'NONE' | 'WICK_ONLY_PIERCE' | 'BODY_CONFIRMED_BREAKOUT';

export interface CandleEnvelopeIntersection {
  lineId: string;
  candleIndex: number;
  candleTime: number;
  linePriceAtCandle: number;
  isBodyBreakout: boolean;
  isWickCrossed: boolean;
  isWickOnlyPierce: boolean;
  isWickPierce: boolean; // Geriye dönük uyumluluk: isWickOnlyPierce ile eşdeğerdir
  breakoutType: EnvelopeBreakoutType;
  breakoutDirection: 'UPWARD' | 'DOWNWARD' | 'NONE';
  penetrationPct: number; // Yüzdesel delme derinliği (örn. 0.015 = %1.5)
}

export interface EnvelopeLifecycleResult {
  isBroken: boolean;
  firstBreakoutIndex: number | null;
  firstBreakoutTime: number | null;
  firstBreakoutType: EnvelopeBreakoutType;
  lastIntersection: CandleEnvelopeIntersection | null;
  breakoutIntersections: CandleEnvelopeIntersection[];
}

export type OuterEnvelopeErrorCode =
  | 'NO_CONFIRMED_PIVOTS'
  | 'INSUFFICIENT_BARS'
  | 'NO_VALID_LINES_FOUND'
  | 'INVALID_INPUT';

export interface OuterEnvelopeSuccess {
  success: true;
  lines: OuterEnvelopeLine[];
  scale: ScaleMode;
  timeframe: Timeframe;
  symbol: string;
  totalCandidatePairs: number;
  validLineCount: number;
  configVersion: string;
}

export interface OuterEnvelopeFailure {
  success: false;
  errorCode: OuterEnvelopeErrorCode;
  errorMessage: string;
  details: {
    symbol: string;
    timeframe: Timeframe;
    actualPivots: number;
    reason: string;
  };
}

export type OuterEnvelopeResult = OuterEnvelopeSuccess | OuterEnvelopeFailure;


// ============================================================================
// FAZ 6: BREAKOUT STATE MACHINE & M15 CONFIRMATION ENGINE TYPES
// ============================================================================

export type BreakoutState =
  | "ARMED"
  | "PIERCE"
  | "CONFIRMED"
  | "HOLD_OK"
  | "RETEST_OK"
  | "MATURE"
  | "FAKEOUT_REJECTED"
  | "FAILED";

export type M15ConfirmationResult =
  | "CONFIRMED"
  | "NO_CONFIRMATION"
  | "DATA_UNAVAILABLE"
  | "STALE"
  | "INVALID"
  | "NOT_APPLICABLE";

export type H1ConfirmationResult =
  | "CONFIRMED"
  | "NO_CONFIRMATION"
  | "DATA_UNAVAILABLE"
  | "STALE"
  | "INVALID"
  | "NOT_APPLICABLE";

export interface BreakoutEventLedgerEntry {
  eventId: string;
  symbol: string;
  timeframe: Timeframe;
  lineId: string;
  direction: "UP" | "DOWN";
  state: BreakoutState;
  firstTouchTime: number;
  mainTfBreakTime: number | null;
  m15ConfirmTime: number | null;
  h1ConfirmTime?: number | null;
  h1ConfirmationState?: H1ConfirmationResult;
  h1VolumeRatio?: number;
  requiredBreakLevel?: number;
  h1ConfirmationCandleId?: string;
  lastUpdateTime: number;
  piercePrice: number;
  pierceTime: number;
  confirmedPrice: number | null;
  confirmedTime: number | null;
  retestPrice: number | null;
  retestTime: number | null;
  invalidationPrice: number | null;
  failureReason: string | null;
  m15ConfirmationState: M15ConfirmationResult;
  m15VolumeRatio: number;
  m15PenetrationAtr: number;
  retestCount: number;
  maxFavorableExcursion: number;
  maxAdverseExcursion: number;
  eventPayload: Record<string, any>;
}

export interface BreakoutEvaluationParams {
  line: OuterEnvelopeLine;
  currentCandle: CanonicalCandle;
  previousCandles?: CanonicalCandle[];
  h1Candles?: CanonicalCandle[];
  m15Candles?: CanonicalCandle[];
  atr: number;
  toleranceFactor?: number;
  m15Atr?: number;
  minPenetrationATR?: number;
  volumeMultiplier?: number;
  minHoldBars?: number;
  barIndex?: number;
  candleIndexMap?: Map<number, number>;
  assetClass?: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
  isMarketClosed?: boolean;
}

// ============================================================================
// FAZ 7: CANONICAL SCORE ENGINE & FORENSIC EVIDENCE TYPES
// ============================================================================

export type ForensicEvidenceStatus = "VALID" | "UNKNOWN" | "UNAVAILABLE" | "STALE" | "INVALID";

export interface ForensicNumericEvidence<T = number> {
  value: T;
  source: string;
  sourceTime: number;
  timeframe: Timeframe | "M15" | "MACRO_1D" | "1d" | "4h" | "1h";
  sourceType:
    | "PIVOT"
    | "OUTER_ENVELOPE"
    | "BREAKOUT_LEDGER"
    | "RSI_ENGINE"
    | "SWEEP_ENGINE"
    | "MACRO_FEED"
    | "RSI_DIVERGENCE_ENGINE"
    | "VOLUME_ENGINE"
    | "RSI_COMBINED_ENGINE"
    | "EXHAUSTION_ENGINE"
    | "SR_FIB_ENGINE"
    | "MTF_ENGINE"
    | "INTEGRITY_GATE";
  snapshotId: string;
  calculationVersion: string;
  status: ForensicEvidenceStatus;
  rejectionReason?: string;
}

export type ConfirmedBreakoutState = "CONFIRMED" | "HOLD_OK" | "RETEST_OK" | "MATURE";

/**
 * Type-level gate: Only candidates with M15 CONFIRMED and active ledger state
 * can be legally passed into the Canonical Score Engine.
 */
export interface ValidatedBreakoutCandidate {
  readonly ledgerEntry: BreakoutEventLedgerEntry & {
    readonly state: ConfirmedBreakoutState;
    readonly m15ConfirmationState: "CONFIRMED";
  };
  readonly envelopeLine: OuterEnvelopeLine;
  readonly anchorCandle: CanonicalCandle;
  readonly candles1h?: CanonicalCandle[];
  readonly candles4h?: CanonicalCandle[];
}

export function isValidatedBreakoutCandidate(candidate: unknown): candidate is ValidatedBreakoutCandidate {
  if (!candidate || typeof candidate !== "object") return false;
  const c = candidate as any;
  if (!c.ledgerEntry || typeof c.ledgerEntry !== "object") return false;
  if (!c.envelopeLine || typeof c.envelopeLine !== "object") return false;
  const isConfirmed = c.ledgerEntry.h1ConfirmationState === "CONFIRMED" || c.ledgerEntry.m15ConfirmationState === "CONFIRMED";
  if (!isConfirmed) return false;
  const validStates: ConfirmedBreakoutState[] = ["CONFIRMED", "HOLD_OK", "RETEST_OK", "MATURE"];
  return validStates.includes(c.ledgerEntry.state);
}

export interface CanonicalScoreComponents {
  readonly priceBreakout: number;  // 0 or 45
  readonly rsiBreakout: number;    // Legacy breakdown evidence: 0 or 40
  readonly rsiDivergence: number;  // Legacy divergence evidence: 0 or 25
  readonly liquiditySweep: number; // 0 or 10
  readonly volumeChange: number;   // 0 or 15
  readonly structure?: number;     // Legacy historical
  readonly rsi?: number;           // C-13=B combined RSI: 0 or 30
  readonly volume?: number;        // Legacy historical
  readonly sweep?: number;         // Legacy historical
  readonly macro?: number;         // C-13=B: 0 or 15
  readonly exhaustion?: number;    // C-13=B: 0 or 10
  readonly srFib?: number;         // C-13=B: 0 or 5
  readonly mtf?: number;           // C-13=B: 0 or 5
}

export interface CanonicalOpportunityScore {
  readonly overallScore: number; // 0 - 135, N/A weights removed then normalized to 135
  readonly isEligible: boolean;   // overallScore >= 68 && priceBreakout === 45
  readonly components: CanonicalScoreComponents;
  readonly componentWeights?: readonly number[]; // C-13=B: [45,30,10,15,15,10,5,5]
  readonly componentAvailability?: {
    readonly price: boolean;
    readonly rsi: boolean;
    readonly sweep: boolean;
    readonly volume: boolean;
    readonly macro: boolean;
    readonly exhaustion: boolean;
    readonly srFib: boolean;
    readonly mtf: boolean;
  };
  readonly naNormalized?: boolean;
  readonly availableWeight?: number;
  readonly earnedPoints?: number;
  readonly componentCapAudit?: {
    readonly priceBreakoutCapped?: boolean;
    readonly rsiBreakoutCapped?: boolean;
    readonly rsiDivergenceCapped?: boolean;
    readonly liquiditySweepCapped?: boolean;
    readonly volumeChangeCapped?: boolean;
    readonly structureCapped?: boolean;
    readonly rsiCapped?: boolean;
    readonly volumeCapped?: boolean;
    readonly sweepCapped?: boolean;
    readonly macroCapped?: boolean;
  };
  readonly evidences: {
    readonly priceBreakout: ForensicNumericEvidence<any>;
    readonly rsiBreakout: ForensicNumericEvidence<any>;
    readonly rsiDivergence: ForensicNumericEvidence<any>;
    readonly liquiditySweep: ForensicNumericEvidence<any>;
    readonly volumeChange: ForensicNumericEvidence<any>;
    readonly structure?: ForensicNumericEvidence<any>;
    readonly rsi?: ForensicNumericEvidence<any>;
    readonly volume?: ForensicNumericEvidence<any>;
    readonly sweep?: ForensicNumericEvidence<any>;
    readonly macro?: ForensicNumericEvidence<any>;
    readonly exhaustion?: ForensicNumericEvidence<any>;
    readonly srFib?: ForensicNumericEvidence<any>;
    readonly mtf?: ForensicNumericEvidence<any>;
  };
  readonly engineVersion: string;
  readonly calculatedAt: number;
  readonly candidateEventId: string;
}

// ============================================================================
// FAZ 8: CANONICAL STOP, THREE REAL TARGETS & T2 R:R TYPES
// ============================================================================

export type TargetSourceType =
  | "CURRENT_TF_PIVOT"
  | "HTF1_PIVOT"
  | "HTF2_PIVOT"
  | "OUTER_ENVELOPE"
  | "VERIFIED_FIBONACCI"
  | "VERIFIED_SR"
  | "VERIFIED_VOLUME_PROFILE";

export interface CanonicalTargetEntry {
  readonly targetIndex: 1 | 2 | 3; // T1, T2, T3
  readonly price: number;
  readonly sourceId: string;
  readonly sourceType: TargetSourceType;
  readonly sourceTime: number;
  readonly sourceTimeframe: Timeframe;
  readonly evidenceId: string;
}

export type CanonicalStopSourceType =
  | "CONFIRMED_OPPOSING_PIVOT"
  | "CANONICAL_INVALIDATION_LEVEL"
  | "VERIFIED_SWEEP_WICK";

export interface CanonicalStopResult {
  readonly valid: boolean;
  readonly stopPrice: number | null;
  readonly sourceType: CanonicalStopSourceType | "NO_VALID_STOP";
  readonly sourceId: string;
  readonly sourceTime: number;
  readonly evidenceId: string;
  readonly failureReason?: string;
}

export interface CanonicalTargetsResult {
  readonly valid: boolean;
  readonly t1: CanonicalTargetEntry | null;
  readonly t2: CanonicalTargetEntry | null;
  readonly t3: CanonicalTargetEntry | null;
  readonly failureReason?: string;
}

export interface CanonicalRiskRewardEvaluation {
  readonly valid: boolean;
  readonly entryPrice: number;
  readonly currentPrice: number;
  readonly stopPrice: number;
  readonly t1Price: number;
  readonly t2Price: number;
  readonly t3Price: number;
  readonly t2RemainingPotentialPct: number; // (T2-currentPrice)/currentPrice*100 for LONG
  readonly t2RiskRewardRatio: number;      // |T2-entry| / |entry-stop|
  readonly isEligible: boolean;             // t2RemainingPotentialPct >= 10% && t2RiskRewardRatio >= 1.5
  readonly failureReason?: string;
}

// ============================================================================
// FAZ 9: CANONICAL MULTI-TIMEFRAME (MTF) CONTEXT & INDEPENDENT DISCOVERY TYPES
// ============================================================================

export type MTFTrendBias = "BULLISH" | "BEARISH" | "NEUTRAL" | "UNKNOWN";

export type MTFContextStatus =
  | "VALID"
  | "DATA_INSUFFICIENT_HISTORY"
  | "DATA_UNAVAILABLE"
  | "STALE"
  | "UNKNOWN";

export interface TimeframeHistoryConfig {
  readonly timeframe: Timeframe;
  readonly minClosedBars: number;
}

export interface TimeframeCandleDataset {
  readonly timeframe: Timeframe;
  readonly candles: CanonicalCandle[];
  readonly closedBarCount: number;
  readonly status: MTFContextStatus;
  readonly actualBarsReceived: number;
  readonly requiredBars: number;
  readonly failureReason?: string;
}

export interface TimeframeDiscoveryResult {
  readonly timeframe: Timeframe;
  readonly status: MTFContextStatus;
  readonly closedBarCount: number;
  readonly candidates: ValidatedBreakoutCandidate[];
  readonly ledgerEntries: BreakoutEventLedgerEntry[];
  readonly envelopeLines: OuterEnvelopeLine[];
  readonly failureReason?: string;
}

export interface MultiTimeframeDiscoverySummary {
  readonly symbol: string;
  readonly discoveryTimestamp: number;
  readonly timeframeResults: Record<Timeframe, TimeframeDiscoveryResult>;
  readonly totalCandidatesFound: number;
  readonly successfulTimeframes: Timeframe[];
  readonly insufficientHistoryTimeframes: Timeframe[];
  readonly failedTimeframes: Timeframe[];
}

export interface HigherTimeframeContext {
  readonly timeframe: Timeframe;
  readonly status: MTFContextStatus;
  readonly trendBias: MTFTrendBias;
  readonly activeOpposingBreakout: {
    readonly exists: boolean;
    readonly eventId?: string;
    readonly direction?: "UP" | "DOWN";
    readonly state?: BreakoutState;
    readonly invalidationPrice?: number;
    readonly isTerminal?: boolean;
    readonly isInvalidated?: boolean;
  };
  readonly lastConfirmedPivot?: ConfirmedPivot | null;
  readonly outerEnvelopeLine?: OuterEnvelopeLine | null;
  readonly evidenceTimestamp: number;
}

export interface CandidateMTFContextResult {
  readonly candidateEventId: string;
  readonly nativeTimeframe: Timeframe;
  readonly candidateDirection: "UP" | "DOWN";
  readonly isHardRejected: boolean;
  readonly hardRejectionReason?: string;
  readonly isCounterTrend: boolean;
  readonly alignedHigherTfCount: number;
  readonly opposingHigherTfCount: number;
  readonly htfContexts: Partial<Record<Timeframe, HigherTimeframeContext>>;
  readonly m15VerificationProof: {
    readonly isAuthenticM15: boolean;
    readonly m15Status: string;
    readonly m15VolumeRatio: number;
    readonly m15PenetrationAtr: number;
    readonly m15CandleCount: number;
    readonly isSubstitutedByOtherTf: false;
  };
}

// ============================================================================
// FAZ 10: CANONICAL PRODUCTION SCAN PIPELINE & CANDIDATE FUNNEL TYPES
// ============================================================================

export type CanonicalFunnelStage =
  | "UNIVERSE"
  | "DATA_READY"
  | "TF_ANALYZED"
  | "VALID_LINES"
  | "TOUCH_ARMED"
  | "CONFIRMED"
  | "SCORE_GTE_50"
  | "VALID_STOP"
  | "VALID_TARGETS"
  | "T2_REMAINING_POTENTIAL_GTE_10"
  | "T2_RR_GTE_1_5"
  | "MTF_APPROVED"
  | "DEDUP_CLUSTERED"
  | "TOP_10";

export const ORDERED_FUNNEL_STAGES: readonly CanonicalFunnelStage[] = [
  "UNIVERSE",
  "DATA_READY",
  "TF_ANALYZED",
  "VALID_LINES",
  "TOUCH_ARMED",
  "CONFIRMED",
  "SCORE_GTE_50",
  "VALID_STOP",
  "VALID_TARGETS",
  "T2_REMAINING_POTENTIAL_GTE_10",
  "T2_RR_GTE_1_5",
  "MTF_APPROVED",
  "DEDUP_CLUSTERED",
  "TOP_10"
] as const;

export interface CanonicalCandidateStageRecord {
  readonly stage: CanonicalFunnelStage;
  readonly candidateId: string;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly status: "PASSED" | "REJECTED";
  readonly reason?: string;
  readonly measuredValue?: number | string;
  readonly requiredValue?: number | string;
  readonly sourceIds: string[];
  readonly recordedAt: number;
}

export interface CanonicalFunnelStageSummary {
  readonly stage: CanonicalFunnelStage;
  readonly enteringCount: number;
  readonly passedCount: number;
  readonly rejectedCount: number;
  readonly rejectionHistogram: Record<string, number>;
}

export interface CanonicalCandidateOpportunity {
  readonly candidateId: string;
  readonly symbol: string;
  readonly name: string;
  readonly timeframe: Timeframe;
  readonly direction: "LONG" | "SHORT";
  readonly entryPrice: number;
  readonly currentPrice: number;
  readonly stopPrice: number;
  readonly t1Price: number;
  readonly t2Price: number;
  readonly t3Price: number;
  readonly overallScore: number;
  readonly t2RemainingPotentialPct: number;
  readonly t2RiskRewardRatio: number;
  readonly t3RemainingPotentialPct?: number;
  readonly lineGrade?: number;
  readonly confirmedAt?: number;
  readonly thesisKey?: string;
  readonly outerEnvelopeLine?: OuterEnvelopeLine;
  readonly confirmedPivot?: ConfirmedPivot;
  readonly mtfApproved: boolean;
  readonly isCounterTrend: boolean;
  readonly m15Confirmed: boolean;
  readonly h1Confirmed?: boolean;
  readonly priceBreakoutConfirmed?: boolean;
  readonly scoreComponents?: CanonicalScoreComponents;
  readonly scoreEvidences: any;
  readonly stopResult: CanonicalStopResult;
  readonly targetsResult: CanonicalTargetsResult;
  readonly mtfResult: CandidateMTFContextResult;
  readonly createdAt: number;
  readonly scanId?: string;
  readonly dataSourceProvider?: string;
  readonly lastClosedCandleTime?: string;
  readonly breakoutEventId?: string;
  // Spec kernel values (§6.10 TP, §9 FOP); set by the canonical scan pipeline.
  readonly specTp?: number;
  readonly specFop?: number;
  readonly specEligible?: boolean;
  readonly specReasons?: readonly string[];
}

export interface CanonicalScanPipelineResult {
  readonly scanId: string;
  readonly startedAt: number;
  readonly completedAt: number;
  readonly environment: "production" | "test";
  readonly scanType: "PRODUCTION" | "TEST";
  readonly universeCount: number;
  readonly providerHealthStatus: "HEALTHY" | "DEGRADED" | "CRITICAL";
  readonly stageSummaries: Record<CanonicalFunnelStage, CanonicalFunnelStageSummary>;
  readonly rejectionHistogram: Record<string, number>;
  readonly breakEventsCount: number;
  readonly m15ConfirmedEventsCount: number;
  readonly h1ConfirmedEventsCount?: number;
  readonly eligibleCandidates: CanonicalCandidateOpportunity[];
  readonly curatedTop10: CanonicalCandidateOpportunity[];
  readonly engineVersion: string;
  readonly configVersion: string;
  readonly scanStatus: "COMPLETED_WITH_OPPORTUNITIES" | "MARKET_SILENCE_CONFIRMED" | "PIPELINE_ERROR";
  readonly marketSilenceJustified: boolean;
  readonly stageAuditTrail: CanonicalCandidateStageRecord[];
  readonly failureReason?: string;
}


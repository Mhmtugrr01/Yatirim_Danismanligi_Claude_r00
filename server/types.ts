export interface AssetDefinition { symbol: string; name: string; assetType: AssetType; baseCurrency: string; exchange: string; isActive: boolean; }
export type AssetType = 'crypto' | 'us_stock' | 'bist' | 'commodity';

export type SignalDirection = 'LONG' | 'SHORT';

export type SignalStatus = 'PENDING' | 'ACTIVE' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'SL_HIT' | 'INVALIDATED' | 'CLOSED' | 'ROTATED_OUT' | 'CLOSED_BY_REVERSAL';

export type MarketRegimeStage = 
  | 'ERKEN_BOGA' 
  | 'ORTA_BOGA' 
  | 'GEC_BOGA_DIKKAT' 
  | 'ZIRVE_TERSINE_DONUS' 
  | 'AYI_DUSUS' 
  | 'DIP_TOPARLANMA' 
  | 'TESTERE_YATAY';

export interface MarketRegimeClassification {
  assetClass: AssetType;
  stage: MarketRegimeStage;
  stageTitleTr: string;
  recommendedCashBand: string;
  recommendedCashPercent: number;
  longAllowed: boolean;
  shortAllowed: boolean;
  score: number; // 0 - 100
  regimeSizeMultiplier: number;
  shortScoreBonus: number;
  proactiveTrimTrigger: boolean;
  factors: {
    trendSMA200: 'ABOVE' | 'BELOW';
    macroHealth: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
    volatilityRisk: 'LOW' | 'ELEVATED' | 'PANIC';
    marketBreadth: number; // % of universe above 50 EMA
    momentumRsi: number;
  };
  executiveRationaleTr: string;
  timestamp: number;
}

export interface ClimaxCandleResult {
  detected: boolean;
  type: 'BUYING_CLIMAX' | 'SELLING_CLIMAX' | 'NONE';
  volumeRatio: number; // Volume vs 20 SMA volume
  wickToBodyRatio: number;
  extendedMoveBars: number;
  candleTimeStr: string;
  rationaleTr: string;
}

export interface VolumeProfileResult {
  poc: number; // Point of Control
  vah: number; // Value Area High (70%)
  val: number; // Value Area Low (70%)
  profileBars: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isAnomaly?: boolean;
}

export interface TechnicalIndicators {
  operativeBOS?: {
    detected: boolean;
    direction?: 'LONG' | 'SHORT';
    level?: number;
    operativeLine?: any;
    maturityMultiplier?: number;
  };
  exhaustion?: {
    detected: boolean;
    direction?: 'BULLISH' | 'BEARISH';
    scoreBonus: number;
  };
  rsi14: number;
  rsiTriggerOffset?: number; // Distance from structure break: negative=before, 0=same, +1=next
  rsiDivergence: {
    detected: boolean;
    type: 'BULLISH' | 'BEARISH' | 'HIDDEN_BULLISH' | 'HIDDEN_BEARISH' | 'NONE';
    strength: 'STRONG' | 'MODERATE' | 'NONE';
    pivotPrices: [number, number];
    pivotRsi: [number, number];
  };
  rsiTrendlineBreak: {
    detected: boolean;
    type: 'BULLISH' | 'BEARISH' | 'NONE';
  };
  structureBreak: {
    detected: boolean;
    type: 'BULLISH_CHOCH' | 'BEARISH_CHOCH' | 'BULLISH_BOS' | 'BEARISH_BOS' | 'NONE';
    brokenLevel: number;
    breakCandleClose: number;
    isBodyBreak: boolean;
    breakCandleTime?: number;
    brokenLevelTime?: number;
    strength?: number; // [0.0 - 1.0] Continuous strength (R01-FINAL Section 3)
    barsElapsed?: number;
  };
  liquiditySweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'NONE' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH';
    sweepCandleTime?: number;
    scoreBonus?: number;
    isMajorEqualSweep?: boolean;
    reactionConfirmed?: boolean;
    quality?: 'REAL_WICK' | 'STRUCTURAL_CONFLUENCE' | 'NONE'; // R01-FINAL Section 4
    strength?: number; // [0.0 - 1.0] Continuous strength
  };
  trendlineBreak?: {
    detected: boolean;
    type: 'BULLISH' | 'BEARISH' | 'NONE';
    strength: number; // [0.0 - 1.0] (R01-FINAL Section 5)
    level?: number;
    touches?: number;
  };
  fvgZone: {
    detected: boolean;
    top: number;
    bottom: number;
    midpoint: number;
    retestCount?: number;
    scoreBonus?: number;
    mitigated?: boolean;
    strength?: number; // [0.0 - 1.0]
  };
  // Phase 3 Metrics
  diagonalTrend?: {
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    lineSlope: number;
    isBroken: boolean;
    brokenLevel?: number;
    touches?: number;
  };
  volumeProfilePOC?: number;
  relativeStrength?: number;

  ema21: number;
  ema50: number;
  emaAligned: boolean;
  macdHistogram: number;
  vwap: number;
  volumeExpansionRatio: number;
  atr14?: number;
  rvol?: number;
  vcpPattern?: {
    detected: boolean;
    contractions: number;
    volatilityDropRatio: number;
  };
}

export interface MultiTimeframeAnalysis {
  weeklyBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  dailyBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  primaryTimeframe?: '4h' | '1h' | '1d' | '1w' | '15m';
  h4Setup: {
    valid: boolean;
    direction: SignalDirection | null;
    score: number;
    indicators: TechnicalIndicators;
    target1?: number;
    target2?: number;
    target3?: number;
    invalidationLevel?: number;
    riskRewardRatio?: number;
    entryZone?: {
      min: number;
      max: number;
      center: number;
      type: string;
    };
  };
  h1Trigger: {
    aligned: boolean;
    entryReady: boolean;
    fvgRetest: boolean;
  };
  h1Timing?: {
    confirmed: boolean;
    microSweep: boolean;
    microStructureBreak: boolean;
    microRsiConfirmed: boolean;
    microRetest: boolean;
    microBreak: boolean;
  };
  m15Timing: {
    localStructure: 'ALIGNED' | 'CONFLICT' | 'NEUTRAL';
    timingConfirmed?: boolean;
    microRetest?: boolean;
    microBreak?: boolean;
  };
  mtfConflict: boolean;
  isCounterTrend: boolean;
  isPartialCounterTrend?: boolean;
  matrixVolClass?: 'HIGH' | 'LOW';
  matrixTrendClass?: 'TREND' | 'RANGE';
}

export interface HistoricalMatch {
  date: string;
  symbol: string;
  similarityScore: number; // 0 - 100
  outcome: 'WIN_T2' | 'WIN_T3' | 'STOPPED' | 'BREAKEVEN';
  profitPercent: number;
  barsHeld: number;
}

export interface HistoricalSimilarityResult {
  totalAnalyzed: number;
  similarSetupsFound: number;
  bullishOutcomes: number;
  bearishOutcomes: number;
  winRatioText: string;
  averageReturn: number;
  matches: HistoricalMatch[];
  summaryNote: string;
}

export interface QuantProof {
  rsiDivergenceProof: {
    pivot1: { price: number; rsi: number; timeStr: string };
    pivot2: { price: number; rsi: number; timeStr: string };
    rsiDelta: number;
    divergenceType: string;
    rsiTriggerOffset?: number;
  };
  structureBreakProof: {
    brokenSwingLevel: number;
    breakCandleClose: number;
    breakCandleTimeStr: string;
    penetrationPercent: number;
    isBodyClose: boolean;
  };
  liquiditySweepProof: {
    sweptLevel: number;
    wickPrice: number;
    candleClose: number;
    sweepCandleTimeStr: string;
    sweepDelta: number;
  };
  fvgZoneProof: {
    candle1High: number;
    candle3Low: number;
    fvgTop: number;
    fvgBottom: number;
    gapSpreadPercent: number;
    entryRange: [number, number];
  };
  mtfProof: {
    weeklyTrend: string;
    dailyTrend: string;
    h4Trend: string;
    h1TriggerState: string;
  };
  lastClosedCandleTime: string;
}

export interface MacroSnapshot {
  timestamp: number;
  dxy: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string; operativeBOS?: { detected: boolean; direction: 'LONG' | 'SHORT'; level?: number } };
  usdtD: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string; operativeBOS?: { detected: boolean; direction: 'LONG' | 'SHORT'; level?: number } };
  btcD: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string; operativeBOS?: { detected: boolean; direction: 'LONG' | 'SHORT'; level?: number } };
  vix: { value: number; change24h: number | null; status: 'ELEVATED' | 'NORMAL' | 'LOW'; source: string };
  us10y: { value: number; change24h: number | null; trend: 'RISING' | 'FALLING' | 'STABLE'; source: string };
  lastUpdatedIso: string;
  summaryEvaluation: string;
}

export interface FundamentalVetoResult {
  vetoed: boolean;
  reason?: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  eventsFound: string[];
  suggestedSizeAdjustment: number; // 1.0 = normal, 0.5 = half size, 0.0 = veto
}

export interface SocialIntelligenceItem {
  id: string;
  analyst: string;
  handle: string;
  avatar: string;
  trackRecordScore: number; // 0 - 100
  threeMonthWinRate: number; // e.g. 74%
  recommendedAsset: string;
  direction: SignalDirection;
  targetPrice: number;
  timestamp: string;
  postSnippet: string;
  systemEvaluated: boolean;
  systemVerdict: 'APPROVED_QUALIFIED' | 'REJECTED_CRITERIA_UNMET' | 'UNDER_REVIEW';
  verdictNote: string;
  leagueTier?: 'SUPER_LEAGUE' | 'PROMOTED' | 'RELEGATED';
  leagueRank?: number;
  verifiedCallsCount?: number;
  recentAccuracy?: number;
  assetType?: AssetType;
  priceAtCall?: number;
  currentPriceNow?: number;
  pricePerformancePct?: number;
}

export interface SignalOpportunity {
  id: string;
  symbol: string;
  name: string;
  assetType: AssetType;
  direction: SignalDirection;
  isInformationalOnly?: boolean;
  informationalMessage?: string;
  entryZone: {
    min: number;
    max: number;
    currentPrice: number;
    isFvgActive?: boolean;
    isDistantFvg?: boolean;
    entryType?: 'FVG_EXPANSION' | 'STRUCTURAL_RETEST' | 'MARKET_PRICE';
  };
  invalidationLevel: number; // SL
  targets: {
    t1: { price: number; percentage: number; rr: number; allocation: number };
    t2: { price: number; percentage: number; rr: number; allocation: number };
    t3: { price: number; percentage: number; rr: number; allocation: number };
  };
  overallScore: number; // 0 - 100
  confidenceLabel: 'YÜKSEK KALİTE (A+)' | 'STANDART KURULUM (A)' | 'DİKKATLİ / KARŞI TREND (B)';
  isLateEntry?: boolean; // R01-FINAL Section 8.1
  evidenceStrengths?: {
    structureBreakStrength: number;
    sweepStrength: number;
    rsiStrength: number;
    tlBreakStrength: number;
    fvgStrength: number;
    volumeStrength: number;
    mtfMultiplier: number;
    lateEntryPenalty?: number;
  }; // R01-FINAL Section 9.1
  clusterThemeId?: string;
  relativeStrengthRank?: number;
  relativeStrength?: number;
  
  // Social Media Intelligence Endorsement (Section 6.2)
  isSocialMediaEndorsed?: boolean;
  endorsedByAnalyst?: string;
  analystNote?: string;
  analystTrackRecordScore?: number;

  // Criteria audit
  coreCriteriaMet: {
    rsiDivergenceOrTrendbreak: boolean;
    bodyStructureBreak: boolean;
    liquiditySweep: boolean;
    fvgZoneConfirmed: boolean;
    mtfHierarchyAligned: boolean;
  };
  
  // Sub-agent outputs
  quantDetails: {
    h4Rsi: number | null;
    divergenceType: string;
    sweepLevel: number | null;
    chochLevel: number;
    fvgRange: [number, number];
    volumeSurgeRatio: number | null;
    ema21: number;
    ema50: number;
    volumeProfilePOC?: number;
    diagonalTrend?: {
      direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
      isBroken: boolean;
      brokenLevel?: number;
      touches?: number;
    };
  };
  macroConfirmation: {
    confirmed: boolean;
    note: string;
    warningFlag: boolean;
  };
  fundamentalVeto: FundamentalVetoResult;
  historicalSimilarity: HistoricalSimilarityResult;
  
  // Executive briefing
  executiveSummaryTr: string;
  orchestratorSynthesis: string;
  quantProof?: QuantProof;
  
  createdAt: number;
  createdAtFormatted?: string;
  closedAt?: number;
  status: SignalStatus;
  initialPrice?: number;
  currentPrice?: number;
  initialUsdTryRate?: number;
  currentUsdTryRate?: number;
  exitUsdTryRate?: number;
  currentReturn?: number;
  exitPrice?: number;
  realizedRR?: number;
  holdingDurationHours?: number;
  elapsedActiveTimeStr?: string;
  activatedAt?: number;
  updatedAt?: number;
  invalidationReason?: string;
  previousValues?: {
    entryZone?: { min: number; max: number; currentPrice: number };
    invalidationLevel?: number;
    targets?: {
      t1: { price: number; percentage: number; rr: number; allocation: number };
      t2: { price: number; percentage: number; rr: number; allocation: number };
      t3: { price: number; percentage: number; rr: number; allocation: number };
    };
    overallScore?: number;
    primaryTimeframe?: '4h' | '1h' | '1d' | '1w' | '15m';
    riskRewardRatio?: number;
    quantProof?: QuantProof;
    quantDetails?: any;
    indicators?: any;
    rsiDivergenceProof?: any;
    updatedAt?: number;
    reason?: string;
    upgradeReason?: string;
    riskAdjustmentNotice?: string;
  };
  curatorRank?: number;
  curatorScore?: number;
  isCuratedTop10?: boolean;
  curatedAt?: number;
  isProtectedWinningTrade?: boolean;
  indicators?: TechnicalIndicators;
  rsiDivergenceProof?: any;
  primaryTimeframe?: '4h' | '1h' | '1d' | '1w' | '15m';
  riskRewardRatio?: number;
  evictedAt?: number;
  evictionReason?: string;
  swappedWithSymbol?: string;
  exitStage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'TRIM_THROTTLE';
  trimThrottle?: boolean;
  trimThrottleReason?: string;
  trimNotified?: boolean;
  exitReason?: string;
  visual_data?: SignalVisualData;
  t2RemainingPotentialPct?: number;
  t2RiskRewardRatio?: number;
  m15Confirmed?: boolean;
  mtfApproved?: boolean;
  isCounterTrend?: boolean;
  canonicalEvidence?: any;
  stopResult?: any;
  targetsResult?: any;
  mtfResult?: any;
  provenance?: SignalProvenance;
}

export interface SignalProvenance {
  origin: 'LIVE_SCAN' | 'ORACLE_DEEP_DIVE' | 'SQLITE_ARCHIVE';
  scanId?: string;
  scanCompletedAt?: number;
  dataSourceProvider?: string;
  lastClosedCandleTime?: string;
  breakoutEventId?: string;
  timeframeAnalyzed?: string;
}

export interface ScanProvenanceSummary {
  lastScanAttempt: {
    status: 'IDLE' | 'RUNNING' | 'COMPLETED' | 'FAILED';
    scanId?: string;
    startedAt?: number;
    completedAt?: number;
    universeCount?: number;
    eligibleCount?: number;
    curatedCount?: number;
    errorMessage?: string;
  };
  latestEvidence: {
    scanId: string;
    startedAt: number;
    completedAt: number;
    universeCount: number;
    providerHealthStatus: string;
    eligibleCandidatesCount: number;
    curatedTop10Count: number;
    scanStatus: string;
    funnelStageCounts: Record<string, { entering: number; passed: number; rejected: number }>;
  } | null;
  liveScanCount: number;
  sqliteArchiveCount: number;
  sourceMode: 'LIVE_SCAN_AND_LEDGER' | 'SQLITE_LEDGER_ARCHIVE' | 'EMPTY';
}

export interface SignalVisualData {
  timeframe: '4h' | '1h' | '1d' | '1w' | '15m';
  bos: {
    detected: boolean;
    level: number;
    breakTime: number;
    breakPrice: number;
    direction: 'LONG' | 'SHORT';
    isBodyClose: boolean;
  };
  sweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: string;
    sweepTime: number;
    isMajorEqualSweep: boolean;
    reactionConfirmed: boolean;
  };
  fvg: {
    detected: boolean;
    top: number;
    bottom: number;
    midpoint: number;
    retestCount: number;
    mitigated: boolean;
  };
  rsi: {
    divergenceType: string;
    triggerOffset: number;
    pivot1Price: number;
    pivot2Price: number;
    pivot1Rsi: number;
    pivot2Rsi: number;
  };
  invalidationLevel: number;
  targets: {
    t1: number;
    t2: number;
    t3: number;
  };
}

export interface RotationEvent {
  id: string;
  assetType: AssetType;
  assetClass?: AssetType;
  evictedSymbol: string;
  evictedScore: number;
  newSymbol: string;
  newScore: number;
  scoreDelta: number;
  reason: string;
  timestamp: number;
  formattedTime?: string;
}

export interface SchedulerStatus {
  isEnabled: boolean;
  intervalMinutes: number;
  lastRunTime: number | null;
  nextRunTime: number | null;
  totalAutomatedRunsCount: number;
  isScanningNow: boolean;
}

export interface AssetCluster {
  id: string;
  themeName: string;
  description: string;
  assetType: AssetType;
  averageCorrelation: number;
  leaderAsset: string;
  leaderScore: number;
  topOpportunities: SignalOpportunity[];
  weakerCorrelatedSymbols: { symbol: string; reason: string; score: number }[];
}

export interface EliminatedAssetRecord {
  symbol: string;
  name: string;
  assetType: AssetType;
  stage: 'VOLUME_THRESHOLD' | 'MTF_MISMATCH' | 'MANDATORY_CRITERIA_UNMET' | 'FUNDAMENTAL_VETO' | 'LOW_POTENTIAL_RETURN';
  stageTitle: string;
  exactReason: string;
  metrics: {
    rsi?: number;
    volumeSurge?: number;
    structureBroken?: boolean;
    sweepDetected?: boolean;
  };
}

export interface FunnelStatistics {
  totalAssetsScreened: number;
  droppedAtVolumeThreshold: number;
  droppedAtMtfMismatch: number;
  droppedAtMissingMandatoryCriteria: number;
  droppedAtFundamentalVeto: number;
  droppedAtLowPotentialReturn: number;
  qualifiedOpportunitiesCount: number;
  clusteredThemesCount: number;
  eliminatedAssets?: EliminatedAssetRecord[];
}

export interface TrackedPerformance {
  totalHistoricalSignals: number;
  activeSignalsCount: number;
  closedSignalsCount: number;
  winCount: number;
  lossCount: number;
  actualWinRatePercent: number;
  profitFactor: number;
  averageRiskReward: number;
  averageHoldDurationHours: number;
  assetTypeBreakdown: {
    crypto: { count: number; winRate: number };
    us_stock: { count: number; winRate: number };
    bist: { count: number; winRate: number };
    commodity: { count: number; winRate: number };
  };
}

export interface ScanStreamEvent {
  eventId?: string;
  isReplay?: boolean;
  stepId: string;
  agentName: string;
  agentRole: string;
  status: 'START' | 'PROGRESS' | 'DATA' | 'VETO' | 'SUCCESS' | 'COMPLETE' | 'ERROR';
  message: string;
  timestamp: string;
  dataPayload?: any;
}

export interface PortfolioAllocation {
  symbol: string;
  action: 'ENTER' | 'INCREASE' | 'HOLD' | 'REDUCE' | 'EXIT' | 'SWAP' | 'SWAP_PROPOSED';
  targetAllocationPercent: number;
  notionalAllocationPercent: number;
  riskAmountPercent: number;
  stopDistancePercent: number;
  rationale: string;
  swapTargetSymbol?: string;
  expectedAlpha?: number;
  allocatedAmountDollars?: number;
}

export interface PortfolioState {
  currentCashPercent: number;
  allocations: { symbol: string; allocationPercent: number; entryPrice: number; currentPrice: number }[];
}

export interface CapitalAllocationReport {
  timestamp: number;
  recommendedCashReservePercent: number;
  recommendedCashBand: string;
  circuitBreakerStatus: 'NORMAL' | 'HALTED_NEW_ENTRIES' | 'REVIEW_MODE';
  currentDrawdownPercent: number;
  rebalanceActions: PortfolioAllocation[];
  executiveSummary: string;
  accountCapital?: number;
}

export interface RejectedSignalRecord {
  readonly id: string;
  readonly symbol: string;
  readonly direction: string;
  readonly stageDropped: string;
  readonly reason: string;
  readonly strengths?: any;
  readonly measuredValue?: any;
  readonly requiredValue?: any;
  readonly timestamp: number;
  readonly isNearMiss: boolean;
}

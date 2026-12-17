export type AssetType = 'crypto' | 'us_stock' | 'bist' | 'commodity';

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
  score: number;
  factors: {
    trendSMA200: 'ABOVE' | 'BELOW';
    macroHealth: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
    volatilityRisk: 'LOW' | 'ELEVATED' | 'PANIC';
    marketBreadth: number;
    momentumRsi: number;
  };
  executiveRationaleTr: string;
  timestamp: number;
}

export type SignalDirection = 'LONG' | 'SHORT';

export type SignalStatus = 'PENDING' | 'ACTIVE' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'SL_HIT' | 'INVALIDATED' | 'CLOSED' | 'ROTATED_OUT' | 'CLOSED_BY_REVERSAL';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface HistoricalMatch {
  date: string;
  symbol: string;
  similarityScore: number;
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
    type?: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH' | 'NONE';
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
  dxy: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string };
  usdtD: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string };
  btcD: { value: number; change24h: number | null; trend: 'BULLISH' | 'BEARISH' | 'RANGE'; source: string };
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
  suggestedSizeAdjustment: number;
}

export interface SignalOpportunity {
  id: string;
  symbol: string;
  name: string;
  assetType: AssetType;
  direction: SignalDirection;
  entryZone: {
    min: number;
    max: number;
    currentPrice: number;
  };
  invalidationLevel: number;
  targets: {
    t1: { price: number; percentage: number; rr: number; allocation: number };
    t2: { price: number; percentage: number; rr: number; allocation: number };
    t3: { price: number; percentage: number; rr: number; allocation: number };
  };
  overallScore: number;
  confidenceLabel: 'YÜKSEK KALİTE (A+)' | 'STANDART KURULUM (A)' | 'DİKKATLİ / KARŞI TREND (B)';
  clusterThemeId?: string;
  relativeStrengthRank?: number;
  
  // Social Media Intelligence Endorsement (Section 6.2)
  isSocialMediaEndorsed?: boolean;
  endorsedByAnalyst?: string;
  analystNote?: string;
  analystTrackRecordScore?: number;

  coreCriteriaMet: {
    rsiDivergenceOrTrendbreak: boolean;
    bodyStructureBreak: boolean;
    liquiditySweep: boolean;
    fvgZoneConfirmed: boolean;
    mtfHierarchyAligned: boolean;
  };
  
  quantDetails: {
    h4Rsi: number | null;
    divergenceType: string;
    sweepLevel: number | null;
    chochLevel: number;
    fvgRange: [number, number];
    volumeSurgeRatio: number | null;
    ema21: number;
    ema50: number;
  };
  macroConfirmation: {
    confirmed: boolean;
    note: string;
    warningFlag: boolean;
  };
  fundamentalVeto: FundamentalVetoResult;
  historicalSimilarity: HistoricalSimilarityResult;
  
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
    primaryTimeframe?: '4h' | '1h';
    riskRewardRatio?: number;
    quantProof?: QuantProof;
    quantDetails?: any;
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
  evictedAt?: number;
  evictionReason?: string;
  swappedWithSymbol?: string;
  h1Confirmed?: boolean;
  scoreComponents?: {
    priceBreakout: number;
    rsiBreakout: number;
    rsiDivergence: number;
    liquiditySweep: number;
    volumeChange: number;
  };
  canonicalEvidence?: any;
  visual_data?: SignalVisualData;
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
  timeframe: '4h' | '1h' | '1d' | '15m';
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
  assetType?: AssetType;
  assetClass?: AssetType;
  evictedSymbol: string;
  evictedScore: number;
  newSymbol: string;
  newScore: number;
  scoreDelta: number;
  reason: string;
  timestamp: number;
  formattedTime?: string;
  isProtectedBypassed?: boolean;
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
  stage: 'VOLUME_THRESHOLD' | 'MTF_MISMATCH' | 'MANDATORY_CRITERIA_UNMET' | 'FUNDAMENTAL_VETO';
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

export interface SocialIntelligenceItem {
  id: string;
  analyst: string;
  handle: string;
  avatar: string;
  trackRecordScore: number;
  threeMonthWinRate: number;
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
}



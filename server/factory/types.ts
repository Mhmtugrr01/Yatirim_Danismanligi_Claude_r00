/**
 * OLYMPUS AI INVESTMENT INTELLIGENCE FACTORY — CONTRACTS
 *
 * Design rules encoded here:
 * - Every data point carries source, status, timestamp and optional revision.
 * - Missing data is UNAVAILABLE, never a numeric fallback.
 * - Every claim must reference evidence ids.
 * - The CEO may narrate, but may not invent numbers or override risk.
 */

import type { SignalOpportunity, TrackedPerformance } from '../types';

export type AssetClass = 'US_EQUITY' | 'CRYPTO' | 'BIST' | 'COMMODITY' | 'MACRO';
export type DataStatus = 'VALID' | 'ESTIMATED' | 'UNAVAILABLE';
export type AgentTier = 'ECONOMY' | 'SPECIALIST' | 'PREMIUM';
export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type AuditSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type AuditCategory =
  | 'SAHTE_VERI'
  | 'HESAP_UYUMSUZ'
  | 'KURAL_IHLALI'
  | 'VERI_KALITESI'
  | 'UI_YANLIS';

export interface DataPoint {
  id: string;
  label: string;
  value: number | string | null;
  unit: string;
  status: DataStatus;
  source: string;
  sourceTier: 'PRIMARY' | 'SECONDARY' | 'DERIVED';
  asOf: number;
  publishedAt?: number;
  period?: string;
  revision?: number;
  consensus?: number | null;
  surprise?: number | null;
  staleAfterMs: number;
  note?: string;
}

export interface EvidenceRef {
  sourceId: string;
  label: string;
  value: number | string | null;
  asOf: number;
  status: DataStatus;
}

export interface AgentClaim {
  text: string;
  evidence: EvidenceRef[];
  confidence: number;
}

export interface AgentReport {
  agentId: string;
  agentName: string;
  tier: AgentTier;
  status: 'OK' | 'PARTIAL' | 'BLOCKED';
  summary: string;
  claims: AgentClaim[];
  risks: string[];
  dataGaps: string[];
  generatedAt: number;
}

export interface HistoricalAnalog {
  id: string;
  asset: string;
  label: string;
  startTime: number;
  endTime: number;
  similarity: number;
  matches: string[];
  differences: string[];
  forwardReturns: { horizonBars: number; returnPct: number }[];
  source: string;
}

export type ScenarioName = 'BASE' | 'BULL' | 'BEAR' | 'TAIL';
export type ScenarioHorizon = 'SHORT' | 'MEDIUM' | 'LONG';

export interface Scenario {
  id: string;
  name: ScenarioName;
  horizon: ScenarioHorizon;
  probability: number | null;
  probabilityRange?: [number, number] | null;
  expectedReturnPct?: number | null;
  returnRange?: [number, number] | null;
  conditions: string[];
  invalidators: string[];
  earlyWarnings: string[];
  assetImpacts: {
    assetClass: AssetClass;
    direction: 'POSITIVE' | 'NEGATIVE' | 'MIXED';
    magnitude: 'LOW' | 'MEDIUM' | 'HIGH';
    note: string;
  }[];
  evidence: EvidenceRef[];
  basis: 'ANALOG_FREQUENCY' | 'HEURISTIC' | 'INSUFFICIENT_DATA';
}

export interface CausalLink {
  from: string;
  to: string;
  expectedSign: 'POSITIVE' | 'NEGATIVE';
  observedCorrelation: number | null;
  status: 'CONSISTENT' | 'BROKEN' | 'INSUFFICIENT';
  note: string;
}

export interface CausalReport {
  generatedAt: number;
  links: CausalLink[];
  consistencyScore: number | null;
  brokenLinks: string[];
  alternativeExplanations: string[];
}

export interface PaperPerformance {
  generatedAt: number;
  positions: {
    symbol: string;
    direction: string;
    entry: number;
    current: number;
    returnPct: number;
    status: string;
  }[];
  equityReturnPct: number | null;
  benchmarkSymbol: string;
  benchmarkReturnPct: number | null;
  alphaPct: number | null;
  maxDrawdownPct: number | null;
  sampleSize: number;
  note: string;
}

export interface DataGate {
  assetClass: AssetClass;
  ready: boolean;
  missing: string[];
}

export interface AuditFinding {
  id: string;
  severity: AuditSeverity;
  category: AuditCategory;
  module: string;
  file?: string;
  line?: number;
  claim: string;
  evidence: string;
  expected: string;
  actual: string;
  fix: string;
  detectedAt: number;
}

export interface DatasetAudit {
  total: number;
  valid: number;
  estimated: number;
  unavailable: number;
  stale: number;
  unavailableRatio: number;
  points: DataPoint[];
  gaps: string[];
}

export interface RiskAssessment {
  approved: boolean;
  vetoed: boolean;
  reasons: string[];
  portfolioHeatPct: number | null;
  maxNewRiskPct: number;
  concentration: { key: string; count: number; note: string }[];
  correlations: { pair: string; value: number | null }[];
  drawdownR: number | null;
  killSwitch: boolean;
  killSwitchReasons: string[];
}

export interface Calibration {
  sampleSize: number;
  resolved: number;
  pending: number;
  directionalAccuracy: number | null;
  brierScore: number | null;
  avgReturnPct: number | null;
  maxDrawdownPct: number | null;
  note: string;
}

export interface CeoDecision {
  action: 'NO_ACTION' | 'RISK_ON' | 'RISK_OFF' | 'SELECTIVE';
  approvedSymbols: string[];
  blockedReasons: string[];
  maxNewRiskPct: number;
  riskVeto: boolean;
}

export interface CeoBriefing {
  id: string;
  generatedAt: number;
  trigger: 'STARTUP' | 'SCHEDULED' | 'EVENT' | 'MANUAL';
  modelTier: AgentTier;
  llmUsed: boolean;
  regime: Record<AssetClass, string>;
  marketDrivers: {
    primary: string[];
    secondary: string[];
    alternatives: string[];
    confidence: ConfidenceLevel;
  };
  pricedIn: string;
  narrative: string;
  scenarios: Scenario[];
  analogs: HistoricalAnalog[];
  counterExamples: HistoricalAnalog[];
  causal: CausalReport;
  paper: PaperPerformance;
  dataGate: DataGate[];
  marketAnchors: {
    SPX: number | null;
    BTC: number | null;
    GOLD: number | null;
    asOf: number;
  };
  skippedAgents: string[];
  agentReports: AgentReport[];
  decision: CeoDecision;
  risk: RiskAssessment;
  audit: {
    findings: AuditFinding[];
    critical: number;
    high: number;
    vetoed: boolean;
  };
  dataQuality: DatasetAudit;
  invalidators: string[];
  dissent: string[];
  confidence: {
    level: ConfidenceLevel;
    basis: string;
    sampleSize: number;
    calibration: Calibration;
  };
  disclaimer: string;
}

export interface Dataset {
  generatedAt: number;
  points: DataPoint[];
  macro: Record<string, DataPoint>;
  market: Record<string, DataPoint>;
  counts: Record<string, number>;
  signals: {
    all: SignalOpportunity[];
    active: SignalOpportunity[];
    curatedTop10: SignalOpportunity[];
    closed: SignalOpportunity[];
  };
  performance: TrackedPerformance;
  correlations: { pair: string; value: number | null }[];
  gaps: string[];
}

export interface FactoryEvent {
  id: string;
  detectedAt: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  kind: 'MACRO_SHIFT' | 'PRICE_SHIFT' | 'VOLATILITY_SHIFT' | 'REGIME_SHIFT';
  title: string;
  detail: string;
  evidence: EvidenceRef[];
}

export interface FactoryStatus {
  running: boolean;
  lastRunAt: number | null;
  lastTrigger: CeoBriefing['trigger'] | null;
  lastDurationMs: number | null;
  lastEvent: FactoryEvent | null;
  llmEnabled: boolean;
  nextScheduledAt: number | null;
}

export interface FactoryRunResult {
  briefing: CeoBriefing;
  skipped: boolean;
  reason?: string;
}

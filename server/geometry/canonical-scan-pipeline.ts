/**
 * CANONICAL PRODUCTION SCAN PIPELINE & CANDIDATE FUNNEL ENGINE
 * FAZ 10 — Single Canonical Scan Pipeline, Candidate Funnel & Evidenced Decision
 * 
 * KRİTİK ADLİ PRENSİPLER VE KIRMIZI ÇİZGİLER:
 * 
 * 1. Tek Canonical Üretim Hattı (Single Canonical Pipeline):
 *    Gerçek doğrulanmış kapalı mumlar → Onaylı pivotlar (Faz 4) → Dış-zarf çizgileri (Faz 5) →
 *    Kalıcı kaydedilmiş kırılım olayları (Faz 6) → M15 teyidi (Faz 6) → Skor (Faz 7) →
 *    Gerçek Stop (Faz 8) → T1/T2/T3 Hedefleri (Faz 8) → T2 Kalan Potansiyel (>=%10) & R:R (>=1.5) (Faz 8) →
 *    Canonical MTF Bağlamı (Faz 9) → Kalite Sıralamalı İlk 10.
 * 
 * 2. Eski Karar Yolunun Yetkisizleştirilmesi:
 *    Eski yapı-tespit ve rastgele trend çizgisi fonksiyonları fırsat kararı yetkisinden tamamen çıkarılmıştır.
 *    Tüm fırsat kararları YALNIZCA bu canonical pipeline üzerinden üretilir.
 * 
 * 3. Aday Havuzunun Korunması (Zero First-N Shortcuts):
 *    Tüm geçerli çizgi ve aday havuzu skor/hedef/MTF uygunluğuna kadar korunur.
 *    Dizinin ilk N elemanını almak, kod sırasına göre karar vermek KESİNLİKLE YASAKTIR.
 *    Seçim yalnız açık deterministik kalite sıralamasıyla yapılır.
 * 
 * 4. Kesin Aşama Kaydı & Huni (Forensic Stage Tracking):
 *    Aşamalar: UNIVERSE → DATA_READY → TF_ANALYZED → VALID_LINES → TOUCH_ARMED → CONFIRMED →
 *              SCORE_GTE_50 → VALID_STOP → VALID_TARGETS → T2_REMAINING_POTENTIAL_GTE_10 →
 *              T2_RR_GTE_1_5 → MTF_APPROVED → DEDUP_CLUSTERED → TOP_10.
 *    Huni yapay bir sayaçtan değil, gerçek aday durumlarından ve aşama kayıtlarından türetilir.
 *    Giren / Geçen / Reddedilen ve somut red sebepleri histogramı tutulur.
 *    Monotonluk Kuralı: Her aşamadaki geçen sayısı bir önceki aşamadan asla büyük olamaz.
 * 
 * 5. Kalıcı Kanıt Kaydı (canonical_scan_evidence Table):
 *    Her tam taramanın sonucu ayrı bir kanıt tablosuna yazılır ve yazma onayı (ACK) alınır.
 *    Yazma onayı gelmeden tarama "tamamlandı" sayılmaz.
 * 
 * 6. "Piyasa Sessiz" Sonucunun Doğruluğu:
 *    Kullanıcıya "Piyasa Sessiz" (Market Silence) mesajı YALNIZCA tüm veri kapıları başarıyla geçmiş,
 *    canlı üretim taraması yapılmış ve huni aşama aşama sıfırlandığı kanıtlandığında verilir.
 *    Aksi durumda "Pipeline Hatası" veya "Veri Altyapısı Hatası" bildirilir.
 */

import crypto from "crypto";
import {
  Timeframe,
  ActiveScanTimeframe,
  CanonicalCandle,
  OuterEnvelopeLine,
  ConfirmedPivot,
  ValidatedBreakoutCandidate,
  isValidatedBreakoutCandidate,
  CanonicalOpportunityScore,
  CanonicalStopResult,
  CanonicalTargetsResult,
  CanonicalRiskRewardEvaluation,
  CandidateMTFContextResult,
  HigherTimeframeContext,
  CanonicalFunnelStage,
  ORDERED_FUNNEL_STAGES,
  CanonicalCandidateStageRecord,
  CanonicalFunnelStageSummary,
  CanonicalCandidateOpportunity,
  CanonicalScanPipelineResult
} from "./types";
import { findCanonicalPivots } from "./canonical-pivot";
import { findCanonicalOuterEnvelopes } from "./outer-envelope";
import { evaluateBreakStateWithLedger } from "./breakout-engine";
import {
  calculateCanonicalOpportunityScore,
  CANONICAL_ELIGIBILITY_THRESHOLD
} from "./canonical-score";
import { finiteNumber } from "../utils/integrity";
import { calculateCanonicalStop } from "./canonical-stop";
import { calculateCanonicalTargets, evaluateCanonicalRiskReward } from "./canonical-targets";
import {
  validateTimeframeDataset,
  evaluateCandidateMTFContext,
  deriveTrendBiasFromCanonicalPivots
} from "./canonical-mtf";
import { insertScanEvidenceRecord, getActiveBreakEvent, CanonicalScanEvidenceRow } from "../sqlite-db";
import { confirmM15Entry } from "./m15-entry";

export const CANONICAL_SCAN_PIPELINE_VERSION = "FAZ_10_PIPELINE_V1.0";
export const CANONICAL_CONFIG_VERSION = "FAZ_10_CONFIG_V1.0";

export const TIMEFRAME_RANK_ORDER: Record<Timeframe, number> = {
  "4h": 5, // Primary intermediate swing setup timeframe
  "1d": 4, // Daily trend
  "1w": 3, // Weekly macro bias
  "1h": 2, // 1H entry timing
  "15m": 1 // 15m execution trigger
};

/**
 * FAZ 13 ASYMMETRIC RETURN RANKING COMPARATOR
 * 
 * Strict Hierarchical Tie-Breaker:
 * 1. T2 R:R azalan (descending)
 * 2. -> T2 güncel-fiyat kalan potansiyeli azalan (descending)
 * 3. -> T3 kalan potansiyeli azalan (descending)
 * 4. -> canonical skor azalan (descending)
 * 5. -> çizgi derecesi/kalitesi (grade) azalan (descending)
 * 6. -> teyit tazeliği (confirmedAt timestamp) azalan (newer first)
 * 7. -> TF önceliği (4h > 1d > 1w > 1h > 15m)
 * 8. -> sembol artan (alphabetical)
 * 9. -> olay kimliği artan (alphabetical)
 */
export function compareAsymmetricOpportunities(
  a: CanonicalCandidateOpportunity,
  b: CanonicalCandidateOpportunity
): number {
  // 1. T2 R:R azalan
  if (Math.abs(b.t2RiskRewardRatio - a.t2RiskRewardRatio) > 0.0001) {
    return b.t2RiskRewardRatio - a.t2RiskRewardRatio;
  }
  // 2. T2 güncel-fiyat kalan potansiyeli azalan
  if (Math.abs(b.t2RemainingPotentialPct - a.t2RemainingPotentialPct) > 0.0001) {
    return b.t2RemainingPotentialPct - a.t2RemainingPotentialPct;
  }
  // 3. T3 kalan potansiyeli azalan
  const aT3 = a.t3RemainingPotentialPct ?? 0;
  const bT3 = b.t3RemainingPotentialPct ?? 0;
  if (Math.abs(bT3 - aT3) > 0.0001) {
    return bT3 - aT3;
  }
  // 4. Canonical skor azalan
  if (b.overallScore !== a.overallScore) {
    return b.overallScore - a.overallScore;
  }
  // 5. Çizgi derecesi/kalitesi (grade) azalan
  const aGrade = a.lineGrade ?? (a.outerEnvelopeLine?.degree ?? a.outerEnvelopeLine?.touchCount ?? 2);
  const bGrade = b.lineGrade ?? (b.outerEnvelopeLine?.degree ?? b.outerEnvelopeLine?.touchCount ?? 2);
  if (bGrade !== aGrade) {
    return bGrade - aGrade;
  }
  // 6. Teyit tazeliği (confirmedAt timestamp) azalan
  const aFresh = a.confirmedAt ?? a.createdAt;
  const bFresh = b.confirmedAt ?? b.createdAt;
  if (bFresh !== aFresh) {
    return bFresh - aFresh;
  }
  // 7. TF önceliği (4h > 1d > 1w > 1h > 15m)
  const aTf = TIMEFRAME_RANK_ORDER[a.timeframe] ?? 0;
  const bTf = TIMEFRAME_RANK_ORDER[b.timeframe] ?? 0;
  if (bTf !== aTf) {
    return bTf - aTf;
  }
  // 8. Sembol artan (alphabetical)
  const symCmp = a.symbol.localeCompare(b.symbol);
  if (symCmp !== 0) {
    return symCmp;
  }
  // 9. Olay kimliği artan (alphabetical)
  return a.candidateId.localeCompare(b.candidateId);
}

export interface AssetCandleBundle {
  symbol: string;
  name: string;
  assetClass: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
  datasets: Partial<Record<Timeframe, CanonicalCandle[]>>;
  m15Candles?: CanonicalCandle[];
  isMarketClosed?: boolean;
  sourceProviders?: Partial<Record<Timeframe, string>>;
  fetchedAt?: number;
}

export interface CanonicalScanExecutionOptions {
  environment?: "production" | "test";
  scanType?: "PRODUCTION" | "TEST";
  macroEvidence?: any;
  exhaustionEvidence?: any;
  srFibEvidence?: any;
  customAtr?: number;
  verificationEvidence?: {
    buildVerified?: boolean;
    typecheckVerified?: boolean;
    zero_lookahead_verified?: boolean;
    dbIsolationVerified?: boolean;
    scoreRigorVerified?: boolean;
    targetsVerified?: boolean;
    mtfVerified?: boolean;
    backtestVerified?: boolean;
  };
}

/**
 * PRODUCTION PIPELINE: executeCanonicalScanPipeline
 */
export async function executeCanonicalScanPipeline(
  universe: AssetCandleBundle[],
  options: CanonicalScanExecutionOptions = {}
): Promise<CanonicalScanPipelineResult> {
  const startedAt = Date.now();
  const environment = options.environment || (process.env.NODE_ENV === "test" || process.env.OLYMPUS_ENV === "test" ? "test" : "production");
  const scanType = options.scanType || (environment === "test" ? "TEST" : "PRODUCTION");
  const universeFingerprint = universe.map((asset) => {
    const datasets: any = asset.datasets || {};
    const firstTf = Object.keys(datasets)[0];
    const candles = firstTf ? datasets[firstTf] : [];
    return `${asset.symbol}:${candles?.[0]?.time ?? 0}:${candles?.[candles.length - 1]?.time ?? 0}:${candles?.length ?? 0}`;
  }).join("|");
  // Content-hash scan id: same input => same id (replay). Evidence table upserts by scanId.
  const scanId = `scan-${crypto.createHash("sha256").update(`${environment}|${scanType}|${universeFingerprint}`).digest("hex").slice(0, 16)}`;

  const stageAuditTrail: CanonicalCandidateStageRecord[] = [];
  const rejectionHistogram: Record<string, number> = {};

  const recordStage = (
    stage: CanonicalFunnelStage,
    candidateId: string,
    symbol: string,
    timeframe: Timeframe,
    status: "PASSED" | "REJECTED",
    reason?: string,
    measuredValue?: number | string,
    requiredValue?: number | string,
    sourceIds: string[] = []
  ) => {
    stageAuditTrail.push({
      stage,
      candidateId,
      symbol,
      timeframe,
      status,
      reason,
      measuredValue,
      requiredValue,
      sourceIds,
      recordedAt: Date.now()
    });

    if (status === "REJECTED" && reason) {
      rejectionHistogram[reason] = (rejectionHistogram[reason] || 0) + 1;
    }
  };

  let breakEventsTotalCount = 0;
  let m15ConfirmedEventsCount = 0;
  let h1ConfirmedEventsCount = 0;
  const passedCandidatesByStage: Record<CanonicalFunnelStage, string[]> = {
    UNIVERSE: [],
    DATA_READY: [],
    TF_ANALYZED: [],
    VALID_LINES: [],
    TOUCH_ARMED: [],
    CONFIRMED: [],
    SCORE_GTE_50: [],
    VALID_STOP: [],
    VALID_TARGETS: [],
    T2_REMAINING_POTENTIAL_GTE_10: [],
    T2_RR_GTE_1_5: [],
    MTF_APPROVED: [],
    DEDUP_CLUSTERED: [],
    TOP_10: []
  };

  const rawOpportunities: CanonicalCandidateOpportunity[] = [];
  let providerHealthStatus: "HEALTHY" | "DEGRADED" | "CRITICAL" = "HEALTHY";
  let healthyDataCount = 0;

  // =========================================================================
  // STAGE 1: UNIVERSE INGESTION
  // =========================================================================
  for (const asset of universe) {
    passedCandidatesByStage.UNIVERSE.push(asset.symbol);
    recordStage("UNIVERSE", asset.symbol, asset.symbol, "1h", "PASSED", undefined, universe.length, 1, [asset.symbol]);
  }

  // =========================================================================
  // STAGE 2: DATA_READY & ISOLATED MULTI-TIMEFRAME EVALUATION
  // =========================================================================
  const timeframesToScan: ActiveScanTimeframe[] = ["1h", "4h", "1d", "1w"];

  for (const asset of universe) {
    const symbol = asset.symbol;
    const tfDatasets = asset.datasets;

    // Check if at least one timeframe has valid data
    let hasValidDataForAnyTf = false;
    for (const tf of timeframesToScan) {
      const rawCandles = tfDatasets[tf];
      if (rawCandles && rawCandles.length > 0) {
        const val = validateTimeframeDataset(tf, rawCandles);
        if (val.status === "VALID") {
          hasValidDataForAnyTf = true;
        }
      }
    }

    if (!hasValidDataForAnyTf) {
      recordStage(
        "DATA_READY",
        symbol,
        symbol,
        "1h",
        "REJECTED",
        "No timeframe met minimum closed bars requirement",
        0,
        50,
        [symbol]
      );
      continue;
    }

    healthyDataCount++;
    passedCandidatesByStage.DATA_READY.push(symbol);
    recordStage("DATA_READY", symbol, symbol, "1h", "PASSED", undefined, "VALID", "VALID", [symbol]);

    // Build Higher Timeframe Contexts for MTF Engine (Faz 9)
    const htfContextMap: Partial<Record<Timeframe, HigherTimeframeContext>> = {};
    for (const tf of ["4h", "1d", "1w"] as Timeframe[]) {
      const rawCandles = tfDatasets[tf];
      if (rawCandles && rawCandles.length > 0) {
        const val = validateTimeframeDataset(tf, rawCandles);
        if (val.status === "VALID") {
          const pResult = findCanonicalPivots(val.candles, symbol, tf);
          if (pResult.success) {
            const trend = deriveTrendBiasFromCanonicalPivots(pResult.pivots);
            const opposingDir = trend === "BULLISH" ? "DOWN" : "UP";
            const activeOpposing = await getActiveBreakEvent(symbol, tf, opposingDir);
            htfContextMap[tf] = {
              timeframe: tf,
              status: "VALID",
              trendBias: trend,
              activeOpposingBreakout: {
                exists: Boolean(activeOpposing && (activeOpposing.state === "CONFIRMED" || activeOpposing.state === "HOLD_OK" || activeOpposing.state === "MATURE")),
                eventId: activeOpposing?.eventId,
                direction: activeOpposing?.direction as any
              },
              evidenceTimestamp: val.candles[val.candles.length - 1].time
            };
          }
        }
      }
    }

    // Process each timeframe independently
    for (const tf of timeframesToScan) {
      const rawCandles = tfDatasets[tf];
      if (!rawCandles || rawCandles.length === 0) continue;

      const dataset = validateTimeframeDataset(tf, rawCandles);
      if (dataset.status !== "VALID") {
        recordStage(
          "TF_ANALYZED",
          `${symbol}:${tf}`,
          symbol,
          tf,
          "REJECTED",
          dataset.failureReason || `Dataset invalid for ${tf}`,
          dataset.closedBarCount,
          dataset.requiredBars,
          [symbol]
        );
        continue;
      }

      passedCandidatesByStage.TF_ANALYZED.push(`${symbol}:${tf}`);
      recordStage("TF_ANALYZED", `${symbol}:${tf}`, symbol, tf, "PASSED", undefined, dataset.closedBarCount, dataset.requiredBars, [symbol]);

      // Step A: Find Canonical Pivots (Faz 4)
      const pivotRes = findCanonicalPivots(dataset.candles, symbol, tf);
      if (!pivotRes.success || pivotRes.pivots.length < 2) {
        recordStage(
          "VALID_LINES",
          `${symbol}:${tf}`,
          symbol,
          tf,
          "REJECTED",
          "Insufficient canonical confirmed pivots (<2)",
          pivotRes.success ? pivotRes.pivots.length : 0,
          2,
          [symbol]
        );
        continue;
      }

      // Step B: Outer Envelope Lines (Faz 5)
      const envRes = findCanonicalOuterEnvelopes({
        symbol,
        timeframe: tf,
        candles: dataset.candles,
        pivots: pivotRes.pivots
      });

      if (!envRes.success || envRes.lines.length === 0) {
        recordStage(
          "VALID_LINES",
          `${symbol}:${tf}`,
          symbol,
          tf,
          "REJECTED",
          "No valid outer envelope lines satisfied noclip geometry",
          0,
          1,
          [symbol]
        );
        continue;
      }

      passedCandidatesByStage.VALID_LINES.push(`${symbol}:${tf}`);
      recordStage("VALID_LINES", `${symbol}:${tf}`, symbol, tf, "PASSED", undefined, envRes.lines.length, 1, envRes.lines.map((l) => l.id));

      const currentCandle = dataset.candles[dataset.candles.length - 1];
      const previousCandles = dataset.candles.slice(0, dataset.candles.length - 1);
      const measuredAtr = options.customAtr || pivotRes.atrSeries[pivotRes.atrSeries.length - 1];
      if (!measuredAtr || measuredAtr <= 0 || !Number.isFinite(measuredAtr)) {
        recordStage("VALID_LINES", `${symbol}:${tf}`, symbol, tf, "REJECTED", "ATR could not be computed from candle series or was non-positive", 0, 1, [symbol]);
        continue;
      }
      const atr = measuredAtr;

      // Step C: Evaluate Breakout Ledger & M15 Confirmation (Faz 6)
      for (const line of envRes.lines) {
        const candidateKey = `${symbol}:${tf}:${line.id}`;

        let ledgerEntry;
        try {
          ledgerEntry = await evaluateBreakStateWithLedger({
            line,
            currentCandle,
            previousCandles,
            m15Candles: asset.m15Candles || [],
            h1Candles: (asset.datasets["1h"] as any) || [],
            atr,
            toleranceFactor: 0.05,
            assetClass: asset.assetClass,
            isMarketClosed: asset.isMarketClosed
          });
        } catch (ledgerErr: any) {
          recordStage(
            "TOUCH_ARMED",
            candidateKey,
            symbol,
            tf,
            "REJECTED",
            `Ledger evaluation error: ${ledgerErr?.message || ledgerErr}`,
            "LEDGER_ERROR",
            "ARMED+",
            [line.id]
          );
          continue;
        }

        breakEventsTotalCount++;

        const isArmedOrBetter =
          ledgerEntry.state === "ARMED" ||
          ledgerEntry.state === "PIERCE" ||
          ledgerEntry.state === "CONFIRMED" ||
          ledgerEntry.state === "HOLD_OK" ||
          ledgerEntry.state === "RETEST_OK" ||
          ledgerEntry.state === "MATURE";

        if (!isArmedOrBetter) {
          recordStage("TOUCH_ARMED", candidateKey, symbol, tf, "REJECTED", `State is ${ledgerEntry.state}`, ledgerEntry.state, "ARMED+", [line.id]);
          continue;
        }

        passedCandidatesByStage.TOUCH_ARMED.push(candidateKey);
        recordStage("TOUCH_ARMED", candidateKey, symbol, tf, "PASSED", undefined, ledgerEntry.state, "ARMED+", [line.id]);

        const isConfirmedState =
          ledgerEntry.state === "CONFIRMED" ||
          ledgerEntry.state === "HOLD_OK" ||
          ledgerEntry.state === "RETEST_OK" ||
          ledgerEntry.state === "MATURE";

        // FAZ E: verifyH1EntryConfirmation is the sole authority for entry confirmation!
        // 1H primary timeframe: confirmed by closed H1 candle itself.
        // 4H/1D/1W: confirmed by closed H1 candle strictly after breakout observation.
        const isH1Confirmed =
          (ledgerEntry as any).h1ConfirmationState === "CONFIRMED" ||
          (tf === "1h" && isConfirmedState);

        if (!isConfirmedState || !isH1Confirmed) {
          const reason = !isConfirmedState
            ? `Breakout not confirmed on main TF (state: ${ledgerEntry.state})`
            : `H1 entry confirmation rejected (h1State: ${(ledgerEntry as any).h1ConfirmationState || "UNCONFIRMED"})`;
          recordStage("CONFIRMED", candidateKey, symbol, tf, "REJECTED", reason, ledgerEntry.state, "CONFIRMED", [ledgerEntry.eventId]);
          continue;
        }

        // 15m is the final entry-timing gate, not a signal timeframe.
        const m15Entry = await confirmM15Entry({
          symbol,
          assetClass: asset.assetClass,
          line,
          isBullish: line.direction === "RESISTANCE",
          currentBarIndex: dataset.candles.length - 1
        });
        if (!m15Entry.confirmed) {
          recordStage(
            "CONFIRMED",
            candidateKey,
            symbol,
            tf,
            "REJECTED",
            `M15 entry confirmation rejected (${m15Entry.status}): ${m15Entry.reason || "15m not beyond line"}`,
            m15Entry.status,
            "CONFIRMED",
            [ledgerEntry.eventId]
          );
          continue;
        }

        m15ConfirmedEventsCount++;
        h1ConfirmedEventsCount++;
        passedCandidatesByStage.CONFIRMED.push(candidateKey);
        recordStage("CONFIRMED", candidateKey, symbol, tf, "PASSED", undefined, `H1=CONFIRMED, M15=${m15Entry.status}`, "CONFIRMED", [ledgerEntry.eventId]);

        const candidate: ValidatedBreakoutCandidate = {
          ledgerEntry: ledgerEntry as any,
          envelopeLine: line,
          anchorCandle: currentCandle
        };

        if (!isValidatedBreakoutCandidate(candidate)) {
          recordStage("CONFIRMED", candidateKey, symbol, tf, "REJECTED", "Failed type-level validation gate", "INVALID", "VALID", [ledgerEntry.eventId]);
          continue;
        }

        // MTF evidence is needed by the C-13=B score (5p component); the
        // hard gate is still recorded later in funnel order.
        const mtfForScore: CandidateMTFContextResult = evaluateCandidateMTFContext(
          candidate,
          htfContextMap,
          asset.m15Candles
        );

        // Step D: Canonical Opportunity Score (C-13=B)
        const scoreResult: CanonicalOpportunityScore = calculateCanonicalOpportunityScore(candidate, {
          macroEvidence: options.macroEvidence,
          exhaustionEvidence: options.exhaustionEvidence,
          srFibEvidence: options.srFibEvidence,
          mtfApproved: !mtfForScore.isHardRejected
        });

        if (!scoreResult.isEligible) {
          recordStage(
            "SCORE_GTE_50",
            candidateKey,
            symbol,
            tf,
            "REJECTED",
            `Score ${scoreResult.overallScore} is below threshold ${CANONICAL_ELIGIBILITY_THRESHOLD} or price breakout gate failed`,
            scoreResult.overallScore,
            CANONICAL_ELIGIBILITY_THRESHOLD,
            [candidate.ledgerEntry.eventId]
          );
          continue;
        }

        passedCandidatesByStage.SCORE_GTE_50.push(candidateKey);
        recordStage("SCORE_GTE_50", candidateKey, symbol, tf, "PASSED", undefined, scoreResult.overallScore, CANONICAL_ELIGIBILITY_THRESHOLD, [candidate.ledgerEntry.eventId]);

        // Step E: Canonical Stop Calculation (Faz 8)
        const entryPrice = ledgerEntry.confirmedPrice || currentCandle.close;
        const candidateDirection = ledgerEntry.direction === "UP" ? "LONG" : "SHORT";
        const stopResult: CanonicalStopResult = calculateCanonicalStop({
          direction: candidateDirection,
          entryPrice,
          opposingPivots: pivotRes.pivots.filter((p) => (candidateDirection === "LONG" ? p.direction === "LOW" : p.direction === "HIGH")),
          ledgerInvalidationPrice: ledgerEntry.invalidationPrice,
          atr
        });

        if (!stopResult.valid || stopResult.stopPrice === null) {
          recordStage("VALID_STOP", candidateKey, symbol, tf, "REJECTED", stopResult.failureReason || "No authentic structural stop found", "NO_STOP", "VALID_STOP", [ledgerEntry.eventId]);
          continue;
        }

        passedCandidatesByStage.VALID_STOP.push(candidateKey);
        recordStage("VALID_STOP", candidateKey, symbol, tf, "PASSED", undefined, stopResult.stopPrice, "VALID_STOP", [stopResult.sourceId]);

        // Step F: Canonical Three Targets (Faz 8)
        const targetsResult: CanonicalTargetsResult = calculateCanonicalTargets({
          direction: candidateDirection,
          entryPrice,
          currentTfPivots: pivotRes.pivots,
          currentTf: tf,
          outerEnvelopeLines: envRes.lines
        });

        if (!targetsResult.valid || !targetsResult.t1 || !targetsResult.t2 || !targetsResult.t3) {
          recordStage("VALID_TARGETS", candidateKey, symbol, tf, "REJECTED", targetsResult.failureReason || "Could not resolve 3 authentic hierarchical targets", "INCOMPLETE_TARGETS", "3_TARGETS", [ledgerEntry.eventId]);
          continue;
        }

        passedCandidatesByStage.VALID_TARGETS.push(candidateKey);
        recordStage("VALID_TARGETS", candidateKey, symbol, tf, "PASSED", undefined, `${targetsResult.t1.price},${targetsResult.t2.price},${targetsResult.t3.price}`, "3_TARGETS", [targetsResult.t1.sourceId, targetsResult.t2.sourceId, targetsResult.t3.sourceId]);

        // Step G: T2 Remaining Potential (>=10%) and T2 R:R (>=1.5) (Faz 8)
        const rrEval: CanonicalRiskRewardEvaluation = evaluateCanonicalRiskReward({
          direction: candidateDirection,
          entryPrice,
          currentPrice: currentCandle.close,
          stopPrice: stopResult.stopPrice,
          targets: targetsResult
        });

        if (rrEval.t2RemainingPotentialPct < 10) {
          recordStage("T2_REMAINING_POTENTIAL_GTE_10", candidateKey, symbol, tf, "REJECTED", `T2 remaining potential ${rrEval.t2RemainingPotentialPct.toFixed(2)}% is below 10%`, rrEval.t2RemainingPotentialPct, 10, [ledgerEntry.eventId]);
          continue;
        }

        passedCandidatesByStage.T2_REMAINING_POTENTIAL_GTE_10.push(candidateKey);
        recordStage("T2_REMAINING_POTENTIAL_GTE_10", candidateKey, symbol, tf, "PASSED", undefined, rrEval.t2RemainingPotentialPct, 10, [ledgerEntry.eventId]);

        if (rrEval.t2RiskRewardRatio < 1.5) {
          recordStage("T2_RR_GTE_1_5", candidateKey, symbol, tf, "REJECTED", `T2 R:R ratio ${rrEval.t2RiskRewardRatio.toFixed(2)} is below 1.50`, rrEval.t2RiskRewardRatio, 1.5, [ledgerEntry.eventId]);
          continue;
        }

        passedCandidatesByStage.T2_RR_GTE_1_5.push(candidateKey);
        recordStage("T2_RR_GTE_1_5", candidateKey, symbol, tf, "PASSED", undefined, rrEval.t2RiskRewardRatio, 1.5, [ledgerEntry.eventId]);

        // Step H: Canonical MTF Context & Hard Rejection (Faz 9)
        const mtfRes: CandidateMTFContextResult = mtfForScore;

        if (mtfRes.isHardRejected) {
          recordStage("MTF_APPROVED", candidateKey, symbol, tf, "REJECTED", mtfRes.hardRejectionReason || "Hard rejected by active opposing breakout on higher timeframe", "HARD_REJECTED", "MTF_APPROVED", [ledgerEntry.eventId]);
          continue;
        }

        passedCandidatesByStage.MTF_APPROVED.push(candidateKey);
        recordStage("MTF_APPROVED", candidateKey, symbol, tf, "PASSED", undefined, mtfRes.isCounterTrend ? "COUNTER_TREND" : "ALIGNED", "MTF_APPROVED", [ledgerEntry.eventId]);

        const t3RemainingPotentialPct = Number(
          (candidateDirection === "LONG"
            ? ((targetsResult.t3.price - currentCandle.close) / currentCandle.close) * 100
            : ((currentCandle.close - targetsResult.t3.price) / currentCandle.close) * 100
          ).toFixed(2)
        );

        const defaultProvider = asset.assetClass === "CRYPTO" ? "Binance Spot Klines" : "Yahoo Finance Chart";
        const dataSourceProvider = asset.sourceProviders?.[tf] || defaultProvider;
        const lastClosedCandleTime = new Date(currentCandle.time).toISOString();

        rawOpportunities.push({
          candidateId: ledgerEntry.eventId,
          symbol,
          name: asset.name,
          timeframe: tf,
          direction: candidateDirection,
          entryPrice,
          currentPrice: currentCandle.close,
          stopPrice: stopResult.stopPrice,
          t1Price: targetsResult.t1.price,
          t2Price: targetsResult.t2.price,
          t3Price: targetsResult.t3.price,
          overallScore: scoreResult.overallScore,
          t2RemainingPotentialPct: rrEval.t2RemainingPotentialPct,
          t2RiskRewardRatio: rrEval.t2RiskRewardRatio,
          t3RemainingPotentialPct,
          lineGrade: line.degree ?? line.touchCount ?? 2,
          confirmedAt: ledgerEntry.confirmedTime ?? ledgerEntry.m15ConfirmTime ?? ledgerEntry.mainTfBreakTime ?? currentCandle.time,
          thesisKey: `${symbol}:${candidateDirection}:${tf}`,
          outerEnvelopeLine: line,
          mtfApproved: true,
          isCounterTrend: mtfRes.isCounterTrend,
          m15Confirmed: true,
          h1Confirmed: true,
          priceBreakoutConfirmed: scoreResult.components.priceBreakout === 45,
          scoreComponents: scoreResult.components,
          scoreEvidences: scoreResult.evidences,
          stopResult,
          targetsResult,
          mtfResult: mtfRes,
          createdAt: Date.now(),
          scanId,
          dataSourceProvider,
          lastClosedCandleTime,
          breakoutEventId: ledgerEntry.eventId
        });
      }
    }
  }

  // Assess Provider Health Status
  if (universe.length > 0) {
    const healthRatio = healthyDataCount / universe.length;
    if (healthRatio >= 0.8) {
      providerHealthStatus = "HEALTHY";
    } else if (healthRatio >= 0.4) {
      providerHealthStatus = "DEGRADED";
    } else {
      providerHealthStatus = "CRITICAL";
    }
  }

  // =========================================================================
  // STAGE 3: DEDUPLICATION & THESIS CLUSTERING (FAZ 13 CANONICAL DEDUP)
  // =========================================================================
  // "Aynı sembol+yön+aynı tez tekrarları tekilleştirilir; aynı sembolde farklı TF'de gerçekten farklı bir olay otomatik silinmez. Tekilleştirme kararı ve sebebi kaydedilir."
  const dedupByThesis = new Map<string, CanonicalCandidateOpportunity>();
  const sortedRawOpportunities = [...rawOpportunities].sort(compareAsymmetricOpportunities);

  for (const opp of sortedRawOpportunities) {
    const thesisKey = opp.thesisKey || `${opp.symbol}:${opp.direction}:${opp.timeframe}`;
    if (!dedupByThesis.has(thesisKey)) {
      dedupByThesis.set(thesisKey, opp);
    } else {
      const winner = dedupByThesis.get(thesisKey)!;
      const reason = `DEDUP_IDENTICAL_THESIS: Same symbol (${opp.symbol}), direction (${opp.direction}) and timeframe (${opp.timeframe}) duplicate superseded by higher-ranked candidate ${winner.candidateId} (T2 R:R ${winner.t2RiskRewardRatio} vs ${opp.t2RiskRewardRatio})`;
      recordStage(
        "DEDUP_CLUSTERED",
        opp.candidateId,
        opp.symbol,
        opp.timeframe,
        "REJECTED",
        reason,
        opp.t2RiskRewardRatio,
        winner.t2RiskRewardRatio,
        [opp.candidateId, winner.candidateId]
      );
    }
  }

  const eligibleCandidates = Array.from(dedupByThesis.values()).sort(compareAsymmetricOpportunities);
  for (const opp of eligibleCandidates) {
    passedCandidatesByStage.DEDUP_CLUSTERED.push(opp.symbol);
    recordStage("DEDUP_CLUSTERED", opp.candidateId, opp.symbol, opp.timeframe, "PASSED", undefined, opp.overallScore, 50, [opp.candidateId]);
  }

  // =========================================================================
  // STAGE 4: TOP 10 CURATION (RIGID ASYMMETRIC QUALITY RANKING)
  // =========================================================================
  // Top 10 strictly selected from eligible pool sorted by compareAsymmetricOpportunities
  const curatedTop10 = eligibleCandidates.slice(0, 10);
  for (const opp of curatedTop10) {
    passedCandidatesByStage.TOP_10.push(opp.symbol);
    recordStage("TOP_10", opp.candidateId, opp.symbol, opp.timeframe, "PASSED", undefined, opp.overallScore, 10, [opp.candidateId]);
  }

  // =========================================================================
  // STAGE 5: COMPUTE MONOTONIC CANDIDATE FUNNEL SUMMARIES
  // =========================================================================
  const stageSummaries: Partial<Record<CanonicalFunnelStage, CanonicalFunnelStageSummary>> = {};

  for (let i = 0; i < ORDERED_FUNNEL_STAGES.length; i++) {
    const stage = ORDERED_FUNNEL_STAGES[i];
    const prevStage = i > 0 ? ORDERED_FUNNEL_STAGES[i - 1] : null;

    const enteringCount = prevStage ? stageSummaries[prevStage]!.passedCount : universe.length;
    // Stage ids are symbol, symbol:tf, or symbol:tf:lineId.
    // The funnel is ASSET-level: count unique symbols so timeframe/candidate
    // granularity cannot create a false "passed > entering" violation.
    const passedSet = new Set(
      passedCandidatesByStage[stage].map((id) => String(id).split(":")[0])
    );
    // Strict invariant: passedCount must never exceed enteringCount (Global Rule 200)
    const rawPassed = passedSet.size;
    if (rawPassed > enteringCount) {
      throw new Error(
        `[FATAL FUNNEL INVARIANT VIOLATION] Stage "${stage}" passed count (${rawPassed}) exceeds entering count (${enteringCount}). Artificial count capping is forbidden.`
      );
    }
    const passedCount = rawPassed;
    const rejectedCount = Math.max(0, enteringCount - passedCount);

    const stageRejections: Record<string, number> = {};
    for (const record of stageAuditTrail) {
      if (record.stage === stage && record.status === "REJECTED" && record.reason) {
        stageRejections[record.reason] = (stageRejections[record.reason] || 0) + 1;
      }
    }

    stageSummaries[stage] = {
      stage,
      enteringCount,
      passedCount,
      rejectedCount,
      rejectionHistogram: stageRejections
    };
  }

  // Invariant verification: curatedTop10.length <= eligibleCandidates.length
  if (curatedTop10.length > eligibleCandidates.length) {
    throw new Error(`[FATAL INVARIANT VIOLATION] curatedTop10 count (${curatedTop10.length}) exceeds eligibleCandidates count (${eligibleCandidates.length})`);
  }

  const completedAt = Date.now();
  const marketSilenceJustified = eligibleCandidates.length === 0 && providerHealthStatus !== "CRITICAL";

  let scanStatus: "COMPLETED_WITH_OPPORTUNITIES" | "MARKET_SILENCE_CONFIRMED" | "PIPELINE_ERROR";
  if (eligibleCandidates.length > 0) {
    scanStatus = "COMPLETED_WITH_OPPORTUNITIES";
  } else if (marketSilenceJustified) {
    scanStatus = "MARKET_SILENCE_CONFIRMED";
  } else {
    scanStatus = "PIPELINE_ERROR";
  }

  // Stage Stage Counts JSON
  const funnelStageCounts: Record<string, { entering: number; passed: number; rejected: number }> = {};
  for (const stg of ORDERED_FUNNEL_STAGES) {
    funnelStageCounts[stg] = {
      entering: stageSummaries[stg]!.enteringCount,
      passed: stageSummaries[stg]!.passedCount,
      rejected: stageSummaries[stg]!.rejectedCount
    };
  }

  // =========================================================================
  // STAGE 6: PERSIST TO CANONICAL SCAN EVIDENCE TABLE (FULL WRITE ACK)
  // =========================================================================
  const evidenceRow: CanonicalScanEvidenceRow = {
    scanId,
    startedAt,
    completedAt,
    environment,
    scanType,
    universeCount: universe.length,
    providerHealthStatus,
    funnelStageCountsJson: JSON.stringify(funnelStageCounts),
    rejectionHistogramJson: JSON.stringify(rejectionHistogram),
    breakEventsCount: breakEventsTotalCount,
    m15ConfirmedEventsCount,
    h1ConfirmedEventsCount,
    eligibleCandidatesCount: eligibleCandidates.length,
    curatedTop10Count: curatedTop10.length,
    engineVersion: CANONICAL_SCAN_PIPELINE_VERSION,
    configVersion: CANONICAL_CONFIG_VERSION,
    scanStatus,
    marketSilenceJustified: marketSilenceJustified ? 1 : 0,
    fullEvidencePayloadJson: JSON.stringify({
      curatedTop10Ids: curatedTop10.map((c) => c.candidateId),
      eligibleCandidateIds: eligibleCandidates.map((c) => c.candidateId),
      curatedTop10: curatedTop10.map((c) => ({
        candidateId: c.candidateId,
        symbol: c.symbol,
        direction: c.direction,
        timeframe: c.timeframe,
        overallScore: c.overallScore,
        entryPrice: c.entryPrice,
        currentPrice: c.currentPrice,
        stopPrice: c.stopPrice,
        t1Price: c.t1Price,
        t2Price: c.t2Price,
        t3Price: c.t3Price,
        t2RemainingPotentialPct: c.t2RemainingPotentialPct,
        t2RiskRewardRatio: c.t2RiskRewardRatio,
        h1Confirmed: c.h1Confirmed ?? c.m15Confirmed,
        m15Confirmed: c.m15Confirmed,
        mtfApproved: c.mtfApproved,
        isCounterTrend: c.isCounterTrend,
        priceBreakoutConfirmed: c.priceBreakoutConfirmed ?? (c.scoreComponents?.priceBreakout === 45),
        scoreComponents: c.scoreComponents,
        scoreEvidences: c.scoreEvidences,
        stopResult: { sourceType: c.stopResult?.sourceType },
        targetsResult: { valid: c.targetsResult?.valid }
      })),
      eligibleCandidates: eligibleCandidates.map((c) => ({
        candidateId: c.candidateId,
        symbol: c.symbol,
        direction: c.direction,
        timeframe: c.timeframe,
        overallScore: c.overallScore,
        stopPrice: c.stopPrice,
        t1Price: c.t1Price,
        t2Price: c.t2Price,
        t3Price: c.t3Price,
        t2RemainingPotentialPct: c.t2RemainingPotentialPct,
        t2RiskRewardRatio: c.t2RiskRewardRatio,
        h1Confirmed: c.h1Confirmed ?? c.m15Confirmed,
        m15Confirmed: c.m15Confirmed,
        mtfApproved: c.mtfApproved,
        priceBreakoutConfirmed: c.priceBreakoutConfirmed ?? (c.scoreComponents?.priceBreakout === 45),
        scoreComponents: c.scoreComponents,
        scoreEvidences: c.scoreEvidences
      })),
      verificationEvidence: options.verificationEvidence || {},
      options
    })
  };

  try {
    await insertScanEvidenceRecord(evidenceRow);
  } catch (err: any) {
    throw new Error(`[FATAL WRITE ACK ERROR] Failed to persist canonical scan evidence: ${err?.message || err}`);
  }

  return {
    scanId,
    startedAt,
    completedAt,
    environment,
    scanType,
    universeCount: universe.length,
    providerHealthStatus,
    stageSummaries: stageSummaries as Record<CanonicalFunnelStage, CanonicalFunnelStageSummary>,
    rejectionHistogram,
    breakEventsCount: breakEventsTotalCount,
    m15ConfirmedEventsCount,
    h1ConfirmedEventsCount,
    eligibleCandidates,
    curatedTop10,
    engineVersion: CANONICAL_SCAN_PIPELINE_VERSION,
    configVersion: CANONICAL_CONFIG_VERSION,
    scanStatus,
    marketSilenceJustified,
    stageAuditTrail
  };
}

/**
 * Adapter function to seamlessly map CanonicalCandidateOpportunity to SignalOpportunity
 * for presentation layer, telemetry and position tracker while strictly preserving
 * the canonical decision source.
 */
export function canonicalOpportunityToSignalOpportunity(
  canonical: CanonicalCandidateOpportunity,
  assetClass: any = "crypto",
  scanMeta?: { origin?: 'LIVE_SCAN' | 'ORACLE_DEEP_DIVE'; scanId?: string; scanCompletedAt?: number }
): any {
  const direction = canonical.direction;
  const isLong = direction === "LONG";
  const entry = canonical.entryPrice;
  const current = canonical.currentPrice;
  const stop = canonical.stopPrice;
  const t1 = canonical.t1Price;
  const t2 = canonical.t2Price;
  const t3 = canonical.t3Price;

  const t1Pct = isLong ? ((t1 - entry) / entry) * 100 : ((entry - t1) / entry) * 100;
  const t2Pct = isLong ? ((t2 - entry) / entry) * 100 : ((entry - t2) / entry) * 100;
  const t3Pct = isLong ? ((t3 - entry) / entry) * 100 : ((entry - t3) / entry) * 100;

  const riskDistance = Math.abs(entry - stop);
  const rr1 = riskDistance > 0 ? +(Math.abs(t1 - entry) / riskDistance).toFixed(2) : 1.0;
  const rr2 = canonical.t2RiskRewardRatio;
  const rr3 = riskDistance > 0 ? +(Math.abs(t3 - entry) / riskDistance).toFixed(2) : 3.0;

  // 135-point scale, not percentages: A+ >= 110, A >= 90.
  const confidenceLabel =
    canonical.overallScore >= 110
      ? "YÜKSEK KALİTE (A+)"
      : canonical.overallScore >= 90
      ? "STANDART KURULUM (A)"
      : "DİKKATLİ / KARŞI TREND (B)";

  // Real canonical evidence only. No hardcoded RSI/volume/sweep values.
  const sc = canonical.scoreComponents;
  const ev: any = canonical.scoreEvidences || {};
  const priceEv = ev.priceBreakout?.value || {};
  const rsiEv = ev.rsiBreakout?.value || ev.rsi?.value || {};
  const divEv = ev.rsiDivergence?.value || {};
  const sweepEv = ev.liquiditySweep?.value || ev.sweep?.value || {};
  const volEv = ev.volumeChange?.value || ev.volume?.value || {};
  const macroEv = ev.macro?.value || {};
  const hasPrice = sc?.priceBreakout === 45 || canonical.priceBreakoutConfirmed === true;
  const rsiComponent = finiteNumber(sc?.rsi);
  const legacyRsiBreakout = finiteNumber(sc?.rsiBreakout);
  const legacyRsiDivergence = finiteNumber(sc?.rsiDivergence);
  const hasRsi =
    rsiComponent !== null
      ? rsiComponent > 0
      : (legacyRsiBreakout !== null && legacyRsiBreakout > 0) ||
        (legacyRsiDivergence !== null && legacyRsiDivergence > 0);
  const sweepComponent = finiteNumber(sc?.liquiditySweep);
  const sweepLevel = finiteNumber(sweepEv.sweptLevel);
  const sweepWick = finiteNumber(sweepEv.wickPrice);
  const hasSweep =
    sweepComponent !== null && sweepComponent > 0 && sweepLevel !== null && sweepWick !== null;
  const rsiValue = finiteNumber(rsiEv.rsiValue);
  const divergenceType = String(divEv.divergenceType || rsiEv.divergenceType || "NONE");
  const volumeRatio = finiteNumber(volEv.volumeRatio);
  const macroConfirmed = Boolean(macroEv.passed);
  const breakoutLevel = Number(priceEv.confirmedPrice ?? priceEv.piercePrice ?? entry);

  return {
    id: canonical.candidateId,
    symbol: canonical.symbol,
    name: canonical.name,
    assetType: assetClass,
    direction: canonical.direction,
    entryZone: {
      min: Math.min(entry, current),
      max: Math.max(entry, current),
      currentPrice: current,
      entryType: "MARKET_PRICE"
    },
    invalidationLevel: stop,
    targets: {
      t1: { price: t1, percentage: +t1Pct.toFixed(2), rr: rr1, allocation: 30 },
      t2: { price: t2, percentage: +t2Pct.toFixed(2), rr: rr2, allocation: 40 },
      t3: { price: t3, percentage: +t3Pct.toFixed(2), rr: rr3, allocation: 30 }
    },
    overallScore: canonical.overallScore,
    confidenceLabel,
    primaryTimeframe: canonical.timeframe,
    riskRewardRatio: canonical.t2RiskRewardRatio,
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: hasRsi,
      bodyStructureBreak: hasPrice,
      liquiditySweep: hasSweep,
      fvgZoneConfirmed: false,
      mtfHierarchyAligned: Boolean(canonical.mtfApproved) && !canonical.isCounterTrend
    },
    quantDetails: {
      h4Rsi: rsiValue,
      divergenceType,
      sweepLevel,
      chochLevel: breakoutLevel,
      fvgRange: [0, 0],
      volumeSurgeRatio: volumeRatio,
      ema21: 0,
      ema50: 0
    },
    macroConfirmation: {
      confirmed: macroConfirmed,
      note: macroConfirmed
        ? "Kanonik makro kanıt mevcut."
        : "Makro kanıt bu sinyalde yok (canonical skorun parçası değil).",
      warningFlag: !canonical.mtfApproved
    },
    fundamentalVeto: {
      vetoed: false,
      riskLevel: "MEDIUM",
      eventsFound: ["Temel analiz kaynağı bağlı değil"],
      suggestedSizeAdjustment: 1.0
    },
    historicalSimilarity: {
      totalAnalyzed: 0,
      similarSetupsFound: 0,
      bullishOutcomes: 0,
      bearishOutcomes: 0,
      winRatioText: "Yetersiz Veri",
      averageReturn: 0,
      matches: [],
      summaryNote: "Canonical Pipeline"
    },
    executiveSummaryTr: `Canonical ${canonical.timeframe} dış-zarf kırılımı onaylandı. Skor: ${canonical.overallScore}/135. T2 Kalan Potansiyel: %${canonical.t2RemainingPotentialPct.toFixed(1)}, T2 R:R: ${canonical.t2RiskRewardRatio.toFixed(2)}.`,
    orchestratorSynthesis: `FAZ 10 Canonical Üretim Hattı tarafından doğrulanmıştır. Stop seviyesi gerçek karşıt pivot ve kanonik geçersizlik kanıtına dayalıdır.`,
    visual_data: {
      timeframe: canonical.timeframe,
      bos: {
        detected: hasPrice,
        level: breakoutLevel,
        breakTime: Number(canonical.confirmedAt ?? canonical.createdAt),
        breakPrice: breakoutLevel,
        direction: canonical.direction,
        isBodyClose: hasPrice
      },
      sweep: {
        detected: hasSweep,
        sweptLevel: hasSweep ? sweepLevel : 0,
        sweepWickPrice: hasSweep ? sweepWick : 0,
        type: canonical.direction === "LONG" ? "BULLISH_SWEEP" : "BEARISH_SWEEP",
        sweepTime: Number(ev.liquiditySweep?.sourceTime ?? canonical.confirmedAt ?? canonical.createdAt),
        isMajorEqualSweep: Boolean(sweepEv.isMajorEqualSweep),
        reactionConfirmed: Boolean(sweepEv.reactionConfirmed)
      },
      fvg: {
        detected: false,
        top: 0,
        bottom: 0,
        midpoint: 0,
        retestCount: 0,
        mitigated: false
      },
      rsi: {
        divergenceType,
        triggerOffset: 0,
        pivot1Price: 0,
        pivot2Price: 0,
        pivot1Rsi: 0,
        pivot2Rsi: 0
      },
      invalidationLevel: stop,
      targets: { t1, t2, t3 }
    },
    createdAt: canonical.createdAt,
    status: "PENDING",
    initialPrice: entry,
    currentPrice: current,
    t2RemainingPotentialPct: canonical.t2RemainingPotentialPct,
    t2RiskRewardRatio: canonical.t2RiskRewardRatio,
    m15Confirmed: canonical.m15Confirmed,
    h1Confirmed: canonical.h1Confirmed ?? canonical.m15Confirmed,
    mtfApproved: canonical.mtfApproved,
    isCounterTrend: canonical.isCounterTrend,
    scoreComponents: canonical.scoreComponents,
    canonicalEvidence: canonical.scoreEvidences,
    stopResult: canonical.stopResult,
    targetsResult: canonical.targetsResult,
    mtfResult: canonical.mtfResult,
    provenance: {
      origin: scanMeta?.origin || 'LIVE_SCAN',
      scanId: scanMeta?.scanId || canonical.scanId,
      scanCompletedAt: scanMeta?.scanCompletedAt || canonical.createdAt,
      dataSourceProvider: canonical.dataSourceProvider || (assetClass === 'crypto' ? 'Binance Spot Klines' : 'Yahoo Finance Chart'),
      lastClosedCandleTime: canonical.lastClosedCandleTime || (canonical.confirmedAt ? new Date(canonical.confirmedAt).toISOString() : undefined),
      breakoutEventId: canonical.breakoutEventId || canonical.candidateId,
      timeframeAnalyzed: canonical.timeframe
    }
  };
}

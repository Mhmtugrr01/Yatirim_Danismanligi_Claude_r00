/**
 * CANONICAL MULTI-TIMEFRAME (MTF) CONTEXT & INDEPENDENT DISCOVERY ENGINE
 * FAZ 9 — Canonical Higher Timeframe Context & Independent Timeframe Discovery
 * 
 * KRİTİK ADLİ PRENSİPLER VE KIRMIZI ÇİZGİLER:
 * 
 * 1. Bağımsız Keşif & Hata İzolasyonu (Independent Discovery):
 *    Her zaman dilimi (15m, 1h, 4h, 1d, 1w) kendi veri seti ve kendi canonical çizgi/olay
 *    zinciriyle bağımsız aday keşfeder. Bir TF'nin veri hatası veya eksikliği, diğer TF adaylarını
 *    asla otomatik olarak öldürmez (Promise.allSettled / bağımsız sonuç toplama).
 * 
 * 2. Asgari Geçmiş Yapılandırması (Config Contract):
 *    - 15m >= 50 kapalı bar
 *    - 1h  >= 1000 kapalı bar
 *    - 4h  >= 750 kapalı bar
 *    - 1d  >= 500 kapalı bar
 *    - 1w  >= 260 kapalı bar
 *    Sağlayıcı bunları veremiyorsa gerçek dönen bar sayısı/durumu raporlanır ve YALNIZCA O TF
 *    "DATA_INSUFFICIENT_HISTORY" durumuna geçer; başka TF'nin verisiyle DOLDURULMAZ (No borrowing).
 * 
 * 3. MTF Yalnız Onaylı Kırılım Adayı + TF Bağlamı Tüketir:
 *    İçinde ikinci bir pivot/trend-çizgisi/yapı-kırılımı algoritması veya eski yapı-tespit
 *    fonksiyonuyla YENİDEN KEŞİF KESİNLİKLE YASAKTIR. Yalnız Faz 4 pivotları, Faz 5 dış-zarfı
 *    ve Faz 6 ledger olayları tüketilir.
 * 
 * 4. M15 Kanıtının Özgünlüğü (Zero-Substitution Rule):
 *    M15 teyit alanı YALNIZ gerçek M15 kanıtı taşır. H1 sonucu M15 adıyla TEMSİL EDİLEMEZ.
 *    M15 ile onaylanmış bir üst-TF adayı, yalnızca H1 kapanış teyidi bulunmadığı için REDDEDİLEMEZ.
 * 
 * 5. Üst-TF Trend Durumu vs. Sert Red Kuralı (Hard Rejection vs Counter-Trend):
 *    Yalnızca üst TF'nin genel trend durumu (örn. 1W ayı piyasası) SERT RED SEBEBİ DEĞİLDİR.
 *    Sert red YALNIZCA karşıt yönde gerçek, onaylı, terminal olmayan (CONFIRMED/HOLD_OK/RETEST_OK),
 *    geçersizlik seviyesi ihlal edilmemiş ve daha yeni bir ters dönüşle geçersiz kılınmamış aktif
 *    bir olay varsa uygulanır. Aksi durum "karşıt-trend" (counter-trend) bağlamı olarak etiketlenir, red olmaz.
 * 
 * 6. Bilinmeyen Kanıtların Yansızlığı (Nullity != Positive Alignment):
 *    Bilinmeyen H1/üst-TF/makro kanıtı "hizalı" veya belirli bir yön VARSAYILMAZ; "UNKNOWN" durumu korunur.
 *    Bir alanın yokluğu asla olumlu hizalanma anlamına gelmez.
 * 
 * 7. Ana Zaman Dilimi Değişmezliği (Immutability of Native Timeframe):
 *    Bir adayın ana zaman dilimi açık ve değişmezdir; MTF/skor/stop-hedef bu TF'yi sessizce
 *    4h'e veya başka bir TF'ye ÇEVİREMEZ.
 */

import {
  Timeframe,
  CanonicalCandle,
  ConfirmedPivot,
  OuterEnvelopeLine,
  ValidatedBreakoutCandidate,
  BreakoutEventLedgerEntry,
  BreakoutState,
  MTFTrendBias,
  MTFContextStatus,
  TimeframeCandleDataset,
  TimeframeDiscoveryResult,
  MultiTimeframeDiscoverySummary,
  HigherTimeframeContext,
  CandidateMTFContextResult
} from "./types";
import { requireFinite } from "../utils/integrity";
import { findCanonicalPivots } from "./canonical-pivot";
import { findCanonicalOuterEnvelopes } from "./outer-envelope";
import { evaluateBreakStateWithLedger } from "./breakout-engine";

export const CANONICAL_MTF_ENGINE_VERSION = "FAZ_9_MTF_V1.0";

/**
 * Zorunlu Asgari Kapalı Bar Gereksinimi (Config Contract)
 */
export const MIN_CLOSED_BARS_REQUIREMENT: Record<Timeframe, number> = {
  "15m": 50,
  "1h": 1000,
  "4h": 750,
  "1d": 500,
  "1w": 260
};

/**
 * Doğrusal Zaman Dilimi Hiyerarşisi (Düşükten yükseğe)
 */
export const TIMEFRAME_HIERARCHY_ORDER: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"];

export function getHigherTimeframes(currentTf: Timeframe): Timeframe[] {
  const currentIdx = TIMEFRAME_HIERARCHY_ORDER.indexOf(currentTf);
  if (currentIdx < 0 || currentIdx >= TIMEFRAME_HIERARCHY_ORDER.length - 1) {
    return [];
  }
  return TIMEFRAME_HIERARCHY_ORDER.slice(currentIdx + 1);
}

/**
 * 1. BİR ZAMAN DİLİMİNİN VERİ KÜMESİNİ DOĞRULA (Sıfır Sahte Veri)
 */
export function validateTimeframeDataset(
  timeframe: Timeframe,
  candles: CanonicalCandle[]
): TimeframeCandleDataset {
  const requiredBars = MIN_CLOSED_BARS_REQUIREMENT[timeframe];
  if (!candles || !Array.isArray(candles) || candles.length === 0) {
    return {
      timeframe,
      candles: [],
      closedBarCount: 0,
      actualBarsReceived: 0,
      requiredBars,
      status: "DATA_UNAVAILABLE",
      failureReason: `Candle dataset for ${timeframe} is empty or null`
    };
  }

  // Count closed bars strictly
  const closedBars = candles.filter((c) => c.isClosed !== false);
  const closedCount = closedBars.length;

  if (closedCount < requiredBars) {
    return {
      timeframe,
      candles,
      closedBarCount: closedCount,
      actualBarsReceived: candles.length,
      requiredBars,
      status: "DATA_INSUFFICIENT_HISTORY",
      failureReason: `Insufficient history for ${timeframe}: received ${closedCount} closed bars, minimum required is ${requiredBars}`
    };
  }

  return {
    timeframe,
    candles,
    closedBarCount: closedCount,
    actualBarsReceived: candles.length,
    requiredBars,
    status: "VALID"
  };
}

/**
 * 2. TEK ZAMAN DİLİMİNDE BAĞIMSIZ ADAY KEŞFİ (Isolated Timeframe Discovery)
 * 
 * Verilen TF'nin kendi veri seti üzerinde:
 * - Faz 4 kanonik pivotları bulur
 * - Faz 5 kanonik dış-zarf çizgilerini üretir
 * - Faz 6 breakout motoru ile M15 teyidiyle kırılımları değerlendirir
 * - Onaylı adayları döner
 */
export async function discoverCandidatesForTimeframe(
  symbol: string,
  timeframe: Timeframe,
  dataset: TimeframeCandleDataset,
  m15Candles?: CanonicalCandle[],
  options?: {
    atr?: number;
    assetClass?: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
    isMarketClosed?: boolean;
  }
): Promise<TimeframeDiscoveryResult> {
  // If dataset has insufficient history or data unavailable, fail ONLY this timeframe cleanly
  if (dataset.status !== "VALID") {
    return {
      timeframe,
      status: dataset.status,
      closedBarCount: dataset.closedBarCount,
      candidates: [],
      ledgerEntries: [],
      envelopeLines: [],
      failureReason: dataset.failureReason
    };
  }

  try {
    const candles = dataset.candles;
    // Step 1: Find canonical pivots (Faz 4)
    const pivotResult = findCanonicalPivots(candles, symbol, timeframe);
    if (!pivotResult.success) {
      const errReason = "errorMessage" in pivotResult ? (pivotResult as any).errorMessage : "Unknown error";
      return {
        timeframe,
        status: "DATA_UNAVAILABLE",
        closedBarCount: dataset.closedBarCount,
        candidates: [],
        ledgerEntries: [],
        envelopeLines: [],
        failureReason: `Pivot detection failed for ${timeframe}: ${errReason}`
      };
    }

    const pivots = pivotResult.pivots;
    if (pivots.length < 2) {
      return {
        timeframe,
        status: "VALID",
        closedBarCount: dataset.closedBarCount,
        candidates: [],
        ledgerEntries: [],
        envelopeLines: []
      };
    }

    // Step 2: Generate canonical outer envelope lines (Faz 5)
    const envelopeResult = findCanonicalOuterEnvelopes({
      symbol,
      timeframe,
      candles,
      pivots
    });
    if (!envelopeResult.success) {
      return {
        timeframe,
        status: "VALID",
        closedBarCount: dataset.closedBarCount,
        candidates: [],
        ledgerEntries: [],
        envelopeLines: []
      };
    }

    const envelopeLines = envelopeResult.lines;
    const currentCandle = candles[candles.length - 1];
    const previousCandles = candles.slice(0, candles.length - 1);
    const measuredAtr = options?.atr || pivotResult.atrSeries[pivotResult.atrSeries.length - 1];
    if (!measuredAtr || measuredAtr <= 0 || !Number.isFinite(measuredAtr)) {
      return {
        timeframe,
        status: "DATA_INSUFFICIENT_HISTORY",
        failureReason: "ATR could not be computed from candle series or was non-positive",
        closedBarCount: dataset.closedBarCount,
        candidates: [],
        ledgerEntries: [],
        envelopeLines: []
      };
    }
    const atr = measuredAtr;

    const candidates: ValidatedBreakoutCandidate[] = [];
    const ledgerEntries: BreakoutEventLedgerEntry[] = [];

    // Step 3: Evaluate each envelope line against breakout ledger engine (Faz 6)
    for (const line of envelopeLines) {
      const ledgerEntry = await evaluateBreakStateWithLedger({
        line,
        currentCandle,
        previousCandles,
        m15Candles: m15Candles || [],
        atr,
        toleranceFactor: 0.05,
        assetClass: options?.assetClass,
        isMarketClosed: options?.isMarketClosed
      });

      ledgerEntries.push(ledgerEntry);

      // Gate: Only candidates with CONFIRMED state and M15 CONFIRMED qualify as ValidatedBreakoutCandidate
      const isConfirmedState =
        ledgerEntry.state === "CONFIRMED" ||
        ledgerEntry.state === "HOLD_OK" ||
        ledgerEntry.state === "RETEST_OK" ||
        ledgerEntry.state === "MATURE";

      // If timeframe is 15m, M15 confirmation is NOT_APPLICABLE or CONFIRMED natively
      const isM15Eligible =
        timeframe === "15m"
          ? ledgerEntry.m15ConfirmationState === "CONFIRMED" ||
            ledgerEntry.m15ConfirmationState === "NOT_APPLICABLE"
          : ledgerEntry.m15ConfirmationState === "CONFIRMED";

      if (isConfirmedState && isM15Eligible) {
        candidates.push({
          ledgerEntry: ledgerEntry as any,
          envelopeLine: line,
          anchorCandle: currentCandle
        });
      }
    }

    return {
      timeframe,
      status: "VALID",
      closedBarCount: dataset.closedBarCount,
      candidates,
      ledgerEntries,
      envelopeLines
    };
  } catch (error: any) {
    return {
      timeframe,
      status: "DATA_UNAVAILABLE",
      closedBarCount: dataset.closedBarCount,
      candidates: [],
      ledgerEntries: [],
      envelopeLines: [],
      failureReason: `Discovery failed with exception for ${timeframe}: ${error?.message || error}`
    };
  }
}

/**
 * 3. ÇOKLU ZAMAN DİLİMİ BAĞIMSIZ KEŞİF ORKESTRASYONU (Isolated Multi-TF Discovery)
 * 
 * Her TF tamamen bağımsız çalışır. Bir TF'deki veri yetersizliği diğerlerini ASLA öldürmez.
 */
export async function runMultiTimeframeIndependentDiscovery(
  symbol: string,
  datasets: Partial<Record<Timeframe, CanonicalCandle[]>>,
  m15CandlesForVerification?: CanonicalCandle[],
  options?: {
    assetClass?: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
    isMarketClosed?: boolean;
  }
): Promise<MultiTimeframeDiscoverySummary> {
  const allTimeframes: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"];
  const timeframeResults: Partial<Record<Timeframe, TimeframeDiscoveryResult>> = {};

  const successfulTimeframes: Timeframe[] = [];
  const insufficientHistoryTimeframes: Timeframe[] = [];
  const failedTimeframes: Timeframe[] = [];
  let totalCandidatesFound = 0;

  // Process all timeframes in parallel with full isolation (Promise.allSettled)
  const discoveryTasks = allTimeframes.map(async (tf) => {
    const rawCandles = datasets[tf] || [];
    const validatedDataset = validateTimeframeDataset(tf, rawCandles);

    if (validatedDataset.status === "DATA_INSUFFICIENT_HISTORY") {
      return {
        tf,
        result: {
          timeframe: tf,
          status: validatedDataset.status,
          closedBarCount: validatedDataset.closedBarCount,
          candidates: [],
          ledgerEntries: [],
          envelopeLines: [],
          failureReason: validatedDataset.failureReason
        } as TimeframeDiscoveryResult
      };
    }

    if (validatedDataset.status !== "VALID") {
      return {
        tf,
        result: {
          timeframe: tf,
          status: validatedDataset.status,
          closedBarCount: 0,
          candidates: [],
          ledgerEntries: [],
          envelopeLines: [],
          failureReason: validatedDataset.failureReason
        } as TimeframeDiscoveryResult
      };
    }

    // Run isolated discovery for this TF
    const res = await discoverCandidatesForTimeframe(
      symbol,
      tf,
      validatedDataset,
      m15CandlesForVerification,
      options
    );
    return { tf, result: res };
  });

  const settled = await Promise.allSettled(discoveryTasks);

  for (const item of settled) {
    if (item.status === "fulfilled") {
      const { tf, result } = item.value;
      timeframeResults[tf] = result;
      if (result.status === "VALID") {
        successfulTimeframes.push(tf);
        totalCandidatesFound += result.candidates.length;
      } else if (result.status === "DATA_INSUFFICIENT_HISTORY") {
        insufficientHistoryTimeframes.push(tf);
      } else {
        failedTimeframes.push(tf);
      }
    } else {
      // In case of an unexpected promise rejection, map to DATA_UNAVAILABLE without crashing others
      failedTimeframes.push("1h"); // generic fail fallback
    }
  }

  return {
    symbol,
    discoveryTimestamp: Date.now(),
    timeframeResults: timeframeResults as Record<Timeframe, TimeframeDiscoveryResult>,
    totalCandidatesFound,
    successfulTimeframes,
    insufficientHistoryTimeframes,
    failedTimeframes
  };
}

/**
 * 4. ÜST ZAMAN DİLİMİ BAĞLAMININ TÜKETİMİ & YÖN/RET KARARI (MTF Context & Hard Rejection Engine)
 * 
 * MTF YALNIZ onaylı kırılım adayı + TF bağlamı tüketir.
 * İçinde ikinci bir pivot/çizgi algoritmasıyla yeniden keşif yapmaz.
 * 
 * SERT RED KURALLARI:
 * - Üst TF genel ayı/boğa trendi ASLA tek başına sert red sebebi DEĞİLDİR (Counter-trend olarak işaretlenir).
 * - Sert red YALNIZCA:
 *   Karşıt yönde (LONG vs DOWN / SHORT vs UP),
 *   Gerçek, onaylı (state: CONFIRMED | HOLD_OK | RETEST_OK),
 *   Terminal olmayan (FAKEOUT_REJECTED / FAILED / MATURE değil),
 *   Geçersizlik seviyesi (invalidationPrice) ihlal edilmemiş,
 *   Daha yeni bir ters dönüşle geçersiz kılınmamış aktif bir olay varsa uygulanır.
 * 
 * M15 DOĞRULAMA KURALI:
 * - H1 teyidi değişse bile (diğer kanıtlar sabit), M15-onaylı adayın uygunluğu değişmez.
 * - M15 teyit alanı yalnızca gerçek M15 kanıtı taşır.
 */
export function evaluateCandidateMTFContext(
  candidate: ValidatedBreakoutCandidate,
  higherTimeframeContexts: Partial<Record<Timeframe, HigherTimeframeContext>>,
  rawM15Candles?: CanonicalCandle[]
): CandidateMTFContextResult {
  const { ledgerEntry, envelopeLine } = candidate;
  const nativeTimeframe = ledgerEntry.timeframe as Timeframe;
  const candidateDirection = ledgerEntry.direction as "UP" | "DOWN";
  const candidateEventId = ledgerEntry.eventId;

  // 1. Audit Native Timeframe Immutability (Adayın TF'si sessizce değiştirilemez)
  if (envelopeLine.timeframe && envelopeLine.timeframe !== nativeTimeframe) {
    throw new Error(
      `[FATAL MTF VIOLATION] Candidate native timeframe "${nativeTimeframe}" does not match envelope line timeframe "${envelopeLine.timeframe}". Silent timeframe mutation is forbidden.`
    );
  }

  // 2. M15 Proof & Anti-Substitution Verification
  const m15Count = rawM15Candles ? rawM15Candles.length : 0;
  const isAuthenticM15 = ledgerEntry.m15ConfirmationState === "CONFIRMED";
  const m15VerificationProof = {
    isAuthenticM15,
    m15Status: ledgerEntry.m15ConfirmationState,
    m15VolumeRatio: requireFinite(ledgerEntry.m15VolumeRatio, 'm15VolumeRatio'),
    m15PenetrationAtr: requireFinite(ledgerEntry.m15PenetrationAtr, 'm15PenetrationAtr'),
    m15CandleCount: m15Count,
    isSubstitutedByOtherTf: false as const
  };

  // 3. Higher Timeframe Evaluation
  const applicableHigherTfs = getHigherTimeframes(nativeTimeframe);
  let isHardRejected = false;
  let hardRejectionReason: string | undefined = undefined;
  let isCounterTrend = false;
  let alignedHigherTfCount = 0;
  let opposingHigherTfCount = 0;

  for (const htf of applicableHigherTfs) {
    const context = higherTimeframeContexts[htf];
    if (!context) {
      // UNKNOWN HTF context: nullity is NEITHER positive NOR negative
      continue;
    }

    if (context.status !== "VALID") {
      // If HTF has insufficient history or data unavailable, it remains neutral UNKNOWN
      continue;
    }

    // Check Trend Bias (Informational & Counter-trend categorization, NOT hard rejection)
    if (context.trendBias === "BULLISH") {
      if (candidateDirection === "UP") {
        alignedHigherTfCount++;
      } else {
        opposingHigherTfCount++;
        isCounterTrend = true;
      }
    } else if (context.trendBias === "BEARISH") {
      if (candidateDirection === "DOWN") {
        alignedHigherTfCount++;
      } else {
        opposingHigherTfCount++;
        isCounterTrend = true;
      }
    }

    // Check Active Opposing Breakout (The ONLY legitimate ground for Hard Rejection)
    const opposing = context.activeOpposingBreakout;
    if (opposing && opposing.exists) {
      const opposingDirection = opposing.direction;
      const isOpposite =
        (candidateDirection === "UP" && opposingDirection === "DOWN") ||
        (candidateDirection === "DOWN" && opposingDirection === "UP");

      const isNonTerminal =
        opposing.state === "CONFIRMED" ||
        opposing.state === "HOLD_OK" ||
        opposing.state === "RETEST_OK";

      const isNotInvalidated = opposing.isInvalidated !== true;

      if (isOpposite && isNonTerminal && isNotInvalidated) {
        isHardRejected = true;
        hardRejectionReason = `Hard rejection: Active, confirmed, non-terminal opposing breakout exists on ${htf} (${opposingDirection} in state ${opposing.state}, eventId: ${opposing.eventId})`;
        break; // Hard rejection is definitive
      }
    }
  }

  return {
    candidateEventId,
    nativeTimeframe,
    candidateDirection,
    isHardRejected,
    hardRejectionReason,
    isCounterTrend,
    alignedHigherTfCount,
    opposingHigherTfCount,
    htfContexts: higherTimeframeContexts,
    m15VerificationProof
  };
}

/**
 * 5. KANONİK PİVOTLARDAN ÜST TF TREND BİAS'I TÜRET (Zero-Mock Helper)
 * 
 * Faz 4 kanonik pivotların son tepe ve diplerini inceleyerek saf matematiksel trend bias üretir:
 * Higher High + Higher Low -> BULLISH
 * Lower High + Lower Low -> BEARISH
 * Diğer -> NEUTRAL
 */
export function deriveTrendBiasFromCanonicalPivots(pivots: ConfirmedPivot[]): MTFTrendBias {
  if (!pivots || pivots.length < 4) {
    return "UNKNOWN";
  }

  const highs = pivots.filter((p) => p.direction === "HIGH").sort((a, b) => b.pivotTime - a.pivotTime);
  const lows = pivots.filter((p) => p.direction === "LOW").sort((a, b) => b.pivotTime - a.pivotTime);

  if (highs.length < 2 || lows.length < 2) {
    return "UNKNOWN";
  }

  const [lastHigh, prevHigh] = [highs[0], highs[1]];
  const [lastLow, prevLow] = [lows[0], lows[1]];

  const isHigherHigh = lastHigh.price > prevHigh.price;
  const isHigherLow = lastLow.price > prevLow.price;
  const isLowerHigh = lastHigh.price < prevHigh.price;
  const isLowerLow = lastLow.price < prevLow.price;

  if (isHigherHigh && isHigherLow) {
    return "BULLISH";
  }
  if (isLowerHigh && isLowerLow) {
    return "BEARISH";
  }

  return "NEUTRAL";
}

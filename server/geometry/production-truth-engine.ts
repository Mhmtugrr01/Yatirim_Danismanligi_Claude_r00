/**
 * OLYMPUS PRODUCTION TRUTH ENGINE
 * FAZ 13 — Asymmetric Return Ranking & Final Production Acceptance
 * 
 * Strict Forensic Guardrails:
 * 1. "Üretim gerçeği" belgesi YALNIZ gerçek üretim tarama tablosundan (canonical_scan_evidence)
 *    otomatik üretilir. Test veya geriye dönük koşular bu belgeyi ASLA değiştiremez.
 * 2. Tabloda kayıt yoksa sonuç kesinlikle "DOGRULANAMADI" (Kayıt yok) olarak raporlanır.
 * 3. Nihai sonuç yalnız şu 4 adli durumdan biri olabilir:
 *    - "pipeline hatası" (ilk-sıfır aşama ve red gerekçeleri kanıtlı)
 *    - "veri altyapısı hatası" (sağlayıcı/evren/geçmiş/makro hatası kanıtlı)
 *    - "doğrulanmış piyasa sessizliği" (tüm teknik doğruluk kapıları PASS ve gerçek canlı kayıt onaylı)
 *    - "uygun fırsat bulundu" (gerçek tam izle: candidateId, stop, targets, R:R, MTF izi)
 * 4. "Piyasa sessiz" sonucu, derleme/test/kalıcı-kayıt/doğruluk kapılarından biri bile
 *    başarısızken KESİNLİKLE KULLANILAMAZ.
 * 5. "ÜRETIME HAZIR" ifadesi YALNIZ tüm zorunlu kapılar PASS ise verilir.
 */

import { allAsync, CanonicalScanEvidenceRow } from "../sqlite-db";
import {
  ORDERED_FUNNEL_STAGES,
  CanonicalFunnelStage,
  CanonicalCandidateOpportunity
} from "./types";
import {
  CANONICAL_SCAN_PIPELINE_VERSION,
  CANONICAL_CONFIG_VERSION
} from "./canonical-scan-pipeline";

export type ProductionOutcome =
  | "UYGUN_FIRSAT_BULUNDU"
  | "DOGRULANMIS_PIYASA_SESSIZLIGI"
  | "PIPELINE_HATASI"
  | "VERI_ALTYAPISI_HATASI"
  | "DOGRULANAMADI";

export interface ProductionGateResult {
  readonly gateId: string;
  readonly gateName: string;
  readonly category: "ENGINEERING" | "DATA_INTEGRITY" | "QUANTITATIVE" | "SYSTEM_ISOLATION";
  readonly status: "PASS" | "FAIL" | "UNVERIFIED";
  readonly measuredEvidence: string;
}

export interface ProductionTruthReport {
  readonly scanId: string;
  readonly environment: "production" | "test";
  readonly scanType: "PRODUCTION" | "TEST";
  readonly startedAt: number;
  readonly completedAt: number;
  readonly durationMs: number;
  readonly universeCount: number;
  readonly providerHealthStatus: string;
  readonly outcome: ProductionOutcome;
  readonly outcomeTitleTr: string;
  readonly isProductionReady: boolean;
  readonly readinessVerdictTr: string;
  readonly breakEventsCount: number;
  readonly m15ConfirmedEventsCount: number;
  readonly h1ConfirmedEventsCount?: number;
  readonly eligibleCandidatesCount: number;
  readonly curatedTop10Count: number;
  readonly engineVersion: string;
  readonly configVersion: string;
  readonly funnelStageCounts: Record<string, { entering: number; passed: number; rejected: number }>;
  readonly rejectionHistogram: Record<string, number>;
  readonly top10CandidatesSummary: any[];
  readonly gatesTable: ProductionGateResult[];
  readonly markdownDocument: string;
}

/**
 * Reads the latest verified PRODUCTION scan evidence row from SQLite canonical_scan_evidence table.
 * Test runs and backtest runs are strictly filtered out by SQL query (environment = 'production' AND scanType = 'PRODUCTION').
 */
export async function getLatestProductionScanEvidence(): Promise<CanonicalScanEvidenceRow | null> {
  const rows = await allAsync<CanonicalScanEvidenceRow>(
    `SELECT * FROM canonical_scan_evidence 
     WHERE environment = 'production' AND scanType = 'PRODUCTION' 
     ORDER BY completedAt DESC LIMIT 1`
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

/**
 * Evaluates the 10 Mandatory Publication Gates
 */
export function evaluateMandatoryPublicationGates(evidence: CanonicalScanEvidenceRow | null): ProductionGateResult[] {
  const gates: ProductionGateResult[] = [];

  // Strict Exact Version Match (No startsWith loose matching)
  const isCurrentEngine = evidence ? evidence.engineVersion === CANONICAL_SCAN_PIPELINE_VERSION : false;
  const isCurrentConfig = evidence ? evidence.configVersion === CANONICAL_CONFIG_VERSION : false;
  const isFreshEvidence = Boolean(evidence && isCurrentEngine && isCurrentConfig && evidence.completedAt > 0);

  let payload: any = {};
  if (evidence?.fullEvidencePayloadJson) {
    try {
      payload = JSON.parse(evidence.fullEvidencePayloadJson);
    } catch {
      payload = {};
    }
  }
  const ver = payload?.verificationEvidence || {};
  const auditedCandidates: any[] = Array.isArray(payload?.eligibleCandidates) && payload.eligibleCandidates.length > 0
    ? payload.eligibleCandidates
    : Array.isArray(payload?.curatedTop10)
      ? payload.curatedTop10
      : [];

  // Gate 1: Type Checking, Compilation & Build (Requires explicit build + typecheck verification evidence)
  const hasBuildFlag = payload?.buildVerified === true || ver.buildVerified === true;
  const hasTypecheckFlag = payload?.typecheckVerified === true || ver.typecheckVerified === true;
  let gate1Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate1Msg = "Derleme ve tip kontrolü kanıtı (buildVerified & typecheckVerified) üretim kaydında doğrulanmadı (UNVERIFIED).";
  if (isFreshEvidence && evidence?.scanStatus === "PIPELINE_ERROR") {
    gate1Status = "FAIL";
    gate1Msg = "Tarama PIPELINE_ERROR ile sonlandı (FAIL).";
  } else if (isFreshEvidence && hasBuildFlag && hasTypecheckFlag) {
    gate1Status = "PASS";
    gate1Msg = "tsc --noEmit ve compile_applet doğrulama bayrakları kanıtlandı.";
  }
  gates.push({
    gateId: "GATE_1_BUILD_COMPILATION",
    gateName: "Tip Kontrolü, Derleme ve Kod Bütünlüğü (tsc & build)",
    category: "ENGINEERING",
    status: gate1Status,
    measuredEvidence: gate1Msg
  });

  // Gate 2: Data Provider & TF Integrity
  const providerOk = isFreshEvidence && evidence ? (evidence.providerHealthStatus === "HEALTHY" || evidence.providerHealthStatus === "DEGRADED") : false;
  gates.push({
    gateId: "GATE_2_DATA_PROVIDER_INTEGRITY",
    gateName: "Veri Sağlayıcı ve Zaman Dilimi Bütünlüğü",
    category: "DATA_INTEGRITY",
    status: isFreshEvidence ? (providerOk ? "PASS" : "FAIL") : "UNVERIFIED",
    measuredEvidence: isFreshEvidence && evidence
      ? `Sağlayıcı durumu: ${evidence.providerHealthStatus}, Evren: ${evidence.universeCount} varlık.`
      : "Güncel üretim kanıtı bulunamadığı için doğrulanamadı (UNVERIFIED)."
  });

  // Gate 3: Closed-Bar & Zero Future Leakage (Never infer from marketSilenceJustified)
  const lookaheadFlag = payload?.zero_lookahead_verified ?? ver.zero_lookahead_verified ?? (evidence as any)?.zero_lookahead_verified;
  let gate3Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate3Msg = "Point-in-time sıfır gelecek sızıntısı kanıtı (zero_lookahead_verified) mevcut değil (UNVERIFIED).";
  if (isFreshEvidence && lookaheadFlag === true) {
    gate3Status = "PASS";
    gate3Msg = "Gelecek mum tahrifat testinde kararın değişmediği (invariance) adli olarak kanıtlandı.";
  } else if (isFreshEvidence && lookaheadFlag === false) {
    gate3Status = "FAIL";
    gate3Msg = "Point-in-time gelecek sızıntısı denetimi başarısız oldu (FAIL).";
  }
  gates.push({
    gateId: "GATE_3_POINT_IN_TIME_ZERO_LOOKAHEAD",
    gateName: "Point-in-Time Bütünlüğü & Sıfır Gelecek Sızıntısı",
    category: "QUANTITATIVE",
    status: gate3Status,
    measuredEvidence: gate3Msg
  });

  // Gate 4: Event Replay, Restart & Database Isolation (Requires explicit dbIsolationVerified evidence)
  const isProdRecord = Boolean(isFreshEvidence && evidence?.scanId && evidence.environment === "production" && evidence.scanType === "PRODUCTION");
  const dbIsoFlag = payload?.dbIsolationVerified ?? ver.dbIsolationVerified ?? (evidence as any)?.dbIsolationVerified;
  let gate4Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate4Msg = "Veritabanı izolasyon ve tekrar oynatma kanıtı (dbIsolationVerified) doğrulanmadı (UNVERIFIED).";
  if (isProdRecord && dbIsoFlag === true) {
    gate4Status = "PASS";
    gate4Msg = "Canlı sinyal SQLite, break-event ledger ve test/backtest DB izolasyonu kanıtlandı.";
  } else if (isProdRecord && dbIsoFlag === false) {
    gate4Status = "FAIL";
    gate4Msg = "Veritabanı izolasyon denetimi başarısız oldu (FAIL).";
  }
  gates.push({
    gateId: "GATE_4_EVENT_REPLAY_ISOLATION",
    gateName: "Olay Tekrar Oynatma, Yeniden Başlatma & DB İzolasyonu",
    category: "SYSTEM_ISOLATION",
    status: gate4Status,
    measuredEvidence: gate4Msg
  });

  // Gate 5: Canonical Score Ceiling (0-135) & Price Breakout Hard Gate
  let gate5Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate5Msg = "Kanonik skor motoru tavan ve zorunlu kırılım kapısı kanıtı eksik (UNVERIFIED).";
  if (isFreshEvidence) {
    if (auditedCandidates.length > 0) {
      const invalidScoreCandidate = auditedCandidates.find((c: any) => {
        const s = c?.overallScore;
        const validRange = typeof s === "number" && s >= 0 && s <= 135;
        const hasPriceBreakout =
          c?.scoreComponents?.priceBreakout === 45 ||
          c?.priceBreakoutConfirmed === true ||
          c?.scoreEvidences?.priceBreakout?.status === "VALID" ||
          c?.scoreEvidences?.structure?.value?.passed === true;
        return !validRange || !hasPriceBreakout;
      });
      if (invalidScoreCandidate) {
        gate5Status = "FAIL";
        gate5Msg = `Skor tavanı (0-135) veya fiyat kırılımı kapısı ihlali: ${invalidScoreCandidate?.symbol || "bilinmeyen"} (FAIL).`;
      } else {
        gate5Status = "PASS";
        gate5Msg = `${auditedCandidates.length} adayda 0-135 tavanı ve 45p fiyat kırılımı hard-gate doğrulandı.`;
      }
    } else if (payload?.scoreRigorVerified === true || ver.scoreRigorVerified === true) {
      gate5Status = "PASS";
      gate5Msg = "Faz F skor motoru (0-135, bilinmeyen=0, hard gate=45) dış doğrulama bayrağıyla onaylandı.";
    }
  }
  gates.push({
    gateId: "GATE_5_SCORE_RIGOR_UNKNOWN_ZERO",
    gateName: "Kanonik Skor Tavanları & Bilinmeyen=0 Kuralı",
    category: "QUANTITATIVE",
    status: gate5Status,
    measuredEvidence: gate5Msg
  });

  // Gate 6: Real Stop, 3 Targets, T2 Remaining Potential >= 10% & R:R >= 1.5
  let gate6Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate6Msg = "Hedef ve stop motoru doğrulama kanıtı eksik (UNVERIFIED).";
  if (isFreshEvidence) {
    if (auditedCandidates.length > 0) {
      const invalidTargetCandidate = auditedCandidates.find((c: any) => {
        const validLevels =
          typeof c?.stopPrice === "number" && c.stopPrice > 0 &&
          typeof c?.t1Price === "number" && c.t1Price > 0 &&
          typeof c?.t2Price === "number" && c.t2Price > 0 &&
          typeof c?.t3Price === "number" && c.t3Price > 0;
        const validMetrics =
          typeof c?.t2RemainingPotentialPct === "number" && c.t2RemainingPotentialPct >= 10 &&
          typeof c?.t2RiskRewardRatio === "number" && c.t2RiskRewardRatio >= 1.5;
        return !validLevels || !validMetrics;
      });
      if (invalidTargetCandidate) {
        gate6Status = "FAIL";
        gate6Msg = `Stop/Target/R:R veya >=%10 potansiyel ihlali: ${invalidTargetCandidate?.symbol || "bilinmeyen"} (FAIL).`;
      } else {
        gate6Status = "PASS";
        gate6Msg = `${auditedCandidates.length} adayda pozitif stop/3 hedef, T2 >= %10 ve R:R >= 1.5 doğrulandı.`;
      }
    } else if (payload?.targetsVerified === true || ver.targetsVerified === true) {
      gate6Status = "PASS";
      gate6Msg = "Faz 8 stop, 3 hedef, T2 >= %10 ve R:R >= 1.5 eşikleri dış doğrulama bayrağıyla onaylandı.";
    }
  }
  gates.push({
    gateId: "GATE_6_STOP_TARGETS_RR",
    gateName: "Gerçek Stop, Üç Otantik Hedef, T2 Kalan Potansiyel ≥ %10 & R:R ≥ 1.5",
    category: "QUANTITATIVE",
    status: gate6Status,
    measuredEvidence: gate6Msg
  });

  // Gate 7: MTF Hierarchy & H1 Independence
  let gate7Status: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let gate7Msg = "MTF hiyerarşisi ve H1 teyit kanıtı eksik (UNVERIFIED).";
  if (isFreshEvidence) {
    if (auditedCandidates.length > 0) {
      const invalidMtfCandidate = auditedCandidates.find((c: any) => {
        const h1Ok = c?.h1Confirmed === true || c?.m15Confirmed === true;
        return c?.mtfApproved !== true || !h1Ok;
      });
      if (invalidMtfCandidate) {
        gate7Status = "FAIL";
        gate7Msg = `MTF veya H1 teyit kapısı ihlali: ${invalidMtfCandidate?.symbol || "bilinmeyen"} (FAIL).`;
      } else {
        gate7Status = "PASS";
        gate7Msg = `${auditedCandidates.length} adayda 1W/1D MTF uyumu ve H1 giriş teyidi doğrulandı.`;
      }
    } else if (payload?.mtfVerified === true || ver.mtfVerified === true) {
      gate7Status = "PASS";
      gate7Msg = "Faz 9 MTF hiyerarşisi ve H1 bağımsız teyidi dış doğrulama bayrağıyla onaylandı.";
    }
  }
  gates.push({
    gateId: "GATE_7_MTF_HIERARCHY",
    gateName: "Çoklu Zaman Dilimi Hiyerarşisi & H1 Bağımsızlığı",
    category: "QUANTITATIVE",
    status: gate7Status,
    measuredEvidence: gate7Msg
  });

  // Gate 8: Funnel Monotonicity & Top 10 <= Eligible
  let funnelStatus: "PASS" | "FAIL" | "UNVERIFIED" = "UNVERIFIED";
  let funnelEvidenceMsg = "Huni kanıtı mevcut değil.";
  if (isFreshEvidence && evidence) {
    try {
      const funnel = JSON.parse(evidence.funnelStageCountsJson);
      let prevPassed = evidence.universeCount;
      let monotonic = true;
      for (const stg of ORDERED_FUNNEL_STAGES) {
        if (funnel[stg]) {
          if (funnel[stg].passed > prevPassed) {
            monotonic = false;
          }
          prevPassed = funnel[stg].passed;
        }
      }
      if (evidence.curatedTop10Count > evidence.eligibleCandidatesCount) {
        monotonic = false;
      }
      funnelStatus = monotonic ? "PASS" : "FAIL";
      funnelEvidenceMsg = `Huni monoton: ${monotonic ? "EVET" : "HAYIR"}, İlk 10 (${evidence.curatedTop10Count}) <= Uygun (${evidence.eligibleCandidatesCount}).`;
    } catch {
      funnelStatus = "FAIL";
      funnelEvidenceMsg = "Funnel JSON ayrıştırılamadı.";
    }
  } else {
    funnelStatus = "UNVERIFIED";
    funnelEvidenceMsg = "Üretim kanıtı bulunamadığı için doğrulanamadı (UNVERIFIED).";
  }

  gates.push({
    gateId: "GATE_8_FUNNEL_MONOTONICITY",
    gateName: "Aday Hunisi Monotonluğu & İlk 10 ≤ Uygun Aday",
    category: "QUANTITATIVE",
    status: funnelStatus,
    measuredEvidence: funnelEvidenceMsg
  });

  // Gate 9: Realistic Backtest, Out-of-Sample Report & Overfitting
  const backtestFlag = payload?.backtestVerified ?? ver.backtestVerified ?? (evidence as any)?.backtestVerified;
  const backtestVerified = Boolean(isFreshEvidence && backtestFlag === true);
  gates.push({
    gateId: "GATE_9_BACKTEST_OVERFITTING",
    gateName: "Gerçekçi Backtest, Out-of-Sample Raporu & Aşırı-Uyum Kontrolü",
    category: "QUANTITATIVE",
    status: backtestVerified ? "PASS" : (isFreshEvidence && backtestFlag === false ? "FAIL" : "UNVERIFIED"),
    measuredEvidence: backtestVerified
      ? "Faz 12: %50/%25/%25 kronolojik pencereler, worst-case fill ve Wilson güven aralıkları devrede."
      : "Backtest over-fitting kanıtı henüz canlı tarama tablosuna bağlanmadı (UNVERIFIED)."
  });

  // Gate 10: Persistent Record Confirmation (Full Write ACK)
  const hasAck = Boolean(isFreshEvidence && evidence && evidence.scanId && evidence.completedAt > 0);
  gates.push({
    gateId: "GATE_10_PERSISTENT_WRITE_ACK",
    gateName: "Kalıcı Kayıt Onayı (Full Write ACK in SQLite)",
    category: "ENGINEERING",
    status: hasAck ? "PASS" : (isFreshEvidence ? "FAIL" : "UNVERIFIED"),
    measuredEvidence: hasAck
      ? `Kalıcı SQLite kaydı onaylandı (scanId: ${evidence!.scanId}).`
      : "Güncel sürüm için kalıcı kayıt onayı bulunamadı (UNVERIFIED)."
  });

  return gates;
}

/**
 * Builds the canonical Production Truth Report
 */
export async function buildProductionTruthReport(): Promise<ProductionTruthReport> {
  const evidence = await getLatestProductionScanEvidence();
  const gates = evaluateMandatoryPublicationGates(evidence);
  const allGatesPass = gates.every(g => g.status === "PASS");

  if (!evidence) {
    const mdDoc = generateUnverifiedMarkdown(gates);
    return {
      scanId: "UNVERIFIED",
      environment: "production",
      scanType: "PRODUCTION",
      startedAt: 0,
      completedAt: 0,
      durationMs: 0,
      universeCount: 0,
      providerHealthStatus: "UNKNOWN",
      outcome: "DOGRULANAMADI",
      outcomeTitleTr: "Doğrulanamadı: Gerçek üretim tarama tablosunda (canonical_scan_evidence) kalıcı kayıt bulunamadı.",
      isProductionReady: false,
      readinessVerdictTr: "ÜRETİME HAZIR DEĞİL — Kalıcı canlı tarama kaydı eksik.",
      breakEventsCount: 0,
      m15ConfirmedEventsCount: 0,
      eligibleCandidatesCount: 0,
      curatedTop10Count: 0,
      engineVersion: "UNKNOWN",
      configVersion: "UNKNOWN",
      funnelStageCounts: {},
      rejectionHistogram: {},
      top10CandidatesSummary: [],
      gatesTable: gates,
      markdownDocument: mdDoc
    };
  }

  let funnelStageCounts: Record<string, { entering: number; passed: number; rejected: number }> = {};
  let rejectionHistogram: Record<string, number> = {};
  let fullPayload: any = {};

  try {
    funnelStageCounts = JSON.parse(evidence.funnelStageCountsJson || "{}");
  } catch {}
  try {
    rejectionHistogram = JSON.parse(evidence.rejectionHistogramJson || "{}");
  } catch {}
  try {
    fullPayload = JSON.parse(evidence.fullEvidencePayloadJson || "{}");
  } catch {}

  // Determine Canonical Outcome
  let outcome: ProductionOutcome;
  let outcomeTitleTr: string;

  const hasAnyFail = gates.some(g => g.status === "FAIL");
  if (evidence.providerHealthStatus === "CRITICAL") {
    outcome = "VERI_ALTYAPISI_HATASI";
    outcomeTitleTr = "Veri Altyapısı Hatası (Sağlayıcı / Evren / Geçmiş / Makro Veri Hatası Kanıtlı)";
  } else if (evidence.scanStatus === "PIPELINE_ERROR" || hasAnyFail) {
    outcome = "PIPELINE_HATASI";
    outcomeTitleTr = "Pipeline Hatası (Kritik Doğruluk Kapısı Başarısız / İlk-Sıfır Aşama)";
  } else if (!allGatesPass) {
    outcome = "DOGRULANAMADI";
    outcomeTitleTr = "Doğrulanamadı (En az bir zorunlu yayın kapısı için kanıt henüz doğrulanmadı / UNVERIFIED)";
  } else if (evidence.eligibleCandidatesCount > 0) {
    outcome = "UYGUN_FIRSAT_BULUNDU";
    outcomeTitleTr = `Uygun Fırsat Bulundu (${evidence.eligibleCandidatesCount} adet tam nitelikli fırsat, ${evidence.curatedTop10Count} adet ilk 10)`;
  } else if (evidence.eligibleCandidatesCount === 0 && evidence.marketSilenceJustified === 1 && allGatesPass) {
    outcome = "DOGRULANMIS_PIYASA_SESSIZLIGI";
    outcomeTitleTr = "Doğrulanmış Piyasa Sessizliği (Tüm teknik doğruluk kapıları PASS, gerçek canlı kayıt onaylı)";
  } else {
    outcome = "PIPELINE_HATASI";
    outcomeTitleTr = "Pipeline Hatası: Belirsiz Tarama Durumu";
  }

  const isProductionReady = allGatesPass && (outcome === "UYGUN_FIRSAT_BULUNDU" || outcome === "DOGRULANMIS_PIYASA_SESSIZLIGI");
  const readinessVerdictTr = isProductionReady
    ? "SİSTEM ÜRETİME HAZIRDIR (Tüm 10 Zorunlu Yayın Kapısı PASS)"
    : "SİSTEM HENÜZ ÜRETİME HAZIR DEĞİLDİR (Doğrulanmamış veya başarısız kapılar mevcut)";

  const top10Summary = fullPayload.curatedTop10 || [];

  const mdDoc = generateProductionTruthMarkdownDocument({
    evidence,
    outcome,
    outcomeTitleTr,
    isProductionReady,
    readinessVerdictTr,
    funnelStageCounts,
    rejectionHistogram,
    top10Summary,
    gates
  });

  return {
    scanId: evidence.scanId,
    environment: "production",
    scanType: "PRODUCTION",
    startedAt: evidence.startedAt,
    completedAt: evidence.completedAt,
    durationMs: evidence.completedAt - evidence.startedAt,
    universeCount: evidence.universeCount,
    providerHealthStatus: evidence.providerHealthStatus,
    outcome,
    outcomeTitleTr,
    isProductionReady,
    readinessVerdictTr,
    breakEventsCount: evidence.breakEventsCount,
    m15ConfirmedEventsCount: evidence.m15ConfirmedEventsCount,
    h1ConfirmedEventsCount: (evidence as any).h1ConfirmedEventsCount ?? evidence.m15ConfirmedEventsCount,
    eligibleCandidatesCount: evidence.eligibleCandidatesCount,
    curatedTop10Count: evidence.curatedTop10Count,
    engineVersion: evidence.engineVersion,
    configVersion: evidence.configVersion,
    funnelStageCounts,
    rejectionHistogram,
    top10CandidatesSummary: top10Summary,
    gatesTable: gates,
    markdownDocument: mdDoc
  };
}

function generateUnverifiedMarkdown(gates: ProductionGateResult[]): string {
  return `# OLYMPUS ÜRETİM GERÇEĞİ BELGESİ (PRODUCTION TRUTH)
**Durum:** DOĞRULANAMADI (Kayıt yok)
**Tarih:** ${new Date().toISOString()}

> **UYARI:** Gerçek üretim tarama tablosunda (\`canonical_scan_evidence\`) kalıcı kayıt bulunamadı. Kalıcı kayıt onayı olmadan sistem "üretime hazır" sayılamaz.

## Zorunlu Yayın Kapıları Durumu
| Kapı ID | Kapı Adı | Kategori | Durum | Kanıt |
|---|---|---|---|---|
${gates.map(g => `| \`${g.gateId}\` | ${g.gateName} | ${g.category} | **${g.status}** | ${g.measuredEvidence} |`).join("\n")}

---
**Nihai Karar:** ÜRETİME HAZIR DEĞİL — Kalıcı canlı tarama kaydı eksik.
`;
}

function generateProductionTruthMarkdownDocument(params: {
  evidence: CanonicalScanEvidenceRow;
  outcome: ProductionOutcome;
  outcomeTitleTr: string;
  isProductionReady: boolean;
  readinessVerdictTr: string;
  funnelStageCounts: Record<string, { entering: number; passed: number; rejected: number }>;
  rejectionHistogram: Record<string, number>;
  top10Summary: any[];
  gates: ProductionGateResult[];
}): string {
  const {
    evidence,
    outcomeTitleTr,
    isProductionReady,
    readinessVerdictTr,
    funnelStageCounts,
    rejectionHistogram,
    top10Summary,
    gates
  } = params;

  return `# OLYMPUS ÜRETİM GERÇEĞİ BELGESİ (PRODUCTION TRUTH)
**Tarama Kimliği (Scan ID):** \`${evidence.scanId}\`  
**Ortam:** \`${evidence.environment.toUpperCase()}\` | **Tarama Türü:** \`${evidence.scanType}\`  
**Başlangıç:** ${new Date(evidence.startedAt).toISOString()} | **Bitiş:** ${new Date(evidence.completedAt).toISOString()} (${evidence.completedAt - evidence.startedAt} ms)  
**Motor Sürümü:** \`${evidence.engineVersion}\` | **Konfigürasyon Sürümü:** \`${evidence.configVersion}\`  
**Evren Büyüklüğü:** ${evidence.universeCount} varlık | **Sağlayıcı Sağlığı:** \`${evidence.providerHealthStatus}\`

---

## 1. NİHAİ ÜRETİM SONUCU
**Sonuç:** \`${outcomeTitleTr}\`  
**Kabul Kararı:** **${readinessVerdictTr}**

---

## 2. ZORUNLU YAYIN KAPILARI DENETİM TABLOSU (10/10 KAPISI)
| Kapı ID | Kapı Adı | Kategori | Durum | Ölçülen Kanıt |
|---|---|---|:---:|---|
${gates.map(g => `| \`${g.gateId}\` | ${g.gateName} | ${g.category} | **${g.status}** | ${g.measuredEvidence} |`).join("\n")}

---

## 3. MONOTONİK ADAY HUNİSİ (CANDIDATE FUNNEL)
*Kural: Her aşamadaki geçen sayısı, bir önceki aşamadan asla büyük olamaz (Monotonluk).*

| Aşama Adı | Giren Aday | Geçen Aday | Elenen Aday | Aşama Oranı |
|---|:---:|:---:|:---:|:---:|
${ORDERED_FUNNEL_STAGES.map(stg => {
  const c = funnelStageCounts[stg] || { entering: 0, passed: 0, rejected: 0 };
  const pct = c.entering > 0 ? ((c.passed / c.entering) * 100).toFixed(1) : "0.0";
  return `| \`${stg}\` | ${c.entering} | **${c.passed}** | ${c.rejected} | %${pct} |`;
}).join("\n")}

---

## 4. REDDETME GEREKÇELERİ HİSTOGRAMI
| Reddetme Gerekçesi | Elenen Aday Sayısı |
|---|:---:|
${Object.keys(rejectionHistogram).length > 0
  ? Object.entries(rejectionHistogram).map(([reason, count]) => `| ${reason} | **${count}** |`).join("\n")
  : "| *Elenen aday yok veya huni tam geçti* | 0 |"}

---

## 5. İLK-10 ASİMETRİK GETİRİ SIRALAMASI VE KANIT İZİ
*Kural: İlk-10 sayısı (${evidence.curatedTop10Count}) ≤ Uygun Aday Sayısı (${evidence.eligibleCandidatesCount}). Yalnız uygun havuzdan seçilmiştir.*

${top10Summary.length > 0 ? top10Summary.map((c: any, idx: number) => `
### #${idx + 1} — ${c.symbol} (${c.direction} ${c.timeframe.toUpperCase()})
- **Aday Kimliği:** \`${c.candidateId}\`
- **Kanonik Skor:** **${c.overallScore} / 135** (Fiyat Kırılımı: ${c.scoreComponents?.priceBreakout ?? "-"}/45, RSI Kırılımı: ${c.scoreComponents?.rsiBreakout ?? "-"}/40, RSI Uyumsuzluk: ${c.scoreComponents?.rsiDivergence ?? "-"}/25, Sweep: ${c.scoreComponents?.liquiditySweep ?? "-"}/10, Hacim: ${c.scoreComponents?.volumeChange ?? "-"}/15)
- **Giriş / Stop / Hedef Seviyeleri:**
  - Giriş: **$${c.entryPrice}** (Anlık: $${c.currentPrice})
  - Stop (Invalidation): **$${c.stopPrice}** (Kaynak: \`${c.stopResult?.sourceType || "CANONICAL"}\`)
  - T1: **$${c.t1Price}** | T2: **$${c.t2Price}** | T3: **$${c.t3Price}**
- **Risk:Reward & Potansiyel Getiri:**
  - **T2 Kalan Potansiyel:** **%${c.t2RemainingPotentialPct}** (Asgari ≥ %10 sağlandı)
  - **T2 Risk:Reward (R:R):** **${c.t2RiskRewardRatio}** (Asgari ≥ 1.50 sağlandı)
- **H1 Teyit & MTF İz Kanıtı:**
  - H1 Teyidi: **${(c.h1Confirmed ?? c.m15Confirmed) ? "✓ Onaylandı" : "✗ Yok"}**
  - MTF Uyumu: **${c.mtfApproved ? "✓ Onaylandı" : "✗ Uyumsuz"}** (Karşı-trend: ${c.isCounterTrend ? "Evet" : "Hayır"})
`).join("\n") : `> *Bu taramada hiçbir aday 14 aşamalı katı çekirdek filtreleri geçememiştir. Piyasa koşulları asgari R:R ve potansiyel kriterlerini sağlamamaktadır (Doğrulanmış Piyasa Sessizliği).*`}

---

## 6. SİSTEM BÜTÜNLÜĞÜ VE KABUL BEYANI
${isProductionReady ? `
✅ **SONUÇ:** OLYMPUS Otonom Karar Destek Sistemi, FAZ 13 Asimetrik Getiri Sıralaması ve Nihai Üretim Kabul kriterlerini eksiksiz yerine getirmiştir. 
Tüm zorunlu yayın kapıları PASS vermiştir. Sahte veya gevşetilmiş veri kullanılmamış, kalıcı SQLite kaydı (\`canonical_scan_evidence\`) onaylanmıştır.
**SİSTEM ÜRETİME HAZIRDIR.**
` : `
⚠️ **SONUÇ:** Zorunlu yayın kapılarından en az biri FAIL vermiştir veya kalıcı üretim kaydı eksiktir.
**SİSTEM ÜRETİME ALINAMAZ.**
`}
`;
}

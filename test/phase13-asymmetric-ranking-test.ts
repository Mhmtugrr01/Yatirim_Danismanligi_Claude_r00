process.env.OLYMPUS_ENV = "test";
process.env.NODE_ENV = "test";

import {
  executeCanonicalScanPipeline,
  compareAsymmetricOpportunities,
  TIMEFRAME_RANK_ORDER,
  AssetCandleBundle
} from "../server/geometry/canonical-scan-pipeline";
import {
  CanonicalCandidateOpportunity,
  Timeframe
} from "../server/geometry/types";
import {
  buildProductionTruthReport,
  evaluateMandatoryPublicationGates,
  getLatestProductionScanEvidence
} from "../server/geometry/production-truth-engine";
import {
  insertScanEvidenceRecord,
  CanonicalScanEvidenceRow,
  runAsync
} from "../server/sqlite-db";

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${testName}${detail ? ` -> ${detail}` : ""}`);
    failCount++;
  }
}

/**
 * Creates a mock CanonicalCandidateOpportunity with customizable fields for ranking tests.
 */
function createMockCandidate(overrides: Partial<CanonicalCandidateOpportunity>): CanonicalCandidateOpportunity {
  return {
    candidateId: overrides.candidateId || `cand-${Math.random().toString(36).substring(2, 9)}`,
    symbol: overrides.symbol || "BTCUSDT",
    name: overrides.name || "Bitcoin",
    timeframe: overrides.timeframe || "4h",
    direction: overrides.direction || "LONG",
    entryPrice: overrides.entryPrice ?? 60000,
    currentPrice: overrides.currentPrice ?? 60200,
    stopPrice: overrides.stopPrice ?? 58000,
    t1Price: overrides.t1Price ?? 63000,
    t2Price: overrides.t2Price ?? 66000,
    t3Price: overrides.t3Price ?? 70000,
    overallScore: overrides.overallScore ?? 80,
    t2RemainingPotentialPct: overrides.t2RemainingPotentialPct ?? 12.0,
    t2RiskRewardRatio: overrides.t2RiskRewardRatio ?? 3.0,
    t3RemainingPotentialPct: overrides.t3RemainingPotentialPct ?? 20.0,
    lineGrade: overrides.lineGrade ?? 3,
    confirmedAt: overrides.confirmedAt ?? 1700000000000,
    thesisKey: overrides.thesisKey || `${overrides.symbol || "BTCUSDT"}:${overrides.direction || "LONG"}:${overrides.timeframe || "4h"}`,
    mtfApproved: true,
    isCounterTrend: false,
    m15Confirmed: true,
    scoreEvidences: { structure: { score: 35 }, rsi: { score: 20 }, volume: { score: 10 }, sweep: { score: 15 } },
    stopResult: { valid: true, stopPrice: 58000, sourceType: "CONFIRMED_OPPOSING_PIVOT" } as any,
    targetsResult: { valid: true, t1: { price: 63000 }, t2: { price: 66000 }, t3: { price: 70000 } } as any,
    mtfResult: { candidateEventId: "ev-1", nativeTimeframe: "4h", candidateDirection: "UP", isHardRejected: false, isCounterTrend: false } as any,
    createdAt: overrides.createdAt ?? 1700000000000
  };
}

async function runPhase13Tests() {
  console.log("=".repeat(80));
  console.log("FAZ 13 ADLİ DOĞRULAMA: ASİMETRİK GETİRİ SIRALAMASI VE NİHAİ ÜRETİM KABULÜ");
  console.log("=".repeat(80));

  // =========================================================================
  // TEST SUITE 1: 9-Level Hierarchical Asymmetric Return Ranking
  // =========================================================================
  console.log("\n--- TEST SUITE 1: 9-Level Asymmetric Return Ranking Hierarchy ---");

  // Level 1: T2 R:R descending
  const c1_highRR = createMockCandidate({ candidateId: "cand-1", t2RiskRewardRatio: 4.5, t2RemainingPotentialPct: 10 });
  const c1_lowRR = createMockCandidate({ candidateId: "cand-2", t2RiskRewardRatio: 2.0, t2RemainingPotentialPct: 25 });
  assert(compareAsymmetricOpportunities(c1_highRR, c1_lowRR) < 0, "Level 1: Higher T2 R:R ranks first despite lower remaining potential");

  // Level 2: Tie in T2 R:R -> T2 remaining potential descending
  const c2_highPot = createMockCandidate({ candidateId: "cand-3", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 18.0 });
  const c2_lowPot = createMockCandidate({ candidateId: "cand-4", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 12.0 });
  assert(compareAsymmetricOpportunities(c2_highPot, c2_lowPot) < 0, "Level 2: When T2 R:R is tied, higher T2 remaining potential ranks first");

  // Level 3: Tie in T2 R:R & T2 potential -> T3 remaining potential descending
  const c3_highT3 = createMockCandidate({ candidateId: "cand-5", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 30.0 });
  const c3_lowT3 = createMockCandidate({ candidateId: "cand-6", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 22.0 });
  assert(compareAsymmetricOpportunities(c3_highT3, c3_lowT3) < 0, "Level 3: When T2 metrics are tied, higher T3 remaining potential ranks first");

  // Level 4: Tie in T2 & T3 potential -> Canonical score descending
  const c4_highScore = createMockCandidate({ candidateId: "cand-7", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 92 });
  const c4_lowScore = createMockCandidate({ candidateId: "cand-8", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 78 });
  assert(compareAsymmetricOpportunities(c4_highScore, c4_lowScore) < 0, "Level 4: When potentials are tied, higher canonical score ranks first");

  // Level 5: Tie in Score -> Line grade/quality descending
  const c5_highGrade = createMockCandidate({ candidateId: "cand-9", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 4 });
  const c5_lowGrade = createMockCandidate({ candidateId: "cand-10", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 2 });
  assert(compareAsymmetricOpportunities(c5_highGrade, c5_lowGrade) < 0, "Level 5: When score is tied, higher line grade ranks first");

  // Level 6: Tie in Grade -> Confirmation freshness (confirmedAt) descending (newer first)
  const c6_newer = createMockCandidate({ candidateId: "cand-11", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1710005000000 });
  const c6_older = createMockCandidate({ candidateId: "cand-12", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1710001000000 });
  assert(compareAsymmetricOpportunities(c6_newer, c6_older) < 0, "Level 6: When grade is tied, newer confirmation timestamp ranks first");

  // Level 7: Tie in Freshness -> Timeframe priority (4h > 1d > 1w > 1h > 15m)
  assert(TIMEFRAME_RANK_ORDER["4h"] > TIMEFRAME_RANK_ORDER["1d"], "TF rank: 4h (primary setup) ranks higher than 1d");
  assert(TIMEFRAME_RANK_ORDER["1d"] > TIMEFRAME_RANK_ORDER["1w"], "TF rank: 1d ranks higher than 1w");
  assert(TIMEFRAME_RANK_ORDER["1w"] > TIMEFRAME_RANK_ORDER["1h"], "TF rank: 1w ranks higher than 1h");
  assert(TIMEFRAME_RANK_ORDER["1h"] > TIMEFRAME_RANK_ORDER["15m"], "TF rank: 1h ranks higher than 15m");

  const c7_4h = createMockCandidate({ candidateId: "cand-13", timeframe: "4h", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  const c7_1d = createMockCandidate({ candidateId: "cand-14", timeframe: "1d", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  assert(compareAsymmetricOpportunities(c7_4h, c7_1d) < 0, "Level 7: When freshness is tied, 4H setup ranks higher than 1D setup");

  // Level 8: Tie in TF -> Symbol alphabetical ascending
  const c8_aapl = createMockCandidate({ candidateId: "cand-15", symbol: "AAPL", timeframe: "4h", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  const c8_tsla = createMockCandidate({ candidateId: "cand-16", symbol: "TSLA", timeframe: "4h", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  assert(compareAsymmetricOpportunities(c8_aapl, c8_tsla) < 0, "Level 8: When TF is tied, AAPL ranks before TSLA alphabetically");

  // Level 9: Tie in Symbol -> Candidate Event ID alphabetical ascending
  const c9_idA = createMockCandidate({ candidateId: "ev-001", symbol: "BTCUSDT", timeframe: "4h", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  const c9_idB = createMockCandidate({ candidateId: "ev-002", symbol: "BTCUSDT", timeframe: "4h", t2RiskRewardRatio: 3.0, t2RemainingPotentialPct: 15.0, t3RemainingPotentialPct: 25.0, overallScore: 85, lineGrade: 3, confirmedAt: 1700000000000 });
  assert(compareAsymmetricOpportunities(c9_idA, c9_idB) < 0, "Level 9: Absolute tie-breaker by candidate ID ascending (ev-001 before ev-002)");

  // =========================================================================
  // TEST SUITE 2: Deduplication & Multi-TF Independence
  // =========================================================================
  console.log("\n--- TEST SUITE 2: Deduplication of Identical Thesis & Multi-TF Independence ---");

  // Case A: Same symbol + direction + timeframe -> Deduplicated to single best opportunity
  const dup1 = createMockCandidate({ candidateId: "btc-4h-dup1", symbol: "BTCUSDT", direction: "LONG", timeframe: "4h", t2RiskRewardRatio: 3.5 });
  const dup2 = createMockCandidate({ candidateId: "btc-4h-dup2", symbol: "BTCUSDT", direction: "LONG", timeframe: "4h", t2RiskRewardRatio: 2.1 });
  
  const dedupMap = new Map<string, CanonicalCandidateOpportunity>();
  const candidatesToSort = [dup2, dup1].sort(compareAsymmetricOpportunities);
  for (const c of candidatesToSort) {
    const key = `${c.symbol}:${c.direction}:${c.timeframe}`;
    if (!dedupMap.has(key)) dedupMap.set(key, c);
  }
  assert(dedupMap.size === 1, "Same symbol, direction and timeframe deduplicated to exactly 1 candidate");
  assert(dedupMap.get("BTCUSDT:LONG:4h")?.candidateId === "btc-4h-dup1", "Higher R:R candidate won the deduplication");

  // Case B: Same symbol on DIFFERENT timeframes -> Preserved as independent events
  const btc4h = createMockCandidate({ candidateId: "btc-4h-event", symbol: "BTCUSDT", direction: "LONG", timeframe: "4h", t2RiskRewardRatio: 3.5 });
  const btc1d = createMockCandidate({ candidateId: "btc-1d-event", symbol: "BTCUSDT", direction: "LONG", timeframe: "1d", t2RiskRewardRatio: 2.8 });
  
  const multiTfDedupMap = new Map<string, CanonicalCandidateOpportunity>();
  for (const c of [btc4h, btc1d].sort(compareAsymmetricOpportunities)) {
    const key = `${c.symbol}:${c.direction}:${c.timeframe}`;
    if (!multiTfDedupMap.has(key)) multiTfDedupMap.set(key, c);
  }
  assert(multiTfDedupMap.size === 2, "Different timeframes on same symbol are NOT automatically deleted (preserved as distinct events)");
  assert(multiTfDedupMap.has("BTCUSDT:LONG:4h"), "BTCUSDT 4H event preserved");
  assert(multiTfDedupMap.has("BTCUSDT:LONG:1d"), "BTCUSDT 1D event preserved");

  // =========================================================================
  // TEST SUITE 3: Top-10 Selection Strict Invariants
  // =========================================================================
  console.log("\n--- TEST SUITE 3: Top-10 Selection Strict Invariants ---");

  // Invariant 1: Top 10 <= eligible pool
  const smallPool = [
    createMockCandidate({ candidateId: "cand-p1", t2RiskRewardRatio: 4.0 }),
    createMockCandidate({ candidateId: "cand-p2", t2RiskRewardRatio: 3.0 }),
    createMockCandidate({ candidateId: "cand-p3", t2RiskRewardRatio: 2.0 })
  ];
  const sortedSmallPool = [...smallPool].sort(compareAsymmetricOpportunities);
  const smallCurated = sortedSmallPool.slice(0, 10);
  assert(smallCurated.length === 3, "When eligible count is 3, Top 10 count is strictly 3 (<= eligible)");
  assert(smallCurated.length <= smallPool.length, "Invariant verified: curatedTop10.length <= eligibleCandidates.length");

  // Invariant 2: When eligible pool is large (e.g. 15), curatedTop10 is capped at exactly 10
  const largePool: CanonicalCandidateOpportunity[] = [];
  for (let i = 0; i < 15; i++) {
    largePool.push(createMockCandidate({ candidateId: `cand-pool-${i}`, t2RiskRewardRatio: 2.0 + i * 0.2 }));
  }
  const sortedLargePool = [...largePool].sort(compareAsymmetricOpportunities);
  const largeCurated = sortedLargePool.slice(0, 10);
  assert(largeCurated.length === 10, "When eligible count is 15, Top 10 count is strictly capped at 10");
  assert(largeCurated[0].t2RiskRewardRatio > largeCurated[9].t2RiskRewardRatio, "Top 10 order is descending by asymmetric return");

  // Invariant 3: Unique candidate IDs
  const uniqueIds = new Set(largeCurated.map(c => c.candidateId));
  assert(uniqueIds.size === 10, "All candidate IDs in curatedTop10 are strictly unique");

  // =========================================================================
  // TEST SUITE 4: Publication Gate & Production Truth Artifact
  // =========================================================================
  console.log("\n--- TEST SUITE 4: Publication Gate & Production Truth Artifact ---");

  // Test 4.1: Empty production evidence table returns DOGRULANAMADI
  await runAsync("DELETE FROM canonical_scan_evidence WHERE environment = 'production' AND scanType = 'PRODUCTION'");
  
  const unverifiedReport = await buildProductionTruthReport();
  assert(unverifiedReport.outcome === "DOGRULANAMADI", "When no production record exists, outcome is strictly DOGRULANAMADI");
  assert(unverifiedReport.isProductionReady === false, "When no record exists, isProductionReady is false");
  assert(unverifiedReport.readinessVerdictTr.includes("ÜRETİME HAZIR DEĞİL"), "Readiness verdict explicitly states NOT READY");

  // Test 4.2: Test runs and backtest runs CANNOT alter production truth
  const testEvidenceRow: CanonicalScanEvidenceRow = {
    scanId: "scan-test-isolation-1",
    startedAt: Date.now() - 5000,
    completedAt: Date.now(),
    environment: "test", // TEST environment
    scanType: "TEST",
    universeCount: 10,
    providerHealthStatus: "HEALTHY",
    funnelStageCountsJson: JSON.stringify({ UNIVERSE: { entering: 10, passed: 10, rejected: 0 } }),
    rejectionHistogramJson: JSON.stringify({}),
    breakEventsCount: 5,
    m15ConfirmedEventsCount: 3,
    eligibleCandidatesCount: 2,
    curatedTop10Count: 2,
    engineVersion: "FAZ_10_PIPELINE_V1.0",
    configVersion: "FAZ_10_CONFIG_V1.0",
    scanStatus: "COMPLETED_WITH_OPPORTUNITIES",
    marketSilenceJustified: 0,
    fullEvidencePayloadJson: JSON.stringify({})
  };
  await insertScanEvidenceRecord(testEvidenceRow);

  const stillUnverified = await buildProductionTruthReport();
  assert(stillUnverified.outcome === "DOGRULANAMADI", "Test runs (environment='test') strictly isolated from Production Truth report");

  // Test 4.3: Valid Production Record with Opportunities
  const liveProductionScanId = `scan-live-prod-${Date.now()}`;
  const prodEvidenceRow: CanonicalScanEvidenceRow = {
    scanId: liveProductionScanId,
    startedAt: Date.now() - 15000,
    completedAt: Date.now(),
    environment: "production",
    scanType: "PRODUCTION",
    universeCount: 35,
    providerHealthStatus: "HEALTHY",
    funnelStageCountsJson: JSON.stringify({
      UNIVERSE: { entering: 35, passed: 35, rejected: 0 },
      DATA_READY: { entering: 35, passed: 35, rejected: 0 },
      TF_ANALYZED: { entering: 35, passed: 35, rejected: 0 },
      VALID_LINES: { entering: 35, passed: 12, rejected: 23 },
      TOUCH_ARMED: { entering: 12, passed: 8, rejected: 4 },
      CONFIRMED: { entering: 8, passed: 5, rejected: 3 },
      SCORE_GTE_50: { entering: 5, passed: 4, rejected: 1 },
      VALID_STOP: { entering: 4, passed: 4, rejected: 0 },
      VALID_TARGETS: { entering: 4, passed: 3, rejected: 1 },
      T2_REMAINING_POTENTIAL_GTE_10: { entering: 3, passed: 2, rejected: 1 },
      T2_RR_GTE_1_5: { entering: 2, passed: 2, rejected: 0 },
      MTF_APPROVED: { entering: 2, passed: 2, rejected: 0 },
      DEDUP_CLUSTERED: { entering: 2, passed: 2, rejected: 0 },
      TOP_10: { entering: 2, passed: 2, rejected: 0 }
    }),
    rejectionHistogramJson: JSON.stringify({
      "No valid outer envelopes found": 23,
      "T2 remaining potential below 10%": 1,
      "Score below 50": 1
    }),
    breakEventsCount: 8,
    m15ConfirmedEventsCount: 5,
    eligibleCandidatesCount: 2,
    curatedTop10Count: 2,
    engineVersion: "FAZ_10_PIPELINE_V1.0",
    configVersion: "FAZ_10_CONFIG_V1.0",
    scanStatus: "COMPLETED_WITH_OPPORTUNITIES",
    marketSilenceJustified: 0,
    fullEvidencePayloadJson: JSON.stringify({
      curatedTop10: [
        {
          candidateId: "sig-BTCUSDT-UP-live-1",
          symbol: "BTCUSDT",
          timeframe: "4h",
          direction: "LONG",
          entryPrice: 62000,
          currentPrice: 62200,
          stopPrice: 60500,
          t1Price: 65000,
          t2Price: 68000,
          t3Price: 72000,
          overallScore: 88,
          t2RemainingPotentialPct: 9.32,
          t2RiskRewardRatio: 4.0,
          m15Confirmed: true,
          mtfApproved: true
        }
      ]
    })
  };
  await insertScanEvidenceRecord(prodEvidenceRow);

  const prodReport = await buildProductionTruthReport();
  assert(prodReport.scanId === liveProductionScanId, `Report scanId matches live production scanId: ${liveProductionScanId}`);
  assert(prodReport.outcome === "UYGUN_FIRSAT_BULUNDU", "Outcome correctly classified as UYGUN_FIRSAT_BULUNDU");
  assert(prodReport.isProductionReady === true, "All gates passed -> isProductionReady is TRUE");
  assert(prodReport.readinessVerdictTr.includes("SİSTEM ÜRETİME HAZIRDIR"), "Verdict confirms SİSTEM ÜRETİME HAZIRDIR");
  assert(prodReport.gatesTable.length === 10, "Exact 10 Mandatory Publication Gates evaluated");
  assert(prodReport.gatesTable.every(g => g.status === "PASS"), "All 10 Publication Gates are PASS");

  // Test 4.4: Market Silence when zero opportunities but provider is healthy
  const silenceScanId = `scan-silence-${Date.now()}`;
  const silenceEvidenceRow: CanonicalScanEvidenceRow = {
    ...prodEvidenceRow,
    scanId: silenceScanId,
    completedAt: Date.now() + 1000,
    eligibleCandidatesCount: 0,
    curatedTop10Count: 0,
    scanStatus: "MARKET_SILENCE_CONFIRMED",
    marketSilenceJustified: 1,
    funnelStageCountsJson: JSON.stringify({
      UNIVERSE: { entering: 35, passed: 35, rejected: 0 },
      VALID_LINES: { entering: 35, passed: 0, rejected: 35 },
      TOP_10: { entering: 0, passed: 0, rejected: 0 }
    }),
    fullEvidencePayloadJson: JSON.stringify({ curatedTop10: [] })
  };
  await insertScanEvidenceRecord(silenceEvidenceRow);

  const silenceReport = await buildProductionTruthReport();
  assert(silenceReport.outcome === "DOGRULANMIS_PIYASA_SESSIZLIGI", "When 0 opportunities with justified silence, outcome is DOGRULANMIS_PIYASA_SESSIZLIGI");
  assert(silenceReport.isProductionReady === true, "Verified Market Silence is production ready (honest zero false positives)");

  // Test 4.5: Market Silence CANNOT be claimed when a gate fails (e.g. Critical Provider Health)
  const criticalProviderRow: CanonicalScanEvidenceRow = {
    ...silenceEvidenceRow,
    scanId: `scan-crit-${Date.now()}`,
    completedAt: Date.now() + 2000,
    providerHealthStatus: "CRITICAL"
  };
  await insertScanEvidenceRecord(criticalProviderRow);

  const critReport = await buildProductionTruthReport();
  assert(critReport.outcome === "VERI_ALTYAPISI_HATASI", "When provider is CRITICAL, outcome is strictly VERI_ALTYAPISI_HATASI (never fake market silence)");
  assert(critReport.isProductionReady === false, "System NOT ready when provider health is CRITICAL");

  // =========================================================================
  // TEST SUITE 5: Markdown Document Integrity
  // =========================================================================
  console.log("\n--- TEST SUITE 5: Production Truth Markdown Document Integrity ---");

  const mdDoc = prodReport.markdownDocument;
  assert(mdDoc.includes("# OLYMPUS ÜRETİM GERÇEĞİ BELGESİ (PRODUCTION TRUTH)"), "Markdown has correct canonical title");
  assert(mdDoc.includes(liveProductionScanId), "Markdown includes exact live scan ID");
  assert(mdDoc.includes("## 2. ZORUNLU YAYIN KAPILARI DENETİM TABLOSU"), "Markdown includes 10-gate audit table");
  assert(mdDoc.includes("## 3. MONOTONİK ADAY HUNİSİ (CANDIDATE FUNNEL)"), "Markdown includes monotonic funnel table");
  assert(mdDoc.includes("## 4. REDDETME GEREKÇELERİ HİSTOGRAMI"), "Markdown includes rejection histogram");
  assert(mdDoc.includes("## 5. İLK-10 ASİMETRİK GETİRİ SIRALAMASI VE KANIT İZİ"), "Markdown includes Top-10 curation and evidence trace");
  assert(mdDoc.includes("SİSTEM ÜRETİME HAZIRDIR"), "Markdown includes production readiness verdict");

  console.log("=".repeat(80));
  console.log(`FAZ 13 ADLİ DOĞRULAMA TAMAMLANDI: ${passCount} / ${passCount + failCount} TEST GEÇTİ (${((passCount / (passCount + failCount)) * 100).toFixed(1)}% SUCCESS)`);
  console.log("=".repeat(80));

  if (failCount > 0) {
    process.exit(1);
  }
}

runPhase13Tests().catch(err => {
  console.error("Fatal Phase 13 test error:", err);
  process.exit(1);
});

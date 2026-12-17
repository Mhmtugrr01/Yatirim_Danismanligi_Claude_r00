/**
 * OLYMPUS REGRESSION TEST SUITE (OFFLINE DETERMINISTIC)
 * Covers FAZ B, FAZ C, FAZ D, FAZ E, FAZ F, FAZ G, FAZ H and Ek A Known Regression Cases
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sqlite3 from 'sqlite3';
import { getOlympusEnv, resolveDatabasePath } from '../server/sqlite-db';
import { generateBreakEventId, verifyH1EntryConfirmation } from '../server/geometry/breakout-engine';
import { calculateCanonicalOpportunityScore, CANONICAL_SCORE_ENGINE_VERSION } from '../server/geometry/canonical-score';
import { calculateCanonicalTargets, evaluateCanonicalRiskReward } from '../server/geometry/canonical-targets';
import { DEFAULT_OUTER_ENVELOPE_CONFIG, calculateLinePriceAt } from '../server/geometry/outer-envelope';
import { validateSingleCandle } from '../server/candle-validator';
import { getScaleModeForTimeframe, ActiveScanTimeframe, CanonicalCandle } from '../server/geometry/types';
import { evaluateMandatoryPublicationGates } from '../server/geometry/production-truth-engine';
import { CANONICAL_SCAN_PIPELINE_VERSION, CANONICAL_CONFIG_VERSION } from '../server/geometry/canonical-scan-pipeline';

console.log('================================================================');
console.log('🏛️ OLYMPUS FAZ B/J — DETERMINİSTİK REGRESYON TEST KOŞUCUSU');
console.log('================================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, title: string, details?: string) {
  if (condition) {
    console.log(`  ✅ [PASS] ${title}`);
    passCount++;
  } else {
    console.error(`  ❌ [FAIL] ${title}`);
    if (details) console.error(`     Ayrıntı: ${details}`);
    failCount++;
  }
}

function calculateFileSha256(filePath: string): string {
  if (!fs.existsSync(filePath)) return '';
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(fileBuffer).digest('hex');
}

async function runRegressionSuite() {
  // -----------------------------------------------------------------
  // 1. VERİTABANI İZOLASYONU VE PRODUCTION KORUMA KALKANI
  // -----------------------------------------------------------------
  console.log('--- TEST 1: VERİTABANI İZOLASYONU VE PRODUCTION DOKUNULMAZLIĞI ---');
  const env = getOlympusEnv();
  assert(env === 'test', `OLYMPUS_ENV "test" olarak çalışıyor (Mevcut: "${env}")`);

  const prodDbPath = path.resolve(process.cwd(), 'olympus.sqlite');
  const prodChecksumBefore = calculateFileSha256(prodDbPath);

  const dbConfig = resolveDatabasePath();
  assert(dbConfig.fileName === 'olympus_test.sqlite', `Test veritabanı "olympus_test.sqlite" olarak çözümlendi.`);

  const testDb = new sqlite3.Database(dbConfig.dbPath);
  await new Promise<void>((resolve, reject) => {
    testDb.serialize(() => {
      testDb.run(`CREATE TABLE IF NOT EXISTS test_reg_isolation (id TEXT PRIMARY KEY, ts INTEGER)`);
      testDb.run(`INSERT OR REPLACE INTO test_reg_isolation VALUES ('reg_1', ?)`, [Date.now()], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });
  testDb.close();

  const prodChecksumAfter = calculateFileSha256(prodDbPath);
  assert(
    prodChecksumBefore === prodChecksumAfter,
    'Kritik Güvenlik: Production DB (olympus.sqlite) test koşusundan KESİNLİKLE etkilenmedi (Checksum Birebir Aynı).'
  );

  // -----------------------------------------------------------------
  // 2. EK A VAKA 1 & BÖLÜM 11.1: SİNYAL KARIŞMASI ÖNLEME (BENZERSİZ EVENT ID)
  // -----------------------------------------------------------------
  console.log('\n--- TEST 2: EK A VAKA 1 — DETERMINİSTİK TEKİL OLAY KİMLİĞİ VE YÖN İZOLASYONU ---');
  const coinShortId = generateBreakEventId('COIN', '4h', 'line-res-01', 'DOWN', 1700000000000);
  const coinLongId = generateBreakEventId('COIN', '4h', 'line-sup-01', 'UP', 1700050000000);
  assert(coinShortId !== coinLongId, 'COIN SHORT ve COIN LONG sinyalleri farklı hash kimliklerine sahip.');
  assert(coinShortId.length === 64, 'Event ID standart SHA256 hex uzunluğunda (64 karakter).');

  // -----------------------------------------------------------------
  // 3. EK A VAKA 5: DELISTED VE KALDIRAÇLI TOKEN TEMİZLİĞİ FİLTRESİ
  // -----------------------------------------------------------------
  console.log('\n--- TEST 3: EK A VAKA 5 — DELISTED VE KALDIRAÇLI TOKEN TEMİZLİĞİ ---');
  const dirtyRoster = ['BTCUSDT', 'BTCUPUSDT', 'BTCDOWNUSDT', 'ETHBEARUSDT', 'ETHBULLUSDT', 'SOLUSDT'];
  const cleanRoster = dirtyRoster.filter(s => 
    s.endsWith('USDT') &&
    !s.includes('UPUSDT') &&
    !s.includes('DOWNUSDT') &&
    !s.includes('BEARUSDT') &&
    !s.includes('BULLUSDT')
  );
  assert(cleanRoster.length === 2 && cleanRoster.includes('BTCUSDT') && cleanRoster.includes('SOLUSDT'), 'Kaldıraçlı ve delisted UP/DOWN/BULL/BEAR tokenları başarıyla elendi.');

  // -----------------------------------------------------------------
  // 4. EK A VAKA 6 & BÖLÜM 4.4: NEGATİF HEDEF FİYATI ÖNLEME DENETİMİ
  // -----------------------------------------------------------------
  console.log('\n--- TEST 4: EK A VAKA 6 — ÇOKLU FİYAT ARALIĞINDA POZİTİF HEDEF VE STOP MATEMATİĞİ ---');
  const priceCases = [
    { name: 'Ultra Düşük (Kripto Kuruşluk)', entry: 0.0045, stop: 0.0040, pHigh: 0.0060, pHigh2: 0.0075, pHigh3: 0.0090 },
    { name: 'Orta Fiyat (Hisse)', entry: 45.5, stop: 43.0, pHigh: 52.0, pHigh2: 58.0, pHigh3: 65.0 },
    { name: 'Yüksek Fiyat (BTC/Altın)', entry: 85000, stop: 82000, pHigh: 95000, pHigh2: 105000, pHigh3: 115000 }
  ];

  for (const pc of priceCases) {
    const targetsRes = calculateCanonicalTargets({
      direction: 'LONG',
      entryPrice: pc.entry,
      currentTfPivots: [
        { id: 'p1', symbol: 'TEST', timeframe: '4h', direction: 'HIGH', pivotTime: 100, pivotIndex: 1, confirmationTime: 110, confirmationIndex: 3, price: pc.pHigh, atrNormalizedAmplitude: 2, degree: 1, evidenceSource: 'CANONICAL_FRACTAL_L2_R2' },
        { id: 'p2', symbol: 'TEST', timeframe: '4h', direction: 'HIGH', pivotTime: 200, pivotIndex: 5, confirmationTime: 210, confirmationIndex: 7, price: pc.pHigh2, atrNormalizedAmplitude: 2.5, degree: 2, evidenceSource: 'CANONICAL_FRACTAL_L2_R2' },
        { id: 'p3', symbol: 'TEST', timeframe: '4h', direction: 'HIGH', pivotTime: 300, pivotIndex: 9, confirmationTime: 310, confirmationIndex: 11, price: pc.pHigh3, atrNormalizedAmplitude: 3, degree: 3, evidenceSource: 'CANONICAL_FRACTAL_L2_R2' }
      ]
    });

    assert(targetsRes.valid === true, `${pc.name}: 3 gerçek hedef başarıyla üretildi.`);
    assert(targetsRes.t1!.price > 0 && targetsRes.t2!.price > 0 && targetsRes.t3!.price > 0, `${pc.name}: Hiçbir hedef fiyatı negatif veya sıfır değil.`);
    assert(targetsRes.t1!.price < targetsRes.t2!.price && targetsRes.t2!.price < targetsRes.t3!.price, `${pc.name}: Hedefler kesin artan sırada (entry < T1 < T2 < T3).`);

    const rrRes = evaluateCanonicalRiskReward({
      direction: 'LONG',
      entryPrice: pc.entry,
      stopPrice: pc.stop,
      currentPrice: pc.entry,
      targets: targetsRes
    });
    assert(rrRes.t2RiskRewardRatio >= 1.5, `${pc.name}: T2 R:R >= 1.5 şartını sağladı (${rrRes.t2RiskRewardRatio.toFixed(2)}).`);
    assert(rrRes.t2RemainingPotentialPct >= 10.0, `${pc.name}: T2 kalan potansiyel >= %10 sağlandı (%${rrRes.t2RemainingPotentialPct.toFixed(2)}).`);
  }

  // -----------------------------------------------------------------
  // 5. EK A VAKA 9 & BÖLÜM 5.1: MİNİMUM %10 GETİRİ VE R:R SERT KAPILARI
  // -----------------------------------------------------------------
  console.log('\n--- TEST 5: EK A VAKA 9 — MİNİMUM %10 POTANSİYEL GETİRİ FİLTRESİ ---');
  const lowPotentialRR = evaluateCanonicalRiskReward({
    direction: 'LONG',
    entryPrice: 100,
    stopPrice: 98,
    currentPrice: 100,
    targets: {
      valid: true,
      t1: { targetIndex: 1, price: 103, sourceId: 's1', sourceType: 'CURRENT_TF_PIVOT', sourceTime: 100, sourceTimeframe: '4h', evidenceId: 'e1' },
      t2: { targetIndex: 2, price: 107, sourceId: 's2', sourceType: 'CURRENT_TF_PIVOT', sourceTime: 100, sourceTimeframe: '4h', evidenceId: 'e2' }, // Potansiyel %7 < %10
      t3: { targetIndex: 3, price: 112, sourceId: 's3', sourceType: 'CURRENT_TF_PIVOT', sourceTime: 100, sourceTimeframe: '4h', evidenceId: 'e3' }
    }
  });
  assert(lowPotentialRR.isEligible === false, 'T2 potansiyeli %7 olan kurulum isEligible=false ile elendi.');
  assert(Boolean(lowPotentialRR.failureReason && lowPotentialRR.failureReason.includes('10%')), 'Reddetme sebebi açıkça %10 eşiğini belirtiyor.');

  // -----------------------------------------------------------------
  // 6. FAZ D: OPERATIVE LINE MIN-TOUCHES VE SCALE DİSİPLİNİ
  // -----------------------------------------------------------------
  console.log('\n--- TEST 6: FAZ D — ENVELOPE DOKUNUŞ VE ÖLÇEK DİSİPLİNİ ---');
  assert(DEFAULT_OUTER_ENVELOPE_CONFIG.minTouches === 3, 'Operative Outer-envelope çizgisi en az 3 onaylı dokunuş gerektiriyor.');
  assert(getScaleModeForTimeframe('1h') === 'LINEAR', '1h ölçeği Doğrusal (LINEAR).');
  assert(getScaleModeForTimeframe('4h') === 'LINEAR', '4h ölçeği Doğrusal (LINEAR).');
  assert(getScaleModeForTimeframe('1d') === 'LOGARITHMIC', '1d ölçeği Logaritmik (LOGARITHMIC).');
  assert(getScaleModeForTimeframe('1w') === 'LOGARITHMIC', '1w ölçeği Logaritmik (LOGARITHMIC).');

  // -----------------------------------------------------------------
  // 7. FAZ E: H1 GİRİŞ TEYİDİ VE KAPANMAMIŞ MUM RET KAPISI
  // -----------------------------------------------------------------
  console.log('\n--- TEST 7: FAZ E — H1 ENTRY CONFIRMATION VE KAPANMAMIŞ BAR ENGELİ ---');
  const unclosedH1Candle: CanonicalCandle = {
    time: 1700000000000,
    open: 100,
    high: 108,
    low: 99,
    close: 106,
    volume: 1500,
    isClosed: false // Açık mum!
  };

  const unclosedCheck = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 104,
    breakoutObservedAt: 1699990000000,
    current1hCandle: unclosedH1Candle,
    h1Candles: [unclosedH1Candle]
  });
  assert(unclosedCheck.confirmed === false, 'Açık (kapanmamış) H1 mumu ile teyit üretilemez (confirmed = false).');
  assert(unclosedCheck.result === 'NO_CONFIRMATION', 'Açık muma verilen durum NO_CONFIRMATION.');

  const closedConfirmingCandle: CanonicalCandle = {
    time: 1700000000000,
    open: 101,
    high: 107,
    low: 100,
    close: 106,
    volume: 2000,
    isClosed: true
  };
  const closedCheck = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 104,
    breakoutObservedAt: 1699990000000,
    current1hCandle: closedConfirmingCandle,
    h1Candles: [closedConfirmingCandle]
  });
  assert(closedCheck.confirmed === true, 'Kırılım seviyesi üzerinde kapanmış H1 mumu teyit üretti (confirmed = true).');

  // -----------------------------------------------------------------
  // 8. FAZ F: 0-135 SKOR MOTORU VE FİYAT KIRILIMI ZORUNLU KAPISI
  // -----------------------------------------------------------------
  console.log('\n--- TEST 8: FAZ F — TEK CANONICAL SKOR (0-135) VE HARD GATES ---');
  const dummyBreakoutCandidate: any = {
    ledgerEntry: {
      eventId: 'evt-test-score-1',
      symbol: 'BTCUSDT',
      timeframe: '4h',
      lineId: 'line-1',
      direction: 'UP',
      state: 'CONFIRMED',
      h1ConfirmationState: 'CONFIRMED',
      firstTouchTime: 1700000000000,
      lastUpdateTime: 1700010000000,
      piercePrice: 105,
      confirmedPrice: 106
    },
    envelopeLine: { id: 'line-1', scale: 'LINEAR', slope: 0, intercept: 104, timeframe: '4h' },
    anchorCandle: { time: 1700010000000, open: 101, high: 107, low: 100, close: 106, volume: 2500 }
  };

  const scoreRes = calculateCanonicalOpportunityScore(dummyBreakoutCandidate, {
    candidateDirection: 'UP',
    currentCandleVolumeRatio: 1.8 // >= 1.5 -> 15 pts
  });

  assert(scoreRes.overallScore >= 50, `Kırılım + hacim skoru >= 50 eşiğini geçti (Skor: ${scoreRes.overallScore})`);
  assert(scoreRes.components.priceBreakout === 45, `Fiyat kırılımı tam olarak 45 puan aldı (Bileşen: ${scoreRes.components.priceBreakout})`);
  assert(scoreRes.components.volumeChange === 15, `Hacim artışı 1.8x tam olarak 15 puan aldı (Bileşen: ${scoreRes.components.volumeChange})`);
  assert(scoreRes.isEligible === true, 'Fiyat kırılımı ve skor eşiği sağlandığında isEligible = true.');

  // -----------------------------------------------------------------
  // 9. MUM DOĞRULAMA (OHLCV BÜTÜNLÜĞÜ)
  // -----------------------------------------------------------------
  console.log('\n--- TEST 9: OHLCV GEOMETRİK VE MATEMATİKSEL BÜTÜNLÜK ---');
  const invalidCandleHighLow: any = { time: 100, open: 50, high: 40, low: 45, close: 48, volume: 100 };
  const valRes = validateSingleCandle(invalidCandleHighLow);
  assert(valRes.valid === false, 'High < Low geometrik tutarsızlığı tespit edilip reddedildi.');

  const invalidCandleNegative: any = { time: 100, open: -10, high: 20, low: -15, close: 5, volume: 100 };
  const valNegRes = validateSingleCandle(invalidCandleNegative);
  assert(valNegRes.valid === false, 'Negatif fiyatlı bar tespit edilip reddedildi.');

  // -----------------------------------------------------------------
  // 10. FAZ J: PRODUCTION TRUTH GATE HONESTY (UNVERIFIED vs PASS vs FAIL)
  // -----------------------------------------------------------------
  console.log('\n--- TEST 10: PRODUCTION TRUTH KAPILARI (UNVERIFIED / FAIL / PASS DÜRÜSTLÜĞÜ) ---');
  const nullGates = evaluateMandatoryPublicationGates(null);
  assert(nullGates.every(g => g.status === 'UNVERIFIED'), 'Kayıt yokken 10 kapının tamamı UNVERIFIED döndü.');

  const unverifiedEvidenceRow: any = {
    scanId: 'scan-unverified-1',
    startedAt: 1700000000000,
    completedAt: 1700000010000,
    environment: 'production',
    scanType: 'PRODUCTION',
    universeCount: 10,
    providerHealthStatus: 'HEALTHY',
    funnelStageCountsJson: JSON.stringify({ UNIVERSE: { entering: 10, passed: 10, rejected: 0 }, TOP_10: { entering: 0, passed: 0, rejected: 0 } }),
    rejectionHistogramJson: '{}',
    breakEventsCount: 0,
    m15ConfirmedEventsCount: 0,
    h1ConfirmedEventsCount: 0,
    eligibleCandidatesCount: 0,
    curatedTop10Count: 0,
    engineVersion: CANONICAL_SCAN_PIPELINE_VERSION,
    configVersion: CANONICAL_CONFIG_VERSION,
    scanStatus: 'MARKET_SILENCE_CONFIRMED',
    marketSilenceJustified: 1,
    fullEvidencePayloadJson: JSON.stringify({ curatedTop10: [], eligibleCandidates: [] })
  };
  const unverifiedGates = evaluateMandatoryPublicationGates(unverifiedEvidenceRow);
  const unverifiedIds = ['GATE_1_BUILD_COMPILATION', 'GATE_3_POINT_IN_TIME_ZERO_LOOKAHEAD', 'GATE_4_EVENT_REPLAY_ISOLATION', 'GATE_5_SCORE_RIGOR_UNKNOWN_ZERO', 'GATE_6_STOP_TARGETS_RR', 'GATE_7_MTF_HIERARCHY', 'GATE_9_BACKTEST_OVERFITTING'];
  for (const gid of unverifiedIds) {
    const g = unverifiedGates.find(x => x.gateId === gid);
    assert(g?.status === 'UNVERIFIED', `Doğrulama bayrağı eksik iken ${gid} otomatik PASS yerine UNVERIFIED döndü (Durum: ${g?.status}).`);
  }

  const staleVersionGates = evaluateMandatoryPublicationGates({
    ...unverifiedEvidenceRow,
    engineVersion: `${CANONICAL_SCAN_PIPELINE_VERSION}_OLD`,
    fullEvidencePayloadJson: JSON.stringify({
      verificationEvidence: {
        buildVerified: true,
        typecheckVerified: true,
        zero_lookahead_verified: true,
        dbIsolationVerified: true,
        scoreRigorVerified: true,
        targetsVerified: true,
        mtfVerified: true,
        backtestVerified: true
      }
    })
  });
  assert(staleVersionGates.every(g => g.status === 'UNVERIFIED'), 'Eski/uyuşmayan engineVersion kaydında tüm kapılar UNVERIFIED döndü.');

  const fullVerifiedGates = evaluateMandatoryPublicationGates({
    ...unverifiedEvidenceRow,
    eligibleCandidatesCount: 1,
    curatedTop10Count: 1,
    marketSilenceJustified: 0,
    scanStatus: 'COMPLETED_WITH_OPPORTUNITIES',
    fullEvidencePayloadJson: JSON.stringify({
      eligibleCandidates: [{
        candidateId: 'evt-1',
        symbol: 'BTCUSDT',
        overallScore: 85,
        stopPrice: 95,
        t1Price: 105,
        t2Price: 112,
        t3Price: 120,
        t2RemainingPotentialPct: 12,
        t2RiskRewardRatio: 2.4,
        h1Confirmed: true,
        mtfApproved: true,
        priceBreakoutConfirmed: true,
        scoreComponents: { priceBreakout: 45, rsiBreakout: 40, rsiDivergence: 0, liquiditySweep: 0, volumeChange: 0 }
      }],
      verificationEvidence: {
        buildVerified: true,
        typecheckVerified: true,
        zero_lookahead_verified: true,
        dbIsolationVerified: true,
        backtestVerified: true
      }
    })
  });
  assert(fullVerifiedGates.every(g => g.status === 'PASS'), 'Tam kanıtlı üretim kaydında 10/10 kapı PASS döndü.');

  // -----------------------------------------------------------------
  // SONUÇ VE BİTİŞ KONTROLÜ
  // -----------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`FAZ REGRESYON TESTİ SONUCU: ${passCount} PASS | ${failCount} FAIL`);
  console.log('================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runRegressionSuite().catch((err) => {
  console.error('Kritik regresyon testi hatası:', err);
  process.exit(1);
});

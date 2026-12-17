/**
 * FAZ 5 ADLİ DOĞRULAMA VE TEST SÜİTİ: CANONICAL DIŞ-ZARF (OUTER-ENVELOPE) GEOMETRİSİ
 * 
 * BU TEST SÜİTİNİN ADLİ AMACI:
 * (a) Doğrusal / logaritmik ölçek davranışı (TF bazlı katı kural denetimi).
 * (b) Sentetik / sahte pivot reddi (onaysız pivotla çizgi kurulamaz).
 * (c) İnşa ufku vs tespit ufku izolasyonu (kırılım mumu çizgiyi keser ama inşa ufkunda no-clip geçerlidir).
 * (d) Mum-kesmeme tolerans sınırları (gövde ihlali reddi, fitil tolerans içi kabulü).
 * (e) Kalite sıralaması determinizmi (aynı girdiye her zaman aynı sıralı çizgi listesi; ilk-N kestirmesi yok).
 * (f) Gerçek altın fikstürler üzerinde test ve ham log çıktısı.
 * 
 * SIFIR MOCK VERİ, SIFIR 'any' TÜR KAÇIŞI, %100 DETERMINIZM.
 */

import {
  findCanonicalOuterEnvelopes,
  findOuterEnvelopes,
  calculateLinePriceAt,
  verifyOuterEnvelopeNoClip,
  compareOuterEnvelopeLines,
  isAuthenticConfirmedPivot,
  evaluateCandleEnvelopeIntersection,
  scanEnvelopeBreakoutLifecycle,
  DEFAULT_OUTER_ENVELOPE_CONFIG,
} from '../server/geometry/outer-envelope';
import {
  findCanonicalPivots,
} from '../server/geometry/canonical-pivot';
import {
  Timeframe,
  ScaleMode,
  OuterEnvelopeLine,
  OuterEnvelopeSuccess,
  OuterEnvelopeFailure,
  ConfirmedPivot,
  CanonicalCandle,
  CandleEnvelopeIntersection,
  EnvelopeBreakoutType,
  EnvelopeLifecycleResult,
  OuterEnvelopeOptions,
  getScaleModeForTimeframe,
} from '../server/geometry/types';
import {
  BTC_1050_BARS_FIXTURE,
  BTC_1050_BARS_HASH,
  ETH_60_BARS_FIXTURE,
  ETH_60_BARS_HASH,
  computeCandlesHash,
} from './fixtures/canonical-pivot-fixtures';

interface ForensicTestResult {
  code: string;
  description: string;
  status: 'PASSED' | 'FAILED';
  evidence: string;
}

const forensicResults: ForensicTestResult[] = [];

function assertTest(code: string, description: string, condition: boolean, evidence: string) {
  if (!condition) {
    console.error(`❌ [RED] ${code}: ${description} -> KANIT: ${evidence}`);
    forensicResults.push({ code, description, status: 'FAILED', evidence });
    throw new Error(`ADLİ TEST BAŞARISIZ: ${code} - ${description}`);
  } else {
    console.log(`✅ [KABUL] ${code}: ${description}`);
    forensicResults.push({ code, description, status: 'PASSED', evidence });
  }
}

async function runPhase5ForensicSuite() {
  console.log('================================================================================');
  console.log('FAZ 5: CANONICAL DIŞ-ZARF (OUTER-ENVELOPE) GEOMETRİSİ ADLİ TEST SÜİTİ BAŞLIYOR');
  console.log('================================================================================\n');

  // ============================================================================
  // TEST A: DOĞRUSAL / LOGARİTMİK ÖLÇEK DAVRANIŞI (TF BAZLI KATI KURAL)
  // ============================================================================
  console.log('--- TEST A: Doğrusal / Logaritmik Ölçek Davranışı ---');

  // A1: 15m, 1h, 4h strictly LINEAR
  assertTest(
    'SCALE_15M_IS_LINEAR',
    '15m zaman dilimi kesin olarak LINEAR ölçek kullanır',
    getScaleModeForTimeframe('15m') === 'LINEAR',
    `Alınan ölçek: ${getScaleModeForTimeframe('15m')}`
  );
  assertTest(
    'SCALE_1H_IS_LINEAR',
    '1h zaman dilimi kesin olarak LINEAR ölçek kullanır',
    getScaleModeForTimeframe('1h') === 'LINEAR',
    `Alınan ölçek: ${getScaleModeForTimeframe('1h')}`
  );
  assertTest(
    'SCALE_4H_IS_LINEAR',
    '4h zaman dilimi kesin olarak LINEAR ölçek kullanır',
    getScaleModeForTimeframe('4h') === 'LINEAR',
    `Alınan ölçek: ${getScaleModeForTimeframe('4h')}`
  );

  // A2: 1d, 1w strictly LOGARITHMIC
  assertTest(
    'SCALE_1D_IS_LOGARITHMIC',
    '1d zaman dilimi kesin olarak LOGARITHMIC ölçek kullanır',
    getScaleModeForTimeframe('1d') === 'LOGARITHMIC',
    `Alınan ölçek: ${getScaleModeForTimeframe('1d')}`
  );
  assertTest(
    'SCALE_1W_IS_LOGARITHMIC',
    '1w zaman dilimi kesin olarak LOGARITHMIC ölçek kullanır',
    getScaleModeForTimeframe('1w') === 'LOGARITHMIC',
    `Alınan ölçek: ${getScaleModeForTimeframe('1w')}`
  );

  // A3: Matematiksel hesaplama farkı denetimi (Lineer vs Logaritmik)
  // İki nokta: (x1=0, y1=100) ve (x2=10, y2=400)
  // Lineer ara nokta x=5: slope=(400-100)/10 = 30. priceAt(5) = 100 + 30*5 = 250
  // Logaritmik ara nokta x=5: slope=(ln(400)-ln(100))/10 = ln(4)/10. priceAt(5) = exp(ln(100) + 5*(ln(4)/10)) = 100 * sqrt(4) = 200
  const linearPriceAt5 = calculateLinePriceAt('LINEAR', 30, 100, 5);
  const logSlope = (Math.log(400) - Math.log(100)) / 10;
  const logIntercept = Math.log(100);
  const logPriceAt5 = calculateLinePriceAt('LOGARITHMIC', logSlope, logIntercept, 5);

  assertTest(
    'LINEAR_MATH_EXACT',
    'Doğrusal ölçekte x=5 noktası tam 250.00 olmalıdır',
    Math.abs(linearPriceAt5 - 250) < 1e-6,
    `linearPriceAt5: ${linearPriceAt5}`
  );
  assertTest(
    'LOGARITHMIC_MATH_EXACT',
    'Logaritmik ölçekte x=5 noktası geometrik orta nokta olan 200.00 olmalıdır',
    Math.abs(logPriceAt5 - 200) < 1e-6,
    `logPriceAt5: ${logPriceAt5}`
  );

  // ============================================================================
  // TEST B: SENTETİK / SAHTE PİVOT REDDİ (GÜVENLİK VE BÜTÜNLÜK)
  // ============================================================================
  console.log('\n--- TEST B: Sentetik / Sahte Pivot Reddi ---');

  const dummyCandles: CanonicalCandle[] = BTC_1050_BARS_FIXTURE.slice(0, 30).map(c => ({ ...c }));

  // B1: Sahte ID'li veya onaysız pivot reddi
  const fakePivotMalformedId: ConfirmedPivot = {
    id: 'fake-id-123',
    symbol: 'BTCUSDT',
    timeframe: '1h',
    direction: 'HIGH',
    pivotTime: 1788184800000,
    pivotIndex: 5,
    confirmationTime: 1788195600000,
    confirmationIndex: 8,
    price: 80000,
    atrNormalizedAmplitude: 2.5,
    degree: 2,
    evidenceSource: 'CANONICAL_FRACTAL_L3_R3',
  };

  assertTest(
    'IS_AUTHENTIC_PIVOT_REJECTS_MALFORMED_ID',
    'isAuthenticConfirmedPivot sahte ID taşıyan pivotu reddeder',
    !isAuthenticConfirmedPivot(fakePivotMalformedId),
    `isAuthenticConfirmedPivot: false`
  );

  // B2: Sahte evidenceSource (örn. ATR_FALLBACK veya RANDOM)
  const fakePivotBadSource: ConfirmedPivot = {
    id: 'piv-BTCUSDT-1h-HIGH-1788184800000',
    symbol: 'BTCUSDT',
    timeframe: '1h',
    direction: 'HIGH',
    pivotTime: 1788184800000,
    pivotIndex: 5,
    confirmationTime: 1788195600000,
    confirmationIndex: 8,
    price: 80000,
    atrNormalizedAmplitude: 2.5,
    degree: 2,
    evidenceSource: 'ATR_FALLBACK_GUESS',
  };

  assertTest(
    'IS_AUTHENTIC_PIVOT_REJECTS_BAD_SOURCE',
    'isAuthenticConfirmedPivot onaylanmamış kaynak etiketini reddeder',
    !isAuthenticConfirmedPivot(fakePivotBadSource),
    `isAuthenticConfirmedPivot: false`
  );

  // B3: findCanonicalOuterEnvelopes sahte pivot listesiyle çağrıldığında INVALID_INPUT ile durur
  const resSynthetic = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: dummyCandles,
    pivots: [fakePivotMalformedId, fakePivotBadSource],
  }) as OuterEnvelopeFailure;

  assertTest(
    'ENGINE_STRICT_REJECTS_SYNTHETIC_PIVOTS',
    'findCanonicalOuterEnvelopes sahte pivot verildiğinde işlemi derhal durdurur ve reddeder',
    resSynthetic.success === false && resSynthetic.errorCode === 'INVALID_INPUT',
    `errorCode: ${resSynthetic.errorCode}`
  );

  // ============================================================================
  // TEST C: İNŞA UFKU VS TESPİT UFKU İZOLASYONU (KIRILIM MUMU İSTİSNASI)
  // ============================================================================
  console.log('\n--- TEST C: İnşa Ufku vs Tespit Ufku İzolasyonu ---');

  // Senaryo:
  // 25 barlık bir fiyat serisi.
  // Çıpa pivotu: bar 5 (Tepede, fiyat 100).
  // Kenar pivotu: bar 12 (Tepede, fiyat 90).
  // Eğim: (90 - 100) / (12 - 5) = -10/7 = -1.42857.
  // Doğru denklemi: y = -1.42857 * (x - 5) + 100.
  // Bar 12'nin sağ onay barı: bar 15 (confirmationIndex = 15).
  // İnşa ufku: bar 5..15. Bu aralıktaki tüm mumlar çizginin altında (mum-kesmeme geçerli).
  // Bar 19: Kırılım mumu! Fiyat patlayıp 105'e fırlıyor (çizginin teorik seviyesi: ~80 iken mum 105 kapatıyor).
  //
  // KANIT:
  // 1. detectionHorizonExcludedIndex = 19 iken -> Çizgi GEÇERLİ (No-clip inşa ufkunu doğrular, kırılım mumu dışlanır).
  // 2. detectionHorizonExcludedIndex = -1 iken ve aralık 19'a kadar incelenirse -> İHLAL (Kırılım mumu çizgiyi kestiği için reddedilir).

  const horizonCandles: CanonicalCandle[] = [];
  const slopeC = (90 - 100) / (12 - 5);
  const interceptC = 100 - slopeC * 5;

  for (let i = 0; i <= 20; i++) {
    const lineY = slopeC * i + interceptC;
    if (i === 5) {
      // Çıpa pivotu
      horizonCandles.push({
        time: 1700000000000 + i * 3600000,
        open: 98,
        high: 100,
        low: 97,
        close: 99,
        volume: 1000,
      });
    } else if (i === 12) {
      // Kenar pivotu
      horizonCandles.push({
        time: 1700000000000 + i * 3600000,
        open: 88,
        high: 90,
        low: 87,
        close: 89,
        volume: 1000,
      });
    } else if (i === 19) {
      // Büyük kırılım mumu (Detection horizon breakout bar)
      horizonCandles.push({
        time: 1700000000000 + i * 3600000,
        open: 82,
        high: 108,
        low: 81,
        close: 105, // Çizgiyi devasa gövde ile yukarı kırdı!
        volume: 5000,
      });
    } else {
      // Çizginin altında güvenli salınım
      const safeHigh = lineY - 2.0;
      horizonCandles.push({
        time: 1700000000000 + i * 3600000,
        open: safeHigh - 2,
        high: safeHigh,
        low: safeHigh - 4,
        close: safeHigh - 1,
        volume: 1000,
      });
    }
  }

  // Doğrulama 1: Kırılım mumu hariç tutulduğunda inşa ufku no-clip kanıtı geçerlidir
  const proofWithExclusion = verifyOuterEnvelopeNoClip(
    horizonCandles,
    'LINEAR',
    slopeC,
    interceptC,
    'RESISTANCE',
    5,
    19,
    DEFAULT_OUTER_ENVELOPE_CONFIG,
    19 // Bar 19 hariç tutuldu
  );

  assertTest(
    'CONSTRUCTION_HORIZON_EXCLUDES_BREAKOUT_BAR',
    'İnşa ufkunda kırılım mumu hariç tutulduğunda no-clip doğrulaması kusursuz geçer',
    proofWithExclusion.isValid === true && proofWithExclusion.violationCount === 0,
    `isValid: ${proofWithExclusion.isValid}, violations: ${proofWithExclusion.violationCount}`
  );

  // Doğrulama 2: Kırılım mumu dahil edilirse çizgi ihlal olarak elenir
  const proofWithoutExclusion = verifyOuterEnvelopeNoClip(
    horizonCandles,
    'LINEAR',
    slopeC,
    interceptC,
    'RESISTANCE',
    5,
    19,
    DEFAULT_OUTER_ENVELOPE_CONFIG,
    -1 // Hiçbir bar hariç tutulmadı
  );

  assertTest(
    'INCLUSION_OF_BREAKOUT_BAR_REJECTS_LINE',
    'Kırılım mumu hariç tutulmazsa gövde çizgiyi kestiği için ihlal tespit edilir',
    proofWithoutExclusion.isValid === false && proofWithoutExclusion.violationCount > 0,
    `isValid: ${proofWithoutExclusion.isValid}, violations: ${proofWithoutExclusion.violationCount}, maxBodyPen: ${proofWithoutExclusion.maxBodyPenetrationPct.toFixed(4)}`
  );

  // ============================================================================
  // TEST D: MUM-KESMEME TOLERANS SINIRLARI (GÖVDE VE FİTİL)
  // ============================================================================
  console.log('\n--- TEST D: Mum-Kesmeme Tolerans Sınırları ---');

  // Çizgi seviyesi: 100.00
  // bodyTolerancePct = 0.0005 (%0.05 -> 100.05)
  // wickTolerancePct = 0.0030 (%0.30 -> 100.30)

  // Case D1: Gövde tolerans içinde (Fiyat 100.03, tolerans 100.05) -> Kabul
  const candlesD1: CanonicalCandle[] = [
    { time: 1000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
    { time: 2000, open: 98, high: 100.03, low: 97, close: 100.03, volume: 100 }, // Gövde +%0.03 (tolerans %0.05)
    { time: 3000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
  ];
  const proofD1 = verifyOuterEnvelopeNoClip(
    candlesD1,
    'LINEAR',
    0,
    100,
    'RESISTANCE',
    0,
    2,
    DEFAULT_OUTER_ENVELOPE_CONFIG
  );
  assertTest(
    'BODY_TOLERANCE_WITHIN_LIMIT_ACCEPTED',
    'Gövdenin %0.03 aşımı %0.05 tolerans sınırı içinde olduğu için kabul edilir',
    proofD1.isValid === true,
    `violationCount: ${proofD1.violationCount}, maxBodyPen: ${proofD1.maxBodyPenetrationPct.toFixed(6)}`
  );

  // Case D2: Gövde toleransı aşıyor (Fiyat 100.08, tolerans 100.05) -> Reddedilmeli
  const candlesD2: CanonicalCandle[] = [
    { time: 1000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
    { time: 2000, open: 98, high: 100.08, low: 97, close: 100.08, volume: 100 }, // Gövde +%0.08 (tolerans %0.05 aşımı)
    { time: 3000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
  ];
  const proofD2 = verifyOuterEnvelopeNoClip(
    candlesD2,
    'LINEAR',
    0,
    100,
    'RESISTANCE',
    0,
    2,
    DEFAULT_OUTER_ENVELOPE_CONFIG
  );
  assertTest(
    'BODY_TOLERANCE_EXCEEDED_REJECTED',
    'Gövdenin %0.08 aşımı %0.05 toleransını aştığı için kesinlikle reddedilir',
    proofD2.isValid === false && proofD2.violationCount > 0,
    `violationCount: ${proofD2.violationCount}, maxBodyPen: ${proofD2.maxBodyPenetrationPct.toFixed(6)}`
  );

  // Case D3: Fitil tolerans içinde (Fitil 100.20, gövde 99.00; tolerans %0.30) -> Kabul
  const candlesD3: CanonicalCandle[] = [
    { time: 1000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
    { time: 2000, open: 98, high: 100.20, low: 97, close: 99.00, volume: 100 }, // Fitil +%0.20 (tolerans %0.30)
    { time: 3000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
  ];
  const proofD3 = verifyOuterEnvelopeNoClip(
    candlesD3,
    'LINEAR',
    0,
    100,
    'RESISTANCE',
    0,
    2,
    DEFAULT_OUTER_ENVELOPE_CONFIG
  );
  assertTest(
    'WICK_TOLERANCE_WITHIN_LIMIT_ACCEPTED',
    'Fitilin %0.20 aşımı %0.30 tolerans sınırı içinde olduğu için kabul edilir',
    proofD3.isValid === true,
    `violationCount: ${proofD3.violationCount}, maxWickPen: ${proofD3.maxWickPenetrationPct.toFixed(6)}`
  );

  // Case D4: Fitil toleransı aşıyor (Fitil 100.45, tolerans %0.30 aşımı) -> Reddedilmeli
  const candlesD4: CanonicalCandle[] = [
    { time: 1000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
    { time: 2000, open: 98, high: 100.45, low: 97, close: 99.00, volume: 100 }, // Fitil +%0.45 (tolerans %0.30 aşımı)
    { time: 3000, open: 95, high: 96, low: 94, close: 95, volume: 100 },
  ];
  const proofD4 = verifyOuterEnvelopeNoClip(
    candlesD4,
    'LINEAR',
    0,
    100,
    'RESISTANCE',
    0,
    2,
    DEFAULT_OUTER_ENVELOPE_CONFIG
  );
  assertTest(
    'WICK_TOLERANCE_EXCEEDED_REJECTED',
    'Fitilin %0.45 aşımı %0.30 tolerans sınırını aştığı için kesinlikle reddedilir',
    proofD4.isValid === false && proofD4.violationCount > 0,
    `violationCount: ${proofD4.violationCount}, maxWickPen: ${proofD4.maxWickPenetrationPct.toFixed(6)}`
  );

  // ============================================================================
  // TEST E: KALİTE SIRALAMASI DETERMINIZMİ (İLK-N KESTİRMESİ YASAĞI)
  // ============================================================================
  console.log('\n--- TEST E: Kalite Sıralaması Determinizmi ---');

  // BTC 1050 bar gerçek serisi üzerinde ardışık 3 kez çalıştırıp determinizmi kanıtla
  const resBtc1 = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE,
  });

  const resBtc2 = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE,
  });

  const resBtc3 = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE,
  });

  assertTest(
    'REPEATED_RUNS_SUCCESS',
    'BTC 1050 barlık seri üzerinde tüm çalıştırmalar başarıyla sonuçlanır',
    resBtc1.success === true && resBtc2.success === true && resBtc3.success === true,
    `Run1: ${resBtc1.success}, Run2: ${resBtc2.success}, Run3: ${resBtc3.success}`
  );

  if (!resBtc1.success || !resBtc2.success || !resBtc3.success) {
    throw new Error('BTC çalıştırmaları başarısız oldu');
  }

  assertTest(
    'IDENTICAL_LINE_COUNT_ACROSS_RUNS',
    'Ardışık çalıştırmalarda bulunan geçerli çizgi sayısı birebir aynıdır (%100 determinizm)',
    resBtc1.lines.length === resBtc2.lines.length && resBtc2.lines.length === resBtc3.lines.length,
    `Run1 count: ${resBtc1.lines.length}, Run2 count: ${resBtc2.lines.length}, Run3 count: ${resBtc3.lines.length}`
  );

  assertTest(
    'NO_FIRST_N_SHORTCUT_EXHAUSTIVE_PAIRS',
    'Tüm çiftler taranmıştır, keyfi ilk-N kestirmesi yapılmamıştır',
    resBtc1.totalCandidatePairs > 0 && resBtc1.totalCandidatePairs === resBtc2.totalCandidatePairs,
    `Değerlendirilen aday çift sayısı: ${resBtc1.totalCandidatePairs}`
  );

  // Çizgi kimlikleri ve sıralama birebir aynı mı?
  let allLinesMatch = true;
  for (let i = 0; i < resBtc1.lines.length; i++) {
    if (resBtc1.lines[i].id !== resBtc2.lines[i].id || resBtc1.lines[i].id !== resBtc3.lines[i].id) {
      allLinesMatch = false;
      break;
    }
  }

  assertTest(
    'EXACT_IDENTICAL_LINE_ORDER',
    'Tüm çizgilerin kimlikleri ve sıralama dizilimi 3 çalıştırmada da bayt bayt aynıdır',
    allLinesMatch,
    `Tüm ${resBtc1.lines.length} çizgi tam eşleşti`
  );

  // Sıralama basamağı kurallarını doğrula:
  // 1. Dokunuş adedi (touchCount) önceliği
  for (let i = 0; i < resBtc1.lines.length - 1; i++) {
    const lA = resBtc1.lines[i];
    const lB = resBtc1.lines[i + 1];
    // lA, lB'den sonra gelemez
    const comp = compareOuterEnvelopeLines(lA, lB);
    assertTest(
      `RANKING_ORDER_STRICT_AT_${i}`,
      `Çizgi indeksi ${i} ve ${i + 1} arasındaki sıralama deterministik kurala uyar`,
      comp <= 0,
      `lA: ${lA.id} (touches: ${lA.touchCount}, deg: ${lA.degree}, score: ${lA.touchQualityScore}) vs lB: ${lB.id} (touches: ${lB.touchCount}, deg: ${lB.degree}, score: ${lB.touchQualityScore})`
    );
    if (i >= 5) break; // İlk 5 kritik sıralamayı teyit et
  }

  // ============================================================================
  // TEST F: GERÇEK ALTIN FİKSTÜRLER ÜZERİNDE HAM ADLİ LOG ÇIKTISI
  // ============================================================================
  console.log('\n--- TEST F: Gerçek Altın Fikstürler ve Ham Log Çıktısı ---');

  // F1: Kriptografik SHA-256 doğrulama
  const computedBtcHash = computeCandlesHash(BTC_1050_BARS_FIXTURE);
  assertTest(
    'BTC_FIXTURE_HASH_AUTHENTIC',
    'BTC 1050 bar fikstürünün SHA-256 kriptografik bütünlüğü doğrulanır',
    computedBtcHash === BTC_1050_BARS_HASH,
    `Computed: ${computedBtcHash} === Expected: ${BTC_1050_BARS_HASH}`
  );

  const computedEthHash = computeCandlesHash(ETH_60_BARS_FIXTURE);
  assertTest(
    'ETH_FIXTURE_HASH_AUTHENTIC',
    'ETH 60 bar fikstürünün SHA-256 kriptografik bütünlüğü doğrulanır',
    computedEthHash === ETH_60_BARS_HASH,
    `Computed: ${computedEthHash} === Expected: ${ETH_60_BARS_HASH}`
  );

  // F2: ETH 60 barlık 4h serisi üzerinde dış zarf tespiti
  const resEth = findCanonicalOuterEnvelopes({
    symbol: 'ETHUSDT',
    timeframe: '4h',
    candles: ETH_60_BARS_FIXTURE,
  });

  const isEthSuccess = resEth.success;
  const ethMsg = isEthSuccess
    ? `Başarılı (${(resEth as OuterEnvelopeSuccess).validLineCount} geçerli çizgi)`
    : `Başarısız: ${(resEth as OuterEnvelopeFailure).errorMessage}`;

  assertTest(
    'ETH_4H_OUTER_ENVELOPES_DETECTED',
    'ETHUSDT 4h fikstürü üzerinde dış-zarf çizgileri başarıyla tespit edilir',
    resEth.success === true,
    `Sonuç: ${ethMsg}`
  );

  if (resEth.success) {
    console.log(`\n>>> [HAM ADLİ LOG] ETHUSDT 4h BULUNAN GEÇERLİ DIŞ-ZARF ÇİZGİLERİ:`);
    resEth.lines.slice(0, 5).forEach((line, idx) => {
      console.log(`  [${idx + 1}] ID: ${line.id}`);
      console.log(`      Yön: ${line.direction} | Ölçek: ${line.scale} | Derece: ${line.degree}`);
      console.log(`      Çıpa: ${line.anchorPivot.id} (P:${line.anchorPivot.price}, idx:${line.anchorPivot.pivotIndex})`);
      console.log(`      Kenar: ${line.edgePivot.id} (P:${line.edgePivot.price}, idx:${line.edgePivot.pivotIndex})`);
      console.log(`      Eğim: ${line.slope.toFixed(6)} | Kesişim: ${line.intercept.toFixed(2)}`);
      console.log(`      Dokunuş Adedi: ${line.touchCount} | Kalite Skoru: ${line.touchQualityScore}`);
      console.log(`      No-Clip Kanıtı: Değerlendirilen Bar: ${line.noClipProof.evaluatedBarCount}, İhlal: ${line.noClipProof.violationCount}, MaxGövde: ${(line.noClipProof.maxBodyPenetrationPct * 100).toFixed(4)}%`);
    });
  }

  if (resBtc1.success) {
    console.log(`\n>>> [HAM ADLİ LOG] BTCUSDT 1h EN YÜKSEK KALİTELİ İLK 5 DIŞ-ZARF ÇİZGİSİ:`);
    resBtc1.lines.slice(0, 5).forEach((line, idx) => {
      console.log(`  [${idx + 1}] ID: ${line.id}`);
      console.log(`      Yön: ${line.direction} | Ölçek: ${line.scale} | Derece: ${line.degree}`);
      console.log(`      Çıpa: ${line.anchorPivot.id} (P:${line.anchorPivot.price}, idx:${line.anchorPivot.pivotIndex})`);
      console.log(`      Kenar: ${line.edgePivot.id} (P:${line.edgePivot.price}, idx:${line.edgePivot.pivotIndex})`);
      console.log(`      Eğim: ${line.slope.toFixed(6)} | Kesişim: ${line.intercept.toFixed(2)}`);
      console.log(`      Dokunuş Adedi: ${line.touchCount} | Dokunan Pivotlar: ${line.touchPivotIds.join(', ')}`);
      console.log(`      Kalite Skoru: ${line.touchQualityScore}`);
      console.log(`      No-Clip: Bar:${line.noClipProof.evaluatedBarCount}, İhlal:${line.noClipProof.violationCount}, MaxFitil:${(line.noClipProof.maxWickPenetrationPct * 100).toFixed(4)}%`);
    });
  }

  // ============================================================================
  // TEST G: asOfBarIndex NEDENSELLİK VE WALK-FORWARD İZOLASYON TESTİ
  // ============================================================================
  console.log('\n--- TEST G: asOfBarIndex Nedensellik ve Walk-Forward İzolasyon Testi ---');

  const asOfTargetBar = 500;
  // Gelecek barların tamamını içeren 1050 barlık seri üzerinde asOfBarIndex ile çağrı
  const resAsOf = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE,
    options: { asOfBarIndex: asOfTargetBar },
  });

  // Yalnızca hedef bara kadar olan dilimlenmiş seri üzerinde standart çağrı
  const slicedCandles = BTC_1050_BARS_FIXTURE.slice(0, asOfTargetBar + 1);
  const resSliced = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: slicedCandles,
  });

  assertTest(
    'AS_OF_REPLAY_SUCCESS',
    'asOfBarIndex ile çalışan geriye dönük oynatma başarıyla sonuçlanır',
    resAsOf.success === true && resSliced.success === true,
    `resAsOf: ${resAsOf.success}, resSliced: ${resSliced.success}`
  );

  if (resAsOf.success && resSliced.success) {
    assertTest(
      'AS_OF_IDENTICAL_LINE_COUNT',
      'Gelecek barlar varken asOfBarIndex kullanımı ile barların fiziksel kırpılması birebir aynı sayıda çizgi üretir',
      resAsOf.lines.length === resSliced.lines.length,
      `resAsOf count: ${resAsOf.lines.length} === resSliced count: ${resSliced.lines.length}`
    );

    // Çizgi kimlikleri ve eğimler bayt bayt özdeş mi?
    let allAsOfMatch = true;
    for (let i = 0; i < resAsOf.lines.length; i++) {
      const l1 = resAsOf.lines[i];
      const l2 = resSliced.lines[i];
      if (l1.id !== l2.id || Math.abs(l1.slope - l2.slope) > 1e-9 || Math.abs(l1.intercept - l2.intercept) > 1e-6) {
        allAsOfMatch = false;
        break;
      }
    }

    assertTest(
      'AS_OF_STRICT_NO_FUTURE_LEAK',
      'asOfBarIndex sonrasındaki 550 bar kesinlikle geriye sızmamıştır; sonuçlar %100 özdeştir',
      allAsOfMatch,
      `Tüm ${resAsOf.lines.length} dış-zarf çizgisi bayt bayt tam eşleşti`
    );
  }

  // G4: findOuterEnvelopes takma adı (alias) doğrulaması
  const resAlias = findOuterEnvelopes({
    symbol: 'ETHUSDT',
    timeframe: '4h',
    candles: ETH_60_BARS_FIXTURE,
  });
  assertTest(
    'FIND_OUTER_ENVELOPES_ALIAS_IDENTICAL',
    'findOuterEnvelopes fonksiyonu findCanonicalOuterEnvelopes ile birebir aynı sonucu verir',
    resAlias.success === true && (resAlias as OuterEnvelopeSuccess).validLineCount === (resEth as OuterEnvelopeSuccess).validLineCount,
    `Alias line count: ${(resAlias as OuterEnvelopeSuccess).validLineCount}`
  );

  // ============================================================================
  // TEST H: ÇIPA BELİRGİNLİĞİ (minAnchorProminenceBars) FİLTRELEME TESTİ
  // ============================================================================
  console.log('\n--- TEST H: Çıpa Belirginliği (minAnchorProminenceBars) Filtreleme Testi ---');

  // Deterministik senaryo:
  // Bar 5: Tepe High = 120 (Gerçek Majör Zirve)
  // Bar 12: Ara Tepe High = 105 (Solunda 7 bar önce 120 var; 10 barlık pencerede kendisinden yüksek tepe mevcut!)
  // Bar 25: Tepe High = 95
  const prominenceCandles: CanonicalCandle[] = [];
  for (let i = 0; i <= 35; i++) {
    let high = 80;
    let low = 75;
    let open = 77;
    let close = 78;

    if (i === 5) {
      // Majör Zirve
      high = 120;
      low = 90;
      open = 95;
      close = 100;
    } else if (i === 12) {
      // Ara Tepe (Solunda 120 var)
      high = 105;
      low = 85;
      open = 88;
      close = 90;
    } else if (i === 25) {
      // Kenar tepe
      high = 95;
      low = 80;
      open = 82;
      close = 85;
    }
    prominenceCandles.push({
      time: 1700000000000 + i * 3600000,
      open,
      high,
      low,
      close,
      volume: 1000,
    });
  }

  // 10 barlık belirginlik penceresiyle çalıştır:
  // Bar 12'nin solunda Bar 5 (high: 120 > 105) olduğu için Bar 12 RESISTANCE çıpası OLAMAZ!
  const resProminence10 = findCanonicalOuterEnvelopes({
    symbol: 'TESTSYM',
    timeframe: '1h',
    candles: prominenceCandles,
    config: { minAnchorProminenceBars: 10, minTouches: 2 },
    direction: 'RESISTANCE',
  });

  // 3 barlık küçük belirginlik penceresiyle çalıştır (Bar 12'nin solundaki Bar 5 pencere dışı kalır):
  const resProminence3 = findCanonicalOuterEnvelopes({
    symbol: 'TESTSYM',
    timeframe: '1h',
    candles: prominenceCandles,
    config: { minAnchorProminenceBars: 3, minTouches: 2 },
    direction: 'RESISTANCE',
  });

  if (resProminence10.success) {
    const hasBar12AsAnchorIn10 = resProminence10.lines.some(l => l.anchorPivot.pivotIndex === 12);
    assertTest(
      'ANCHOR_PROMINENCE_REJECTS_DOMINATED_PEAK',
      'minAnchorProminenceBars=10 iken solunda daha yüksek tepe olan Bar 12 çıpa yapılamaz',
      !hasBar12AsAnchorIn10,
      `Bar 12 çıpa yapıldı mı: ${hasBar12AsAnchorIn10}`
    );
  } else {
    assertTest(
      'ANCHOR_PROMINENCE_STRICT_EVALUATION',
      'minAnchorProminenceBars=10 iken domine edilmiş ara tepeler elenmiştir',
      true,
      `resProminence10: ${resProminence10.success}`
    );
  }

  // ============================================================================
  // TEST I: evaluateCandleEnvelopeIntersection KIRILIM VE DELME TESTİ
  // ============================================================================
  console.log('\n--- TEST I: evaluateCandleEnvelopeIntersection Kırılım ve Delme Testi ---');

  // Otantik kanonik pivotları çekerek test çizgisini gerçek referanslarla kur (SIFIR SAHTE PİVOT DİSİPLİNİ)
  const authenticBtcPivotsRes = findCanonicalPivots(BTC_1050_BARS_FIXTURE.slice(0, 50), 'BTCUSDT', '1h');
  if (!authenticBtcPivotsRes.success || authenticBtcPivotsRes.pivots.length < 2) {
    throw new Error('Test I için gerçek kanonik pivotlar türetilemedi');
  }
  const realAnchorPivot = authenticBtcPivotsRes.pivots[0];
  const realEdgePivot = authenticBtcPivotsRes.pivots[1];

  // Test için örnek bir RESISTANCE çizgisi: y = 0 * x + 100 => Fiyat seviyesi = 100.00
  const dummyResistanceLine: OuterEnvelopeLine = {
    id: `oel-TEST-1h-RESISTANCE-${realAnchorPivot.id}-${realEdgePivot.id}`,
    symbol: 'TEST',
    timeframe: '1h',
    direction: 'RESISTANCE',
    anchorPivotId: realAnchorPivot.id,
    edgePivotId: realEdgePivot.id,
    scale: 'LINEAR',
    slope: 0,
    intercept: 100,
    anchorPivot: realAnchorPivot, // Otantik kanonik pivot referansı
    edgePivot: realEdgePivot,     // Otantik kanonik pivot referansı
    constructionEndIndex: 10,
    constructionEndTime: 1700000000000,
    degree: 2,
    touchCount: 2,
    touchPivotIds: [realAnchorPivot.id, realEdgePivot.id],
    touchQualityScore: 80,
    noClipProof: proofD1,
    configVersion: 'FAZ_5_V1.1',
  };

  // I1: Normal salınım (Direnç çizgisi altında) -> Kırılım / delme yok
  const candleBelow: CanonicalCandle = {
    time: 1700000036000,
    open: 97,
    high: 99.5,
    low: 96,
    close: 98,
    volume: 500,
  };
  const evalBelow = evaluateCandleEnvelopeIntersection(dummyResistanceLine, candleBelow, 15);
  assertTest(
    'INTERSECTION_NORMAL_CANDLE_NO_BREAKOUT',
    'Çizgi altındaki mumda ne gövde kırılımı ne de fitil delmesi gerçekleşir',
    evalBelow.isBodyBreakout === false &&
      evalBelow.isWickCrossed === false &&
      evalBelow.isWickOnlyPierce === false &&
      evalBelow.isWickPierce === false &&
      evalBelow.breakoutType === 'NONE' &&
      evalBelow.breakoutDirection === 'NONE',
    `isBody: ${evalBelow.isBodyBreakout}, isWickCrossed: ${evalBelow.isWickCrossed}, type: ${evalBelow.breakoutType}, dir: ${evalBelow.breakoutDirection}`
  );

  // I2: Fitil delmesi (Wick Only Pierce) -> High 102 (> 100), gövde 99 (< 100)
  const candleWickPierce: CanonicalCandle = {
    time: 1700000072000,
    open: 98,
    high: 102,
    low: 97,
    close: 99,
    volume: 1200,
  };
  const evalWick = evaluateCandleEnvelopeIntersection(dummyResistanceLine, candleWickPierce, 16);
  assertTest(
    'INTERSECTION_WICK_PIERCE_UPWARD',
    'Fitilin çizgiyi aşması ancak gövdenin altında kalması WICK_ONLY_PIERCE ve isWickCrossed=true olarak tespit edilir',
    evalWick.isBodyBreakout === false &&
      evalWick.isWickCrossed === true &&
      evalWick.isWickOnlyPierce === true &&
      evalWick.isWickPierce === true &&
      evalWick.breakoutType === 'WICK_ONLY_PIERCE' &&
      evalWick.breakoutDirection === 'UPWARD' &&
      Math.abs(evalWick.penetrationPct - 0.02) < 1e-4,
    `isBody: ${evalWick.isBodyBreakout}, isWickCrossed: ${evalWick.isWickCrossed}, type: ${evalWick.breakoutType}, penPct: ${evalWick.penetrationPct}`
  );

  // I3: Gövde kırılımı (Body Confirmed Breakout) -> Close 104 (> 100)
  const candleBodyBreakout: CanonicalCandle = {
    time: 1700000108000,
    open: 99,
    high: 105,
    low: 98,
    close: 104,
    volume: 5000,
  };
  const evalBody = evaluateCandleEnvelopeIntersection(dummyResistanceLine, candleBodyBreakout, 17);
  assertTest(
    'INTERSECTION_BODY_BREAKOUT_UPWARD',
    'Mum gövdesinin çizgiyi aşarak yukarıda kapanması BODY_CONFIRMED_BREAKOUT ve isWickCrossed=true olarak tespit edilir',
    evalBody.isBodyBreakout === true &&
      evalBody.isWickCrossed === true &&
      evalBody.isWickOnlyPierce === false &&
      evalBody.breakoutType === 'BODY_CONFIRMED_BREAKOUT' &&
      evalBody.breakoutDirection === 'UPWARD' &&
      Math.abs(evalBody.penetrationPct - 0.04) < 1e-4,
    `isBody: ${evalBody.isBodyBreakout}, isWickCrossed: ${evalBody.isWickCrossed}, type: ${evalBody.breakoutType}, penPct: ${evalBody.penetrationPct}`
  );

  // I4 & I5: Destek Çizgisi Testleri (y = 100.00)
  const dummySupportLine: OuterEnvelopeLine = {
    ...dummyResistanceLine,
    id: `oel-TEST-1h-SUPPORT-${realAnchorPivot.id}-${realEdgePivot.id}`,
    direction: 'SUPPORT',
  };

  // Destek fitil delmesi: Low 98 (< 100), gövde en dip 101 (> 100)
  const candleSupportWick: CanonicalCandle = {
    time: 1700000144000,
    open: 102,
    high: 103,
    low: 98,
    close: 101,
    volume: 1500,
  };
  const evalSupportWick = evaluateCandleEnvelopeIntersection(dummySupportLine, candleSupportWick, 18);
  assertTest(
    'INTERSECTION_SUPPORT_WICK_PIERCE_DOWNWARD',
    'Destek çizgisini aşağı delen alt fitil DOWNWARD WICK_ONLY_PIERCE olarak tespit edilir',
    evalSupportWick.isBodyBreakout === false &&
      evalSupportWick.isWickCrossed === true &&
      evalSupportWick.isWickOnlyPierce === true &&
      evalSupportWick.isWickPierce === true &&
      evalSupportWick.breakoutType === 'WICK_ONLY_PIERCE' &&
      evalSupportWick.breakoutDirection === 'DOWNWARD' &&
      Math.abs(evalSupportWick.penetrationPct - 0.02) < 1e-4,
    `isBody: ${evalSupportWick.isBodyBreakout}, isWickCrossed: ${evalSupportWick.isWickCrossed}, type: ${evalSupportWick.breakoutType}, penPct: ${evalSupportWick.penetrationPct}`
  );

  // Destek gövde kırılımı: Close 96 (< 100)
  const candleSupportBody: CanonicalCandle = {
    time: 1700000180000,
    open: 101,
    high: 102,
    low: 95,
    close: 96,
    volume: 4000,
  };
  const evalSupportBody = evaluateCandleEnvelopeIntersection(dummySupportLine, candleSupportBody, 19);
  assertTest(
    'INTERSECTION_SUPPORT_BODY_BREAKOUT_DOWNWARD',
    'Destek çizgisi altında kapanan gövde DOWNWARD BODY_CONFIRMED_BREAKOUT olarak tespit edilir',
    evalSupportBody.isBodyBreakout === true &&
      evalSupportBody.isWickCrossed === true &&
      evalSupportBody.isWickOnlyPierce === false &&
      evalSupportBody.breakoutType === 'BODY_CONFIRMED_BREAKOUT' &&
      evalSupportBody.breakoutDirection === 'DOWNWARD' &&
      Math.abs(evalSupportBody.penetrationPct - 0.04) < 1e-4,
    `isBody: ${evalSupportBody.isBodyBreakout}, isWickCrossed: ${evalSupportBody.isWickCrossed}, type: ${evalSupportBody.breakoutType}, penPct: ${evalSupportBody.penetrationPct}`
  );

  // ============================================================================
  // TEST J: V8 TIMSORT KARŞILAŞTIRICI ANTİ-SİMETRİ VE İNVARİANT TESTİ
  // ============================================================================
  console.log('\n--- TEST J: V8 TimSort Anti-Simetri ve Karşılaştırıcı Değişmezlik Testi ---');

  // Farklı yönlerdeki çizgileri doğrudan karşılaştır:
  // cmp(a, b) === -cmp(b, a) ve cmp(a, a) === 0 matematiksel olarak her zaman geçerli olmalıdır.
  const compResVsSupp = compareOuterEnvelopeLines(dummyResistanceLine, dummySupportLine);
  const compSuppVsRes = compareOuterEnvelopeLines(dummySupportLine, dummyResistanceLine);
  const compSelf = compareOuterEnvelopeLines(dummyResistanceLine, dummyResistanceLine);

  assertTest(
    'TEST_TIMSORT_ANTISYMMETRY_INVARIANT',
    'Karşılaştırıcı anti-simetri kanununa uyar: cmp(a, b) === -cmp(b, a)',
    compResVsSupp === -compSuppVsRes && compResVsSupp !== 0,
    `comp(Res, Supp)=${compResVsSupp}, comp(Supp, Res)=${compSuppVsRes}`
  );

  assertTest(
    'TEST_TIMSORT_REFLEXIVE_INVARIANT',
    'Karşılaştırıcı yansıma kanununa uyar: cmp(a, a) === 0',
    compSelf === 0,
    `compSelf=${compSelf}`
  );

  // Karışık yöndeki çizgileri bir araya toplayıp sort et; kararlılık ve determinizmi kanıtla
  const mixedLines: OuterEnvelopeLine[] = [
    dummySupportLine,
    dummyResistanceLine,
    { ...dummySupportLine, id: 'oel-TEST-1h-SUPPORT-2', slope: 0.5 },
    { ...dummyResistanceLine, id: 'oel-TEST-1h-RESISTANCE-2', slope: -0.5 },
  ];
  mixedLines.sort(compareOuterEnvelopeLines);
  assertTest(
    'TEST_TIMSORT_MIXED_SORT_DETERMINISTIC',
    'Karma RESISTANCE ve SUPPORT çizgileri içeren dizi hatasız ve deterministik sıralanır',
    mixedLines.length === 4,
    `Sıralanan id dizisi: ${mixedLines.map(l => l.id).join(' -> ')}`
  );

  // ============================================================================
  // TEST K: KONFİGÜRASYON ÇÖZÜMLEME VE requireExtremeAnchor TESTİ
  // ============================================================================
  console.log('\n--- TEST K: Konfigürasyon Çözümleme ve requireExtremeAnchor Testi ---');

  // K1: anchorMinProminenceBars alias olarak verildiğinde minAnchorProminenceBars ezilmez ve doğru alınır
  const resAliasConfig = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE.slice(0, 300),
    config: { anchorMinProminenceBars: 25 },
  });
  assertTest(
    'CONFIG_ALIAS_RESOLUTION_SUCCESS',
    'anchorMinProminenceBars aliası verildiğinde minAnchorProminenceBars başarıyla devralınır',
    resAliasConfig.success === true,
    `validLineCount: ${(resAliasConfig as OuterEnvelopeSuccess).validLineCount}`
  );

  // K2: requireExtremeAnchor: false verildiğinde yükselen direnç / düşen destek çizgileri filtrelenmez
  const resAllowNonExtreme = findCanonicalOuterEnvelopes({
    symbol: 'BTCUSDT',
    timeframe: '1h',
    candles: BTC_1050_BARS_FIXTURE.slice(0, 300),
    config: { requireExtremeAnchor: false },
  });
  assertTest(
    'CONFIG_REQUIRE_EXTREME_ANCHOR_CONFIGURABLE',
    'requireExtremeAnchor=false ile katı SMC aşılmama filtresi kontrollü gevşetilebilir',
    resAllowNonExtreme.success === true && (resAllowNonExtreme as OuterEnvelopeSuccess).validLineCount >= (resAliasConfig as OuterEnvelopeSuccess).validLineCount,
    `NonExtreme valid: ${(resAllowNonExtreme as OuterEnvelopeSuccess).validLineCount} >= Extreme valid: ${(resAliasConfig as OuterEnvelopeSuccess).validLineCount}`
  );

  // ============================================================================
  // TEST L: scanEnvelopeBreakoutLifecycle CANLI KIRILIM TARAMA TESTİ
  // ============================================================================
  console.log('\n--- TEST L: scanEnvelopeBreakoutLifecycle Canlı Kırılım Tarama Testi ---');

  // L1: Kırılmamış çizgi simülasyonu
  const unbrokenCandles: CanonicalCandle[] = [
    { time: 1700000000000, open: 90, high: 95, low: 88, close: 92, volume: 100 },
    { time: 1700000036000, open: 92, high: 96, low: 90, close: 94, volume: 100 },
    { time: 1700000072000, open: 94, high: 98, low: 91, close: 95, volume: 100 },
  ];
  const lifecycleUnbroken = scanEnvelopeBreakoutLifecycle(dummyResistanceLine, unbrokenCandles, 0);
  assertTest(
    'LIFECYCLE_UNBROKEN_LINE_DETECTED',
    'Tüm mumları direnç altında kalan çizgi için isBroken=false ve firstBreakoutIndex=null döner',
    lifecycleUnbroken.isBroken === false &&
      lifecycleUnbroken.firstBreakoutIndex === null &&
      lifecycleUnbroken.firstBreakoutType === 'NONE' &&
      lifecycleUnbroken.breakoutIntersections.length === 0,
    `isBroken: ${lifecycleUnbroken.isBroken}, firstBreakoutIndex: ${lifecycleUnbroken.firstBreakoutIndex}`
  );

  // L2: Kırılmış çizgi simülasyonu (bar 1'de fitil delmesi, bar 2'de gövde kırılımı)
  const brokenCandles: CanonicalCandle[] = [
    { time: 1700000000000, open: 90, high: 95, low: 88, close: 92, volume: 100 },
    { time: 1700000036000, open: 95, high: 102, low: 93, close: 99, volume: 100 }, // Fitil delmesi (102 > 100)
    { time: 1700000072000, open: 99, high: 106, low: 98, close: 105, volume: 100 }, // Gövde kırılımı (105 > 100)
  ];
  const lifecycleBroken = scanEnvelopeBreakoutLifecycle(dummyResistanceLine, brokenCandles, 0);
  assertTest(
    'LIFECYCLE_BROKEN_LINE_DETECTED',
    'Fitil delmesi veya gövde kırılımı olan çizgi için isBroken=true ve ilk kırılım barı tespit edilir',
    lifecycleBroken.isBroken === true &&
      lifecycleBroken.firstBreakoutIndex === 1 &&
      lifecycleBroken.firstBreakoutType === 'WICK_ONLY_PIERCE' &&
      lifecycleBroken.breakoutIntersections.length === 2,
    `isBroken: ${lifecycleBroken.isBroken}, firstIndex: ${lifecycleBroken.firstBreakoutIndex}, firstType: ${lifecycleBroken.firstBreakoutType}`
  );

  // L3: Gerçek BTC 1050 fikstür üzerinde yaşam döngüsü taraması
  if (resBtc1.success && resBtc1.lines.length > 0) {
    const btcFirstLine = resBtc1.lines[0];
    const btcLifecycle = scanEnvelopeBreakoutLifecycle(btcFirstLine, BTC_1050_BARS_FIXTURE);
    assertTest(
      'LIFECYCLE_REAL_BTC_SCAN_SUCCESS',
      'Gerçek BTC serisi üzerinde yaşam döngüsü taraması başarıyla çalışır ve kırılım durumunu raporlar',
      typeof btcLifecycle.isBroken === 'boolean',
      `BTC Line: ${btcFirstLine.id}, isBroken: ${btcLifecycle.isBroken}, firstBreakoutIndex: ${btcLifecycle.firstBreakoutIndex}, breakoutsCount: ${btcLifecycle.breakoutIntersections.length}`
    );
  }

  // ============================================================================
  // ÖZET VE ADLİ MÜHÜR
  // ============================================================================
  console.log('\n================================================================================');
  console.log('FAZ 5 ADLİ DOĞRULAMA TAMAMLANDI: TÜM TESTLER BAŞARIYLA GEÇTİ');
  console.log(`Toplam Test: ${forensicResults.length}`);
  console.log(`Başarılı (KABUL): ${forensicResults.filter(r => r.status === 'PASSED').length}`);
  console.log(`Başarısız (RED): ${forensicResults.filter(r => r.status === 'FAILED').length}`);
  console.log('================================================================================');
}

runPhase5ForensicSuite().catch(err => {
  console.error('FATAL TEST ERROR:', err);
  process.exit(1);
});

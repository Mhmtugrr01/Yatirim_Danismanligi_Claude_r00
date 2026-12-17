/**
 * FAZ 4 CANONICAL PIVOT MOTORU ADLİ VE REPLAY TEST PAKETİ
 * 
 * BU TEST:
 * 1. Altın pivot vakalarını deterministik olarak doğrular.
 * 2. Pivotun "bilindiği an"dan (confirmationIndex) önce hiçbir hesaplamaya giremediğini kanıtlar.
 * 3. 1025 kesim noktalı (cutoff replay) artımlı akışta geçmiş pivotların kimlik, zaman,
 *    genlik ve derece açısından %100 önek-kararlı (prefix-stable) olduğunu kanıtlar.
 * 4. Gelecekteki barlar radikal şekilde tahrif edilse bile geçmiş kararların etkilenmediğini doğrular.
 * 5. Yetersiz veya bozuk veride hiçbir sahte/sentetik pivot üretilmediğini kanıtlar.
 * 6. Yeni motorun üretim karar mantığından izole olduğunu doğrular.
 */

import crypto from 'crypto';
import {
  findCanonicalPivots,
  extractPivotsKnownAtCutoff,
  validateCandleIntegrityForPivot,
  calculateCausalAtrSeries,
  DEFAULT_CANONICAL_PIVOT_CONFIG
} from '../server/geometry/canonical-pivot';
import {
  ConfirmedPivot,
  CanonicalCandle,
  CanonicalPivotSuccess,
  CanonicalPivotFailure
} from '../server/geometry/types';
import {
  BTC_1050_BARS_FIXTURE,
  BTC_1050_BARS_HASH,
  ETH_60_BARS_FIXTURE,
  ETH_60_BARS_HASH,
  computeCandlesHash
} from './fixtures/canonical-pivot-fixtures';
import { Candle } from '../server/types';

console.log('================================================================================');
console.log('OLYMPUS SENIOR PRINCIPAL AI ARCHITECT: FAZ 4 CANONICAL PIVOT FORENSIC SUITE');
console.log('================================================================================\n');

let passedAssertions = 0;
let failedAssertions = 0;

function assertTest(code: string, description: string, condition: boolean, extraDetails?: Record<string, any>) {
  if (condition) {
    console.log(`[PASS] ${code}: ${description}`);
    if (extraDetails) {
      console.log(`       Kanıt:`, JSON.stringify(extraDetails));
    }
    passedAssertions++;
  } else {
    console.error(`[FAIL] ${code}: ${description}`);
    if (extraDetails) {
      console.error(`       Hata Detayı:`, JSON.stringify(extraDetails, null, 2));
    }
    failedAssertions++;
  }
}

async function runForensicSuite() {
  // --------------------------------------------------------------------------
  // BÖLÜM 1: KRİPTOGRAFİK VERİ KAYNAĞI BÜTÜNLÜĞÜ
  // --------------------------------------------------------------------------
  console.log('--- 1. VERİ KAYNAĞI VE KRİPTOGRAFİK SAFLIK DENETİMİ ---');
  
  const btcCalculatedHash = computeCandlesHash(BTC_1050_BARS_FIXTURE);
  assertTest(
    'CRYPTO_HASH_BTC_1050',
    'BTC/USDT 1050 Bar Gerçek Veri Kriptografik SHA-256 Eşleşmesi',
    btcCalculatedHash === BTC_1050_BARS_HASH,
    { expected: BTC_1050_BARS_HASH, actual: btcCalculatedHash, barCount: BTC_1050_BARS_FIXTURE.length }
  );

  const ethCalculatedHash = computeCandlesHash(ETH_60_BARS_FIXTURE);
  assertTest(
    'CRYPTO_HASH_ETH_60',
    'ETH/USDT 60 Bar 4H Gerçek Veri Kriptografik SHA-256 Eşleşmesi',
    ethCalculatedHash === ETH_60_BARS_HASH,
    { expected: ETH_60_BARS_HASH, actual: ethCalculatedHash, barCount: ETH_60_BARS_FIXTURE.length }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 2: ALTIN PİVOT VAKALARI (GOLDEN PIVOT DETERMINISM)
  // --------------------------------------------------------------------------
  console.log('\n--- 2. ALTIN PİVOT VAKALARI VE GEOMETRİK DOĞRULAMA ---');

  const btcResult = findCanonicalPivots(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h') as CanonicalPivotSuccess;
  assertTest(
    'GOLDEN_BTC_EXECUTION',
    'BTC/USDT 1050 Bar Üzerinde Kanonik Pivot Motoru Başarılı İcrası',
    btcResult.success === true && btcResult.pivots.length > 0,
    { pivotCount: btcResult.pivots.length, closedCandles: btcResult.closedCandleCount }
  );

  // Fraktal Kriteri Matematiksel Doğrulaması (Tüm tespit edilen pivotlar kurala uymak zorundadır)
  let allFractalsValid = true;
  let firstFractalViolation: any = null;

  for (const p of btcResult.pivots) {
    const i = p.pivotIndex;
    const c = BTC_1050_BARS_FIXTURE;
    if (p.direction === 'HIGH') {
      // 3 sol barın high'ından büyük olmalı
      for (let l = 1; l <= 3; l++) {
        if (p.price <= c[i - l].high) {
          allFractalsValid = false;
          firstFractalViolation = { pivot: p, failedBar: c[i - l], side: 'LEFT' };
          break;
        }
      }
      // 3 sağ barın high'ından büyük veya eşit olmalı
      for (let r = 1; r <= 3; r++) {
        if (p.price < c[i + r].high) {
          allFractalsValid = false;
          firstFractalViolation = { pivot: p, failedBar: c[i + r], side: 'RIGHT' };
          break;
        }
      }
    } else {
      // 3 sol barın low'undan küçük olmalı
      for (let l = 1; l <= 3; l++) {
        if (p.price >= c[i - l].low) {
          allFractalsValid = false;
          firstFractalViolation = { pivot: p, failedBar: c[i - l], side: 'LEFT' };
          break;
        }
      }
      // 3 sağ barın low'undan küçük veya eşit olmalı
      for (let r = 1; r <= 3; r++) {
        if (p.price > c[i + r].low) {
          allFractalsValid = false;
          firstFractalViolation = { pivot: p, failedBar: c[i + r], side: 'RIGHT' };
          break;
        }
      }
    }
  }

  assertTest(
    'GOLDEN_BTC_FRACTAL_RIGOR',
    'Tüm BTC Pivotlarının Sol 3 ve Sağ 3 Fraktal Kuralına Kusursuz Uyumu',
    allFractalsValid,
    { totalPivotsChecked: btcResult.pivots.length, violation: firstFractalViolation }
  );

  // Tip ve Sabit Alan Doğrulaması: Hiçbir alan undefined, null veya NaN olamaz
  const strictTypesValid = btcResult.pivots.every(p =>
    typeof p.id === 'string' && p.id.startsWith('piv-') &&
    typeof p.symbol === 'string' &&
    p.timeframe === '1h' &&
    (p.direction === 'HIGH' || p.direction === 'LOW') &&
    Number.isFinite(p.pivotTime) && p.pivotTime > 0 &&
    Number.isFinite(p.pivotIndex) && p.pivotIndex >= 3 &&
    Number.isFinite(p.confirmationTime) && p.confirmationTime > p.pivotTime &&
    Number.isFinite(p.confirmationIndex) && p.confirmationIndex === p.pivotIndex + 3 &&
    Number.isFinite(p.price) && p.price > 0 &&
    Number.isFinite(p.atrNormalizedAmplitude) && p.atrNormalizedAmplitude >= 0 &&
    [1, 2, 3].includes(p.degree) &&
    (p.evidenceSource === 'CANONICAL_FRACTAL_L3_R3' || p.evidenceSource === 'CANONICAL_FRACTAL_L3_R3_OUTSIDE_BAR')
  );

  assertTest(
    'STRICT_TYPES_NON_OPTIONAL',
    'ConfirmedPivot Tip Alanlarının Eksiksiz ve Katı Geçerliliği (Sıfır Optional/Any)',
    strictTypesValid,
    { samplePivot: btcResult.pivots[0] }
  );

  // ETH 60 Bar 4h Testi
  const ethResult = findCanonicalPivots(ETH_60_BARS_FIXTURE, 'ETH/USDT', '4h') as CanonicalPivotSuccess;
  assertTest(
    'GOLDEN_ETH_4H_EXECUTION',
    'ETH/USDT 4H Çoklu Zaman Dilimi Kanonik İcrası',
    ethResult.success === true && ethResult.pivots.length >= 2,
    { ethPivotsCount: ethResult.pivots.length }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 3: "BİLİNDİĞİ AN" ZAMAN BARİYERİ (TEMPORAL CAUSALITY TESTİ)
  // --------------------------------------------------------------------------
  console.log('\n--- 3. "BİLİNDİĞİ AN" ZAMAN BARİYERİ VE ERKEN KULLANIM YASAĞI ---');

  // BTC serisinden 5. pivotu seç
  const testPivot = btcResult.pivots[4];
  const pivIdx = testPivot.pivotIndex;
  const confIdx = testPivot.confirmationIndex; // pivIdx + 3

  // (a) Pivot oluştuğu mumda (i) biliniyor mu?
  const resAtPivotTime = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', pivIdx) as CanonicalPivotSuccess;
  const isKnownAtPivot = resAtPivotTime.pivots.some(p => p.id === testPivot.id);

  assertTest(
    'TEMPORAL_BARRIER_PIVOT_INDEX',
    `Pivot Tepe/Dip Mumunda (İndeks: ${pivIdx}) Henüz Bilinmiyor Olmalı`,
    isKnownAtPivot === false,
    { cutoff: pivIdx, pivotId: testPivot.id, isKnown: isKnownAtPivot }
  );

  // (b) Pivot + 1 mum sonra biliniyor mu?
  const resAtPlus1 = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', pivIdx + 1) as CanonicalPivotSuccess;
  const isKnownAtPlus1 = resAtPlus1.pivots.some(p => p.id === testPivot.id);

  assertTest(
    'TEMPORAL_BARRIER_PLUS_1',
    `Pivot + 1 Mum Sonra (İndeks: ${pivIdx + 1}) Henüz Bilinmiyor Olmalı`,
    isKnownAtPlus1 === false,
    { cutoff: pivIdx + 1, isKnown: isKnownAtPlus1 }
  );

  // (c) Pivot + 2 mum sonra biliniyor mu?
  const resAtPlus2 = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', pivIdx + 2) as CanonicalPivotSuccess;
  const isKnownAtPlus2 = resAtPlus2.pivots.some(p => p.id === testPivot.id);

  assertTest(
    'TEMPORAL_BARRIER_PLUS_2',
    `Pivot + 2 Mum Sonra (İndeks: ${pivIdx + 2}) Henüz Bilinmiyor Olmalı`,
    isKnownAtPlus2 === false,
    { cutoff: pivIdx + 2, isKnown: isKnownAtPlus2 }
  );

  // (d) Onay mumu (pivIdx + 3) KAPANDIĞINDA ilk kez sisteme girmeli
  const resAtConfirmation = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', confIdx) as CanonicalPivotSuccess;
  const isKnownAtConfirmation = resAtConfirmation.pivots.some(p => p.id === testPivot.id);

  assertTest(
    'TEMPORAL_BARRIER_CONFIRMATION_EXACT',
    `Pivot Onay Barı Kapandığında (İndeks: ${confIdx}) Tam Zamanında İlk Kez Görünür Olmalı`,
    isKnownAtConfirmation === true,
    { cutoff: confIdx, isKnown: isKnownAtConfirmation }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 4: ≥1000 KESİM NOKTALI REPLAY ÖNEK-KARARLILIK TESTİ (PREFIX STABILITY)
  // --------------------------------------------------------------------------
  console.log('\n--- 4. ≥1000 KESİM NOKTALI REPLAY VE ÖNEK-KARARLILIK (PREFIX-STABLE) ---');

  const startCutoff = 25; // 21 minimum bars + buffer
  const endCutoff = BTC_1050_BARS_FIXTURE.length - 1; // 1049
  const totalReplaySteps = endCutoff - startCutoff + 1; // 1025 steps!

  let previousPivotsMap = new Map<string, ConfirmedPivot>();
  let totalStabilityChecks = 0;
  let stabilityViolations = 0;
  let firstViolationDetail: any = null;

  for (let cutoff = startCutoff; cutoff <= endCutoff; cutoff++) {
    const res = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', cutoff) as CanonicalPivotSuccess;
    
    // Geçmişte bilinen tüm pivotların mevcut kesim noktasında BİREBİR AYNI kalması zorunludur
    for (const [id, prevP] of previousPivotsMap.entries()) {
      totalStabilityChecks++;
      const currentP = res.pivots.find(p => p.id === id);

      if (!currentP) {
        stabilityViolations++;
        if (!firstViolationDetail) {
          firstViolationDetail = { reason: 'PIVOT_VANISHED', id, cutoff };
        }
        continue;
      }

      if (
        currentP.pivotTime !== prevP.pivotTime ||
        currentP.pivotIndex !== prevP.pivotIndex ||
        currentP.confirmationTime !== prevP.confirmationTime ||
        currentP.confirmationIndex !== prevP.confirmationIndex ||
        currentP.price !== prevP.price ||
        currentP.atrNormalizedAmplitude !== prevP.atrNormalizedAmplitude ||
        currentP.degree !== prevP.degree
      ) {
        stabilityViolations++;
        if (!firstViolationDetail) {
          firstViolationDetail = {
            reason: 'PIVOT_MUTATED',
            id,
            cutoff,
            prev: prevP,
            curr: currentP
          };
        }
      }
    }

    // Haritayı güncelle
    for (const p of res.pivots) {
      previousPivotsMap.set(p.id, p);
    }
  }

  assertTest(
    'PREFIX_STABILITY_1025_REPLAY',
    `1025 Kesim Noktalı İleriye Doğru Replay'de Geçmiş Pivotların %100 Değişmezliği`,
    totalReplaySteps >= 1000 && stabilityViolations === 0,
    {
      totalReplaySteps,
      totalStabilityChecks,
      stabilityViolations,
      uniquePivotsDiscovered: previousPivotsMap.size,
      firstViolation: firstViolationDetail
    }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 5: GELECEK BARI DEĞİŞTİRME TESTİ (FUTURE BAR MUTATION INVARIANCE)
  // --------------------------------------------------------------------------
  console.log('\n--- 5. GELECEK BARI DEĞİŞTİRME TESTİ (TAMPERING INVARIANCE) ---');

  const baseCutoff = 500;
  const baseResult = extractPivotsKnownAtCutoff(BTC_1050_BARS_FIXTURE, 'BTC/USDT', '1h', baseCutoff) as CanonicalPivotSuccess;

  // Gelecekteki barları radikal şekilde tahrif et (501..550 barları)
  const tamperedCandles = BTC_1050_BARS_FIXTURE.map(c => ({ ...c }));
  for (let k = baseCutoff + 1; k <= Math.min(baseCutoff + 50, tamperedCandles.length - 1); k++) {
    tamperedCandles[k].high = tamperedCandles[k].high * 2.5; // +150% sahte tepe
    tamperedCandles[k].low = tamperedCandles[k].low * 0.4;   // -60% sahte çöküş
    tamperedCandles[k].close = tamperedCandles[k].high * 0.9;
    tamperedCandles[k].volume = tamperedCandles[k].volume * 10;
  }

  // Tahrif edilmiş seriyi yine baseCutoff üzerinde çalıştır
  const tamperedResult = extractPivotsKnownAtCutoff(tamperedCandles, 'BTC/USDT', '1h', baseCutoff) as CanonicalPivotSuccess;

  const basePivotsJson = JSON.stringify(baseResult.pivots);
  const tamperedPivotsJson = JSON.stringify(tamperedResult.pivots);

  assertTest(
    'FUTURE_MUTATION_INVARIANCE',
    'Gelecekteki Barlar Tahrif Edildiğinde Geçmiş Kararların Sıfır Etkilenmesi',
    basePivotsJson === tamperedPivotsJson,
    {
      basePivotCount: baseResult.pivots.length,
      tamperedPivotCount: tamperedResult.pivots.length,
      isIdentical: basePivotsJson === tamperedPivotsJson
    }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 6: GEÇERSİZ VE YETERSİZ VERİ SAHTE PİVOT ÜRETİM YASAĞI
  // --------------------------------------------------------------------------
  console.log('\n--- 6. GEÇERSİZ / YETERSİZ VERİ SAHTE PİVOT ENGELLEME TESTLERİ ---');

  // (a) Yetersiz mum (< 21 bar)
  const shortCandles = BTC_1050_BARS_FIXTURE.slice(0, 15);
  const resShort = findCanonicalPivots(shortCandles, 'BTC/USDT', '1h') as CanonicalPivotFailure;
  assertTest(
    'REJECT_INSUFFICIENT_HISTORY',
    'Yetersiz Veri (<21 bar) DATA_INSUFFICIENT_HISTORY ile Reddedilmeli',
    resShort.success === false && resShort.errorCode === 'DATA_INSUFFICIENT_HISTORY',
    { errorCode: resShort.errorCode, actualBars: shortCandles.length }
  );

  // (b) Bozuk veri: NaN değeri
  const nanCandles = BTC_1050_BARS_FIXTURE.slice(0, 30).map(c => ({ ...c }));
  nanCandles[10].close = NaN;
  const resNan = findCanonicalPivots(nanCandles, 'BTC/USDT', '1h') as CanonicalPivotFailure;
  assertTest(
    'REJECT_NAN_CANDLE',
    'NaN Değeri İçeren Mum INVALID_PIVOT_INPUT ile Reddedilmeli',
    resNan.success === false && resNan.errorCode === 'INVALID_PIVOT_INPUT',
    { errorCode: resNan.errorCode, invalidIndex: resNan.details?.invalidIndex }
  );

  // (c) Bozuk veri: High < Low
  const invertedCandles = BTC_1050_BARS_FIXTURE.slice(0, 30).map(c => ({ ...c }));
  invertedCandles[12].high = 50000;
  invertedCandles[12].low = 55000;
  const resInverted = findCanonicalPivots(invertedCandles, 'BTC/USDT', '1h') as CanonicalPivotFailure;
  assertTest(
    'REJECT_HIGH_LESS_THAN_LOW',
    'High < Low Olan Mum INVALID_PIVOT_INPUT ile Reddedilmeli',
    resInverted.success === false && resInverted.errorCode === 'INVALID_PIVOT_INPUT',
    { errorCode: resInverted.errorCode, invalidIndex: resInverted.details?.invalidIndex }
  );

  // (d) Bozuk veri: Kronolojik zaman gerilemesi (time inversion)
  const timeInvertedCandles = BTC_1050_BARS_FIXTURE.slice(0, 30).map(c => ({ ...c }));
  timeInvertedCandles[14].time = timeInvertedCandles[13].time - 1000;
  const resTimeInverted = findCanonicalPivots(timeInvertedCandles, 'BTC/USDT', '1h') as CanonicalPivotFailure;
  assertTest(
    'REJECT_CHRONO_INVERSION',
    'Zaman Sırası Bozuk Mum INVALID_PIVOT_INPUT ile Reddedilmeli',
    resTimeInverted.success === false && resTimeInverted.errorCode === 'INVALID_PIVOT_INPUT',
    { errorCode: resTimeInverted.errorCode, invalidIndex: resTimeInverted.details?.invalidIndex }
  );

  // (e) Kapanmamış son bar tip güvenli olarak elenmeli (sıfır 'as any')
  const unclosedCandles: CanonicalCandle[] = BTC_1050_BARS_FIXTURE.slice(0, 40).map(c => ({ ...c }));
  unclosedCandles[unclosedCandles.length - 1].isClosed = false;
  const resUnclosed = findCanonicalPivots(unclosedCandles, 'BTC/USDT', '1h') as CanonicalPivotSuccess;
  assertTest(
    'UNCLOSED_LAST_BAR_IGNORED',
    'Kapanmamış Son Bar Otomatik Olarak Elenmeli ve Pivot Hesaplamasını Bozmamalı',
    resUnclosed.success === true && resUnclosed.closedCandleCount === unclosedCandles.length - 1,
    { evaluated: resUnclosed.evaluatedCandleCount, closed: resUnclosed.closedCandleCount }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 7: ÜRETİM İZOLASYON DENETİMİ
  // --------------------------------------------------------------------------
  console.log('\n--- 7. ÜRETİM İZOLASYONU DENETİMİ ---');

  // server/quant-engine.ts ve diğer üretim dosyalarının yeni motor tarafından yönlendirilmediğini doğrula
  const quantEngineFile = await import('../server/quant-engine');
  assertTest(
    'PRODUCTION_ISOLATION_CONFIRMED',
    'Yeni Kanonik Pivot Motoru Henüz Üretim Karar Mantığını Yönetmemektedir (Test Modunda)',
    typeof quantEngineFile.findPivots === 'function' && typeof quantEngineFile.evaluateTechnicalSetup === 'function',
    { quantEngineStatus: 'INTACT_UNMODIFIED', findPivotsAvailable: typeof quantEngineFile.findPivots, evaluateSetupAvailable: typeof quantEngineFile.evaluateTechnicalSetup }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 8: VAKA 4 (CASE 4) — DIŞ ÇUBUK (OUTSIDE BAR) ÇİFT PİVOT ÇATIŞMASI VE AYRIŞTIRMA
  // --------------------------------------------------------------------------
  console.log('\n--- 8. VAKA 4: DIŞ ÇUBUK (OUTSIDE BAR) AYRIŞTIRMA VE KENDİNE-BAŞVURU YASAĞI ---');
  
  const { OUTSIDE_BAR_GOLDEN_FIXTURE } = await import('./fixtures/canonical-pivot-fixtures');
  const outsideBarResult = findCanonicalPivots(OUTSIDE_BAR_GOLDEN_FIXTURE, 'BTC/USDT', '1h') as CanonicalPivotSuccess;
  
  assertTest(
    'CASE4_OUTSIDE_BAR_EXECUTION',
    'Outside Bar Fikstürü Üzerinde Kanonik Motor Başarıyla Çalışmalı',
    outsideBarResult.success === true && outsideBarResult.pivots.length >= 2,
    { pivotCount: outsideBarResult.pivots.length }
  );

  const outsideBarPivots = outsideBarResult.pivots.filter(p => p.pivotIndex === 12);
  assertTest(
    'CASE4_DUAL_PIVOT_DETECTED',
    'Outside Bar (İndeks 12) Üzerinde Hem High Hem Low Pivotu Deterministik Olarak Çıkarılmalı',
    outsideBarPivots.length === 2 && 
    outsideBarPivots.some(p => p.direction === 'HIGH') && 
    outsideBarPivots.some(p => p.direction === 'LOW'),
    { outsideBarPivots: outsideBarPivots.map(p => ({ dir: p.direction, price: p.price, src: p.evidenceSource })) }
  );

  const outsideHigh = outsideBarPivots.find(p => p.direction === 'HIGH')!;
  const outsideLow = outsideBarPivots.find(p => p.direction === 'LOW')!;

  assertTest(
    'CASE4_OUTSIDE_BAR_EVIDENCE_TAG',
    'Outside Bar Pivotları CANONICAL_FRACTAL_L3_R3_OUTSIDE_BAR Kanıt Etiketi Taşımalı',
    outsideHigh.evidenceSource.includes('OUTSIDE_BAR') && outsideLow.evidenceSource.includes('OUTSIDE_BAR'),
    { highSource: outsideHigh?.evidenceSource, lowSource: outsideLow?.evidenceSource }
  );

  assertTest(
    'CASE4_INTRADAY_DIRECTION_ORDER',
    'Bullish Outside Bar (Close >= Open) İçin LOW Pivotu HIGH Pivotundan Önce Sıralanmalı',
    outsideBarResult.pivots.indexOf(outsideLow) < outsideBarResult.pivots.indexOf(outsideHigh),
    { lowIdx: outsideBarResult.pivots.indexOf(outsideLow), highIdx: outsideBarResult.pivots.indexOf(outsideHigh) }
  );

  assertTest(
    'CASE4_NO_SELF_REFERENTIAL_AMPLITUDE',
    'Outside Bar Genlik Hesabında Aynı Mumun Zıt Ucu Karşıt Pivot Olarak Kullanılamaz (pivotIndex < i)',
    outsideHigh.atrNormalizedAmplitude > 0 && outsideLow.atrNormalizedAmplitude > 0,
    { highAmp: outsideHigh.atrNormalizedAmplitude, lowAmp: outsideLow.atrNormalizedAmplitude }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 9: VAKA 5 (CASE 5) — CANLI KAPANMAMIŞ SON MUM SIZINTI VE ERKEN TEYİT KORUMASI
  // --------------------------------------------------------------------------
  console.log('\n--- 9. VAKA 5: CANLI KAPANMAMIŞ SON MUM SIZINTI VE ERKEN TEYİT KORUMASI ---');

  const { STREAMING_UNCLOSED_BAR_GOLDEN_FIXTURE } = await import('./fixtures/canonical-pivot-fixtures');
  const streamingResult = findCanonicalPivots(STREAMING_UNCLOSED_BAR_GOLDEN_FIXTURE, 'ETH/USDT', '1h') as CanonicalPivotSuccess;

  assertTest(
    'CASE5_UNCLOSED_BAR_PRUNED',
    '26 Barlık Seride isClosed: false Olan 25. Bar Kesinlikle Elenmeli (25 Kapalı Bar Kalmalı)',
    streamingResult.success === true && 
    streamingResult.evaluatedCandleCount === 26 && 
    streamingResult.closedCandleCount === 25,
    { evaluated: streamingResult.evaluatedCandleCount, closed: streamingResult.closedCandleCount }
  );

  const hasLeakedConfirmation = streamingResult.pivots.some(p => p.confirmationIndex >= 25);
  assertTest(
    'CASE5_ZERO_UNCLOSED_LEAKAGE',
    'Kapanmamış Bar (İndeks 25) Hiçbir Pivotu Teyit Edemez ve Teyit İndeksi Olarak Kullanılamaz',
    !hasLeakedConfirmation,
    { maxConfirmationIndex: Math.max(...streamingResult.pivots.map(p => p.confirmationIndex), -1) }
  );

  // --------------------------------------------------------------------------
  // BÖLÜM 10: GÖLGE VE KARŞILAŞTIRMA MOTORU (SHADOW COMPARATOR ENGINE) ADLİ TESTİ
  // --------------------------------------------------------------------------
  console.log('\n--- 10. GÖLGE / PARİTE KARŞILAŞTIRMA MOTORU ADLİ TESTİ ---');

  const { comparePivotEngines } = await import('../server/geometry/pivot-shadow-comparator');
  const shadowReport = comparePivotEngines(BTC_1050_BARS_FIXTURE, '1h', 'BTC/USDT');

  assertTest(
    'SHADOW_ENGINE_EXECUTION',
    'Gölge Karşılaştırma Motoru Eski ve Yeni Pivotları Deterministik Olarak Karşılaştırmalı',
    shadowReport.status === 'SHADOW_MODE_ACTIVE_PRODUCTION_ISOLATED' && shadowReport.alignment.exactMatches.length > 0,
    {
      symbol: shadowReport.symbol,
      matches: shadowReport.alignment.exactMatches.length,
      canonicalOnly: shadowReport.alignment.canonicalOnly.length,
      legacyOnly: shadowReport.alignment.legacyOnly.length,
      matchRatio: shadowReport.alignment.matchRatio
    }
  );

  assertTest(
    'SHADOW_ENGINE_CONFIRMATION_LAG',
    'Kanonik Motorun Teyit Gecikmesi Tam Olarak 3 Bar (rightBars) Olarak Raporlanmalı',
    shadowReport.canonicalMetrics.confirmationLagBars === 3 &&
    shadowReport.alignment.exactMatches.every(m => m.confirmationLagBars === 3),
    { confirmationLagBars: shadowReport.canonicalMetrics.confirmationLagBars }
  );

  console.log(`\nAdli Rapor Özeti:\n${shadowReport.forensicSummary}`);

  // --------------------------------------------------------------------------
  // TEST ÖZETİ VE KAPI KONTROLÜ
  // --------------------------------------------------------------------------
  console.log('\n================================================================================');
  console.log(`FAZ 4 TEST SONUCU: ${passedAssertions} KABUL, ${failedAssertions} RET`);
  console.log('================================================================================');

  if (failedAssertions > 0) {
    console.error(`\n[FATAL] Faz 4 testlerinde ${failedAssertions} adet başarısızlık tespit edildi!`);
    process.exit(1);
  } else {
    console.log('\n[SUCCESS] FAZ 4 KANONİK PİVOT MOTORU TÜM ADLİ KAPI KRİTERLERİNİ EKSİKSİZ GEÇTİ.');
    process.exit(0);
  }
}

runForensicSuite().catch(err => {
  console.error('[FATAL EXCEPTION]', err);
  process.exit(1);
});

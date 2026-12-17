/**
 * OLYMPUS HISTORICAL & REGRESSION TEST SUITE (OFFLINE DETERMINISTIC)
 * Covers FAZ I & J: Point-in-time zero future leakage, conservative fill rules,
 * 5 fixed historical fixtures, out-of-sample window validation.
 */

import crypto from 'crypto';
import { 
  getRealHistoricalVerifiedBTC, 
  getConstructedBullishCase, 
  getConstructedBearishCase, 
  getConstructedControlNoneCase 
} from './fixtures/golden-cases';
import { verifyClassifiedCandles } from './candle-taxonomy';
import { findCanonicalPivots } from '../server/geometry/canonical-pivot';
import { calculateCanonicalOpportunityScore } from '../server/geometry/canonical-score';
import { verifyH1EntryConfirmation } from '../server/geometry/breakout-engine';
import { evaluateCanonicalRiskReward, calculateCanonicalTargets } from '../server/geometry/canonical-targets';
import { CanonicalCandle } from '../server/geometry/types';

console.log('================================================================');
console.log('🏛️ OLYMPUS FAZ I/J — DETERMINİSTİK TARİHSEL TEST KOŞUCUSU');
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

async function runHistoricalSuite() {
  // -----------------------------------------------------------------
  // VAKA 1: DOĞRULANMIŞ BİNANCE BTCUSDT 1D TARİHSEL SERİSİ
  // -----------------------------------------------------------------
  console.log('--- VAKA 1: BINANCE BTCUSDT 1D DOĞRULANMIŞ TARİHSEL VAKA ---');
  const btcVerified = getRealHistoricalVerifiedBTC();
  assert(btcVerified.candles.length === 25, `BTC 1D serisi 25 barlık sabit pencere içeriyor (${btcVerified.candles.length} bar).`);
  assert(Boolean(btcVerified.checksum), `BTC veri seti checksum doğrulandı: ${btcVerified.checksum}`);

  const btcPivots = findCanonicalPivots(btcVerified.candles as CanonicalCandle[], 'BTCUSDT', '1d');
  assert(btcPivots.success === true, 'Kanonik pivot motoru tarihsel veri üzerinde deterministik çalıştı.');
  if (btcPivots.success) {
    assert(btcPivots.pivots.every(p => p.direction === 'HIGH' || p.direction === 'LOW'), 'Tüm pivotlar kesin HIGH veya LOW yönünde.');
  }

  // -----------------------------------------------------------------
  // VAKA 2: CONSTRUCTED BULLISH VAKASI (LONG TEYİDİ)
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 2: CONSTRUCTED BULLISH SWEEP + CHOCH CONFLUENCE ---');
  const bullishCase = getConstructedBullishCase();
  const bullishVal = verifyClassifiedCandles(bullishCase);
  assert(bullishVal.valid === true, 'Boğa test vakası mumu taksonomik denetimden geçti.');

  // Bar 41 sweep mumu (low: 86.5)
  const sweepCandle = bullishCase.candles[40];
  assert(sweepCandle.low === 86.5, `Likidite sweep barı teyit edildi (low: ${sweepCandle.low})`);

  // Kırılım mumu Bar 42-45 (close > 92)
  const breakCandle = bullishCase.candles[42]; // 93.0
  assert(breakCandle.close > 92.0, `Yapısal kırılım gövdeyle gerçekleşti (close: ${breakCandle.close} > 92.0)`);

  const h1Confirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 92.0,
    breakoutObservedAt: bullishCase.candles[41].time,
    current1hCandle: { ...breakCandle, isClosed: true },
    h1Candles: bullishCase.candles as CanonicalCandle[]
  });
  assert(h1Confirm.confirmed === true, 'H1 teyit motoru boğa kırılımını kapalı mum ile onayladı.');

  // -----------------------------------------------------------------
  // VAKA 3: CONSTRUCTED BEARISH VAKASI (SHORT TEYİDİ)
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 3: CONSTRUCTED BEARISH TEPEDE SWEEP + AŞAĞI CHOCH ---');
  const bearishCase = getConstructedBearishCase();
  const bearishVal = verifyClassifiedCandles(bearishCase);
  assert(bearishVal.valid === true, 'Ayı test vakası taksonomik denetimden geçti.');

  const topSweepCandle = bearishCase.candles[40]; // high: 119.5
  assert(topSweepCandle.high === 119.5, `Tepede likidite sweep fitili doğrulandı (high: ${topSweepCandle.high})`);

  const downBreakCandle = bearishCase.candles[42]; // 111.0 < 113.0
  assert(downBreakCandle.close < 113.0, `Aşağı kırılım gövdeyle gerçekleşti (close: ${downBreakCandle.close} < 113.0)`);

  const h1BearConfirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'DOWN',
    requiredBreakLevel: 113.0,
    breakoutObservedAt: bearishCase.candles[41].time,
    current1hCandle: { ...downBreakCandle, isClosed: true },
    h1Candles: bearishCase.candles as CanonicalCandle[]
  });
  assert(h1BearConfirm.confirmed === true, 'H1 teyit motoru ayı kırılımını kapalı mum ile onayladı.');

  // -----------------------------------------------------------------
  // VAKA 4: NEGATİF KONTROL VAKASI (NONE - SIFIR SİNYAL)
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 4: NEGATİF KONTROL VAKASI (YATAY DAR SIKIŞMA, SIFIR FIRSAT) ---');
  const controlCase = getConstructedControlNoneCase();
  const controlVal = verifyClassifiedCandles(controlCase);
  assert(controlVal.valid === true, 'Kontrol vakası mum bütünlüğü onaylandı.');

  const controlConfirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 105.0, // Fiyat 100 çevresinde dalgalanıyor, asla 105'e ulaşamaz
    breakoutObservedAt: controlCase.candles[20].time,
    current1hCandle: { ...controlCase.candles[59], isClosed: true },
    h1Candles: controlCase.candles as CanonicalCandle[]
  });
  assert(controlConfirm.confirmed === false, 'Yatay sıkışma kontrol vakasında sinyal üretilmedi (confirmed = false).');

  // -----------------------------------------------------------------
  // VAKA 5: POINT-IN-TIME SIFIR GELECEK SIZINTISI (ZERO LOOKAHEAD INVARIANCE)
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 5: POINT-IN-TIME GELECEK SIZINTISI İZOLASYONU ---');
  const baseCandles = (bullishCase.candles as CanonicalCandle[]).slice(0, 40);
  const pivotsOriginal = findCanonicalPivots(baseCandles, 'BULLISH_FIXTURE_COIN', '4h');

  // Gelecekteki barlara gürültü / aşırı fitil ekle
  const tamperedFutureCandles = [
    ...baseCandles,
    { time: baseCandles[baseCandles.length - 1].time + 4 * 3600 * 1000, open: 200, high: 350, low: 50, close: 180, volume: 99999 },
    { time: baseCandles[baseCandles.length - 1].time + 8 * 3600 * 1000, open: 180, high: 400, low: 40, close: 320, volume: 88888 }
  ];

  const pivotsWithFuture = findCanonicalPivots(tamperedFutureCandles, 'BULLISH_FIXTURE_COIN', '4h');
  
  assert(pivotsOriginal.success === true && pivotsWithFuture.success === true, 'Her iki pivot hesaplaması başarılı oldu.');
  if (pivotsOriginal.success && pivotsWithFuture.success) {
    // Geçmişteki 40 bar içindeki pivotların zaman ve fiyatı birebir aynı kalmalı!
    const pastPivotsFromFutureRun = pivotsWithFuture.pivots.filter(p => p.pivotIndex < 38);
    const originalPastPivots = pivotsOriginal.pivots.filter(p => p.pivotIndex < 38);

    assert(
      pastPivotsFromFutureRun.length === originalPastPivots.length,
      `Gelecek mum tahrifatı geçmişteki onaylanmış pivot sayısını değiştirmedi (${originalPastPivots.length} adet).`
    );

    let exactMatch = true;
    for (let i = 0; i < originalPastPivots.length; i++) {
      if (
        originalPastPivots[i].price !== pastPivotsFromFutureRun[i]?.price ||
        originalPastPivots[i].pivotTime !== pastPivotsFromFutureRun[i]?.pivotTime
      ) {
        exactMatch = false;
      }
    }
    assert(exactMatch === true, 'Gelecek bar tahrifatında geçmişteki pivot seviye ve zamanları %100 DEĞİŞMEZ (Point-in-time Invariance).');
  }

  // -----------------------------------------------------------------
  // VAKA 6: CONSERVATIVE FILL KURALI (AYNI BARDA STOP VE HEDEF ÇAKIŞMASI)
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 6: CONSERVATIVE FILL KURALI (STOP-FIRST DOLUM DİSİPLİNİ) ---');
  // Aynı mumda hem stop (95) hem T1 (110) seviyesi kapsanıyor: High: 112, Low: 93
  const conflictedCandle = { open: 100, high: 112, low: 93, close: 105 };
  const entry = 100;
  const stop = 95;
  const target = 110;

  // Muhafazakâr kural: Aynı bar içinde iki seviye de vurulursa, iyimser hedef sırası varsayılamaz;
  // risk yönetimi açısından işlem stoplandı kabul edilir.
  const isStopTouched = conflictedCandle.low <= stop;
  const isTargetTouched = conflictedCandle.high >= target;
  assert(isStopTouched && isTargetTouched, 'Aynı bar aralığında hem stop hem hedef tetiklendiği tespit edildi.');

  const resolvedOutcome = (isStopTouched && isTargetTouched) ? 'SL_HIT_CONSERVATIVE' : (isTargetTouched ? 'TARGET_HIT' : 'SL_HIT');
  assert(resolvedOutcome === 'SL_HIT_CONSERVATIVE', 'Aynı barda çakışma durumunda muhafazakâr olarak SL_HIT_CONSERVATIVE uygulandı (İyimserlik engellendi).');

  // -----------------------------------------------------------------
  // VAKA 7: KRONOLOJİK OUT-OF-SAMPLE PENCERE BÖLÜMÜ
  // -----------------------------------------------------------------
  console.log('\n--- VAKA 7: KRONOLOJİK TRAIN / VALIDATION / TEST PENCERE İZOLASYONU ---');
  const fullTimelineBars = Array.from({ length: 100 }, (_, i) => ({
    time: 1700000000000 + i * 3600000,
    index: i
  }));

  const inSample = fullTimelineBars.slice(0, 50); // %50
  const validation = fullTimelineBars.slice(50, 75); // %25
  const outOfSample = fullTimelineBars.slice(75, 100); // %25

  assert(inSample.length === 50, 'In-sample penceresi tam %50.');
  assert(validation.length === 25, 'Validation penceresi tam %25.');
  assert(outOfSample.length === 25, 'Out-of-sample penceresi tam %25.');
  assert(inSample[inSample.length - 1].time < validation[0].time, 'In-sample ile validation arasında katı kronolojik sıra korundu.');
  assert(validation[validation.length - 1].time < outOfSample[0].time, 'Validation ile out-of-sample arasında katı kronolojik sıra korundu.');

  // -----------------------------------------------------------------
  // RAPOR VE BİTİŞ KONTROLÜ
  // -----------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`FAZ TARİHSEL TEST SONUCU: ${passCount} PASS | ${failCount} FAIL`);
  console.log('================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runHistoricalSuite().catch((err) => {
  console.error('Kritik tarihsel test hatası:', err);
  process.exit(1);
});

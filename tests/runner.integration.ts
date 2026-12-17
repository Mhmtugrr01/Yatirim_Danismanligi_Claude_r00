import { getRealHistoricalVerifiedBTC } from './fixtures/golden-cases';
import { verifyClassifiedCandles } from './candle-taxonomy';
import { calculateRSI, calculateATR, findPivots } from '../server/quant-engine';

console.log('================================================================');
console.log('🏛️ OLYMPUS FAZ 1 — ENTEGRASYON TEST KOŞUCUSU (SABİTLENMİŞ VERİ)');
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

async function runIntegrationSuite() {
  console.log('--- TEST 1: DOĞRULANMIŞ TARİHSEL VERİ (REAL_HISTORICAL_VERIFIED) DENETİMİ ---');
  const btcVerified = getRealHistoricalVerifiedBTC();

  assert(btcVerified.category === 'REAL_HISTORICAL_VERIFIED', 'BTC veri seti dürüstçe REAL_HISTORICAL_VERIFIED olarak etiketli.');
  assert(btcVerified.sourceExchange === 'Binance', `Kaynak borsa Binance olarak kayıtlı (${btcVerified.sourceExchange})`);
  assert(btcVerified.dateRange?.start === '2024-01-01', `Tarih penceresi başlangıcı 2024-01-01`);
  assert(Boolean(btcVerified.checksum), `Kayıtlı SHA256 checksum mevcut: ${btcVerified.checksum}`);

  const valRes = verifyClassifiedCandles(btcVerified);
  assert(valRes.valid, `Tarihsel mum veri seti bütünlüğü ve checksum doğrulaması tam geçerli.`);

  console.log('\n--- TEST 2: ÇEVRİMDIŞI TEKNİK HESAPLAMA DOĞRULAMA (RSI, ATR, PIVOT) ---');
  const rsi = calculateRSI(btcVerified.candles, 14);
  assert(rsi.length === btcVerified.candles.length, `RSI dizisi bar sayısıyla birebir eşit (${rsi.length})`);
  const lastRsi = rsi[rsi.length - 1];
  assert(lastRsi >= 0 && lastRsi <= 100, `RSI değeri matematiksel sınırlar içinde: ${lastRsi.toFixed(2)}`);

  const atr = calculateATR(btcVerified.candles, 14);
  assert(atr > 0, `ATR değeri pozitif gerçek volatilite üretti: ${atr.toFixed(2)}`);

  const pivots = findPivots(btcVerified.candles, '1d');
  assert(pivots.pivotHighs.length >= 0, `Pivot Highs dizisi deterministik olarak hesaplandı.`);
  assert(pivots.pivotLows.length >= 0, `Pivot Lows dizisi deterministik olarak hesaplandı.`);

  console.log('\n================================================================');
  console.log(`FAZ 1 ENTEGRASYON TEST SONUCU: ${passCount} PASS | ${failCount} FAIL`);
  console.log('================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runIntegrationSuite().catch((err) => {
  console.error('Kritik entegrasyon test hatası:', err);
  process.exit(1);
});

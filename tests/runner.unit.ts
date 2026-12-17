import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sqlite3 from 'sqlite3';
import { getOlympusEnv, resolveDatabasePath } from '../server/sqlite-db';
import { 
  getConstructedBullishCase, 
  getConstructedBearishCase, 
  getConstructedControlNoneCase 
} from './fixtures/golden-cases';
import { verifyClassifiedCandles } from './candle-taxonomy';
import { calculateSignalPnL, calculatePortfolioTotalNetR } from '../server/utils/pnl-calculator';
import { SignalOpportunity } from '../server/types';
import { autoReplenishCuratedTop10 } from '../server/agents/curator-engine';
import { findCanonicalPivots } from '../server/geometry/canonical-pivot';
import { verifyH1EntryConfirmation } from '../server/geometry/breakout-engine';

console.log('================================================================');
console.log('🏛️ OLYMPUS FAZ 1 — DETERMINİSTİK ÇEVRİMDIŞI BİRİM TEST KOŞUCUSU');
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
  const hashSum = crypto.createHash('sha256');
  hashSum.update(fileBuffer);
  return hashSum.digest('hex');
}

async function runUnitSuite() {
  // -----------------------------------------------------------------
  // 1. VERİTABANI İZOLASYONU VE PRODUCTION KORUMA KALKANI
  // -----------------------------------------------------------------
  console.log('--- TEST 1: VERİTABANI İZOLASYONU VE PRODUCTION DOKUNULMAZLIĞI ---');
  
  const env = getOlympusEnv();
  assert(env === 'test', `OLYMPUS_ENV "test" olarak çalışıyor (Mevcut: "${env}")`);

  const dbConfig = resolveDatabasePath();
  assert(dbConfig.fileName === 'olympus_test.sqlite', `Test veritabanı "olympus_test.sqlite" olarak çözümlendi (Hedef: ${dbConfig.fileName})`);

  // Production DB checksum öncesi
  const prodDbPath = path.resolve(process.cwd(), 'olympus.sqlite');
  const prodChecksumBefore = calculateFileSha256(prodDbPath);
  console.log(`  ℹ️ Production DB SHA256 (Test Öncesi): ${prodChecksumBefore}`);

  // Test DB'ye yazma denemesi (olympus_test.sqlite)
  const testDb = new sqlite3.Database(dbConfig.dbPath);
  await new Promise<void>((resolve, reject) => {
    testDb.serialize(() => {
      testDb.run(`CREATE TABLE IF NOT EXISTS test_isolation_proof (id TEXT PRIMARY KEY, ts INTEGER)`);
      testDb.run(`INSERT OR REPLACE INTO test_isolation_proof VALUES ('proof_1', ?)`, [Date.now()], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });
  testDb.close();

  // Test DB'ye yazıldığını doğrula
  assert(fs.existsSync(dbConfig.dbPath), 'olympus_test.sqlite dosyası fiziksel olarak oluşturuldu/yazıldı.');

  // Production DB checksum sonrası: KESİNLİKLE DEĞİŞMEMİŞ OLMALI!
  const prodChecksumAfter = calculateFileSha256(prodDbPath);
  console.log(`  ℹ️ Production DB SHA256 (Test Sonrası): ${prodChecksumAfter}`);
  assert(
    prodChecksumBefore === prodChecksumAfter,
    'Kritik Güvenlik: Production DB (olympus.sqlite) checksum test öncesi ve sonrası %100 BİREBİR AYNI!'
  );

  // -----------------------------------------------------------------
  // 2. ŞEMA MİGRASYON TABLOSU (IDEMPOTENT MIGRATION)
  // -----------------------------------------------------------------
  console.log('\n--- TEST 2: ŞEMA VERSİYON TABLOSU VE İDEMPOTENT MİGRATİON ---');
  const testDbCheck = new sqlite3.Database(dbConfig.dbPath);
  const migrationRow = await new Promise<any>((resolve, reject) => {
    testDbCheck.get(`SELECT * FROM schema_migrations WHERE version = 1`, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
  testDbCheck.close();

  assert(Boolean(migrationRow), `schema_migrations tablosunda v1 kaydı mevcut (name: ${migrationRow?.name})`);

  // -----------------------------------------------------------------
  // 3. TEST MUMU TAKSONOMİSİ VE SAHTE VERİ YASAĞI
  // -----------------------------------------------------------------
  console.log('\n--- TEST 3: TEST MUMU SINIFLANDIRMA SÖZLEŞMESİ (TAXONOMY) ---');
  const bullCase = getConstructedBullishCase();
  const bearCase = getConstructedBearishCase();
  const noneCase = getConstructedControlNoneCase();

  assert(bullCase.category === 'CONSTRUCTED_MATH_ONLY', 'Boğa testi mumları dürüstçe CONSTRUCTED_MATH_ONLY olarak etiketli.');
  assert(bearCase.category === 'CONSTRUCTED_MATH_ONLY', 'Ayı testi mumları dürüstçe CONSTRUCTED_MATH_ONLY olarak etiketli.');
  assert(noneCase.category === 'CONSTRUCTED_MATH_ONLY', 'Kontrol vakası mumları dürüstçe CONSTRUCTED_MATH_ONLY olarak etiketli.');

  const valBull = verifyClassifiedCandles(bullCase);
  const valBear = verifyClassifiedCandles(bearCase);
  const valNone = verifyClassifiedCandles(noneCase);

  assert(valBull.valid, 'Boğa test mumları OHLCV kurallarına (high >= low, t1 < t2) tam uygun.');
  assert(valBear.valid, 'Ayı test mumları OHLCV kurallarına tam uygun.');
  assert(valNone.valid, 'Kontrol testi mumları OHLCV kurallarına tam uygun.');

  // -----------------------------------------------------------------
  // 4. YÖN VE YANLIŞ POZİTİF (FALSE-POSITIVE) KONTROLÜ
  //    Gerçek kanonik motorlar (findCanonicalPivots, verifyH1EntryConfirmation)
  //    ile LONG/SHORT/NONE teyidi — SIFIR TAUTOLOJİ!
  // -----------------------------------------------------------------
  console.log('\n--- TEST 4: YÖN VE KONTROL VAKASI YANLIŞ POZİTİF DENETİMİ (GERÇEK KANONİK MOTOR) ---');
  
  // 1. Boğa Vakası: Gerçek Kanonik Pivotlar ve H1 Giriş Teyidi
  const bullPivots = findCanonicalPivots(bullCase.candles, 'BULL_FIXTURE', '4h');
  assert(bullPivots.success === true, 'Boğa mum serisinden gerçek kanonik pivotlar başarıyla hesaplandı.');

  const bullConfirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 92.0,
    breakoutObservedAt: bullCase.candles[41].time,
    current1hCandle: { ...bullCase.candles[42], isClosed: true },
    h1Candles: bullCase.candles
  });
  assert(bullConfirm.confirmed === true, 'Gerçek H1 teyit motoru boğa kırılımını onayladı (confirmed: true, yön: LONG)');

  // 2. Ayı Vakası: Gerçek Kanonik Pivotlar ve H1 Giriş Teyidi
  const bearPivots = findCanonicalPivots(bearCase.candles, 'BEAR_FIXTURE', '4h');
  assert(bearPivots.success === true, 'Ayı mum serisinden gerçek kanonik pivotlar başarıyla hesaplandı.');

  const bearConfirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'DOWN',
    requiredBreakLevel: 113.0,
    breakoutObservedAt: bearCase.candles[41].time,
    current1hCandle: { ...bearCase.candles[42], isClosed: true },
    h1Candles: bearCase.candles
  });
  assert(bearConfirm.confirmed === true, 'Gerçek H1 teyit motoru ayı kırılımını onayladı (confirmed: true, yön: SHORT)');

  // 3. Negatif Kontrol Vakası: Yatay Sıkışma, Sıfır Sinyal (NONE)
  const noneConfirm = verifyH1EntryConfirmation({
    primaryTimeframe: '1h',
    direction: 'UP',
    requiredBreakLevel: 105.0, // Kırılmayan seviye
    breakoutObservedAt: noneCase.candles[30].time,
    current1hCandle: { ...noneCase.candles[noneCase.candles.length - 1], isClosed: true },
    h1Candles: noneCase.candles
  });
  assert(noneConfirm.confirmed === false, 'Kontrol vakasında yatay sıkışmada teyit oluşmadı (confirmed: false, Sinyal: NONE)');

  // -----------------------------------------------------------------
  // 5. MATEMATİKSEL PNL & R-MULTIPLE HESAPLAMA DOĞRULUĞU
  // -----------------------------------------------------------------
  console.log('\n--- TEST 5: MATEMATİKSEL PNL & R-MULTIPLE TUTARLILIĞI ---');
  const dummySignals: SignalOpportunity[] = [
    {
      id: 'sig-test-win',
      symbol: 'WINNER',
      name: 'Winner Coin',
      assetType: 'crypto',
      direction: 'LONG',
      status: 'HIT_T1',
      entryZone: { min: 99, max: 101, currentPrice: 100 },
      currentPrice: 110,
      invalidationLevel: 95, // Risk = 5 (5%)
      targets: {
        t1: { price: 110, percentage: 10, rr: 2.0, allocation: 0.3 },
        t2: { price: 120, percentage: 20, rr: 4.0, allocation: 0.3 },
        t3: { price: 130, percentage: 30, rr: 6.0, allocation: 0.4 }
      },
      exitPrice: 110,
      realizedRR: 2.0,
      overallScore: 85,
      confidenceLabel: 'STANDART',
      createdAt: Date.now() - 3600000
    } as any,
    {
      id: 'sig-test-loss',
      symbol: 'LOSER',
      name: 'Loser Coin',
      assetType: 'crypto',
      direction: 'LONG',
      status: 'SL_HIT',
      entryZone: { min: 99, max: 101, currentPrice: 100 },
      invalidationLevel: 95, // Risk = 5 (-1.0R)
      targets: {
        t1: { price: 110, percentage: 10, rr: 2.0, allocation: 0.3 },
        t2: { price: 120, percentage: 20, rr: 4.0, allocation: 0.3 },
        t3: { price: 130, percentage: 30, rr: 6.0, allocation: 0.4 }
      },
      exitPrice: 95,
      overallScore: 80,
      confidenceLabel: 'STANDART',
      createdAt: Date.now() - 3600000
    } as any
  ];

  const pnlWin = calculateSignalPnL(dummySignals[0]);
  const pnlLoss = calculateSignalPnL(dummySignals[1]);

  assert(pnlWin.rMultiple === 2.0, `Kazançlı işlem R katı tam olarak 2.0R (Hesaplanan: ${pnlWin.rMultiple}R)`);
  assert(pnlLoss.rMultiple === -1.0, `Zararlı işlem R katı tam olarak -1.0R (Hesaplanan: ${pnlLoss.rMultiple}R)`);

  const portfolioPnL = calculatePortfolioTotalNetR(dummySignals);
  assert(portfolioPnL.totalNetR === 1.0, `Kümülatif Net R tam olarak 1.0R (2.0R - 1.0R = 1.0R) (Hesaplanan: ${portfolioPnL.totalNetR}R)`);

  // -----------------------------------------------------------------
  // 6. KÜRATÖR OTO-İKAME & KAPASİTE KORUMA MOTORU (OFFLINE)
  // -----------------------------------------------------------------
  console.log('\n--- TEST 6: KÜRATÖR OTO-İKAME & KAPASİTE MOTORU ---');
  const mockCuratedPool: SignalOpportunity[] = Array.from({ length: 15 }, (_, i) => ({
    id: `sig-pool-${i}`,
    symbol: `ASSET_${i}`,
    assetType: 'crypto',
    direction: 'LONG',
    status: i === 0 ? 'SL_HIT' : 'ACTIVE', // 0. sıradaki stop oldu
    entryZone: { min: 100, max: 102, currentPrice: 101 },
    invalidationLevel: 95,
    targets: {
      t1: { price: 115, percentage: 15, rr: 2.5, allocation: 0.3 },
      t2: { price: 125, percentage: 25, rr: 4.0, allocation: 0.3 },
      t3: { price: 135, percentage: 35, rr: 5.5, allocation: 0.4 }
    },
    overallScore: 95 - i,
    isCuratedTop10: i < 10,
    curatorRank: i < 10 ? i + 1 : undefined,
    createdAt: Date.now()
  } as any));

  const replenishResult = autoReplenishCuratedTop10(mockCuratedPool);
  assert(replenishResult.promotedSignals.length === 1, `Boşalan 1 koltuk için tam olarak 1 aday terfi etti (Terfi sayısı: ${replenishResult.promotedSignals.length})`);
  assert(replenishResult.promotedSignals[0]?.symbol === 'ASSET_10', `En yüksek skorlu yedek (ASSET_10) koltuğu devraldı.`);

  // -----------------------------------------------------------------
  // RAPOR VE SONUÇ
  // -----------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`FAZ 1 BİRİM TEST SONUCU: ${passCount} PASS | ${failCount} FAIL`);
  console.log('================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runUnitSuite().catch((err) => {
  console.error('Kritik test hatası:', err);
  process.exit(1);
});

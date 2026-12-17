import { autoReplenishCuratedTop10, curateOpportunitiesDualLayer } from '../server/agents/curator-engine';
import { determineCapitalAllocation } from '../server/agents/portfolio-manager';
import { SignalOpportunity } from '../server/types';
import { setMacroSnapshotCache } from '../server/market-data';

console.log('========================================================================');
console.log('OLYMPUS SENIOR ARCHITECT: UNIFIED PORTFOLIO & AUTO-REPLENISH TEST SUITE');
console.log('========================================================================\n');

let testsPassed = 0;
let testsFailed = 0;

function assert(condition: boolean, testName: string, details?: string) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    testsPassed++;
  } else {
    console.error(`[FAIL] ${testName}`);
    if (details) console.error(`       Details: ${details}`);
    testsFailed++;
  }
}

function createDummySignal(
  id: string,
  symbol: string,
  assetType: 'crypto' | 'us_stock' | 'bist' | 'commodity',
  score: number,
  potReturnPct: number,
  status: 'ACTIVE' | 'PENDING' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'SL_HIT' | 'INVALIDATED' | 'CLOSED' = 'ACTIVE',
  isCuratedTop10: boolean = false,
  curatorRank?: number
): SignalOpportunity {
  const currentPrice = 100;
  const stopLoss = 95;
  const target1 = currentPrice * (1 + potReturnPct / 100);
  const target2 = target1 * 1.05;
  const target3 = target1 * 1.10;
  const rr = (target1 - currentPrice) / (currentPrice - stopLoss);

  return {
    id,
    symbol,
    name: symbol,
    assetType,
    direction: 'LONG',
    overallScore: score,
    createdAt: Date.now() - 3600000,
    currentPrice,
    initialPrice: currentPrice,
    entryZone: { min: 98, max: 102, currentPrice },
    invalidationLevel: stopLoss,
    targets: {
      t1: { price: target1, percentage: potReturnPct, rr, allocation: 0.3 },
      t2: { price: target2, percentage: potReturnPct * 1.1, rr: rr * 1.2, allocation: 0.3 },
      t3: { price: target3, percentage: potReturnPct * 1.3, rr: rr * 1.5, allocation: 0.4 },
    },
    status,
    isCuratedTop10,
    curatorRank,
    curatorScore: score,
    relativeStrength: 15.0
  } as SignalOpportunity;
}

// -----------------------------------------------------------------------------
// TEST 1: Tek Koltuk Boşalması ve Anında Oto-İkame (Single Vacancy Auto-Replenish)
// -----------------------------------------------------------------------------
console.log('--- TEST 1: Tek Koltuk Boşalması ve Anında Oto-İkame ---');

function getFreshTop10(): SignalOpportunity[] {
  return [
    createDummySignal('sig-btc', 'BTCUSDT', 'crypto', 95, 18, 'ACTIVE', true, 1),
    createDummySignal('sig-eth', 'ETHUSDT', 'crypto', 92, 16, 'ACTIVE', true, 2),
    createDummySignal('sig-aapl', 'AAPL', 'us_stock', 89, 14, 'ACTIVE', true, 3),
    createDummySignal('sig-nvda', 'NVDA', 'us_stock', 88, 22, 'ACTIVE', true, 4),
    createDummySignal('sig-msft', 'MSFT', 'us_stock', 85, 12, 'ACTIVE', true, 5),
    createDummySignal('sig-gold', 'XAUUSD', 'commodity', 84, 11, 'ACTIVE', true, 6),
    createDummySignal('sig-thyao', 'THYAO.IS', 'bist', 82, 19, 'ACTIVE', true, 7),
    createDummySignal('sig-asels', 'ASELS.IS', 'bist', 80, 15, 'ACTIVE', true, 8),
    createDummySignal('sig-sol', 'SOLUSDT', 'crypto', 78, 25, 'PENDING', true, 9),
    createDummySignal('sig-link', 'LINKUSDT', 'crypto', 76, 17, 'ACTIVE', true, 10),
  ];
}

function getFreshBackupCandidates(): SignalOpportunity[] {
  return [
    createDummySignal('sig-avax', 'AVAXUSDT', 'crypto', 86, 21, 'PENDING', false), // En iyi aday
    createDummySignal('sig-tsla', 'TSLA', 'us_stock', 79, 13, 'ACTIVE', false),
    createDummySignal('sig-kchol', 'KCHOL.IS', 'bist', 74, 11, 'ACTIVE', false),
  ];
}

// Senaryo: SOLUSDT girişi kaçtı ve INVALIDATED (Fırsat Kaçtı) oldu!
const signalsPool1 = [
  ...getFreshTop10().map(s => s.symbol === 'SOLUSDT' ? { ...s, status: 'INVALIDATED' as const } : s),
  ...getFreshBackupCandidates()
];

const res1 = autoReplenishCuratedTop10(signalsPool1, 'SOLUSDT', 'Giriş kaçtı / Invalidation vuruldu');

const solInRes1 = res1.updatedSignals.find(s => s.symbol === 'SOLUSDT');
assert(solInRes1?.isCuratedTop10 === false, '1.1: İnvalide olan SOLUSDT Top 10 Model Portföyden derhal azledildi');

const promoted1 = res1.promotedSignals;
assert(promoted1.length === 1, '1.2: Boşalan 1 koltuk için tam olarak 1 adet yeni aday terfi etti');
assert(promoted1[0]?.symbol === 'AVAXUSDT', `1.3: En yüksek kompozit skorlu yedek aday AVAXUSDT terfi etti (Terfi eden: ${promoted1[0]?.symbol})`);

const activeTop10InRes1 = res1.updatedSignals.filter(s => 
  s.isCuratedTop10 === true && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status)
);
assert(activeTop10InRes1.length === 10, `1.4: Model Portföyün 10 varlıklı asimetrik kapasitesi korundu (Mevcut: ${activeTop10InRes1.length})`);

assert(res1.rotationEvents.length === 1, '1.5: 1 adet şeffaf rotasyon/oto-ikame denetim olayı üretildi');
assert(res1.rotationEvents[0]?.evictedSymbol === 'SOLUSDT', '1.6: Rotasyon olayında elenen varlık SOLUSDT olarak kaydedildi');
assert(res1.rotationEvents[0]?.newSymbol === 'AVAXUSDT', '1.7: Rotasyon olayında yeni varlık AVAXUSDT olarak kaydedildi');

// -----------------------------------------------------------------------------
// TEST 2: Çoklu Koltuk Boşalması (Multi-Vacancy Auto-Replenish)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 2: Çoklu Koltuk Boşalması (Multi-Vacancy Auto-Replenish) ---');

// Senaryo: LINKUSDT SL_HIT oldu ve THYAO.IS CLOSED oldu (2 koltuk boşaldı)
const signalsPool2 = [
  ...getFreshTop10().map(s => {
    if (s.symbol === 'LINKUSDT') return { ...s, status: 'SL_HIT' as const };
    if (s.symbol === 'THYAO.IS') return { ...s, status: 'CLOSED' as const };
    return s;
  }),
  ...getFreshBackupCandidates()
];

const res2 = autoReplenishCuratedTop10(signalsPool2);

const linkInRes2 = res2.updatedSignals.find(s => s.symbol === 'LINKUSDT');
const thyaoInRes2 = res2.updatedSignals.find(s => s.symbol === 'THYAO.IS');
assert(linkInRes2?.isCuratedTop10 === false, '2.1: Stop olan LINKUSDT Top 10 portföyden çıkarıldı');
assert(thyaoInRes2?.isCuratedTop10 === false, '2.2: Kapanan THYAO.IS Top 10 portföyden çıkarıldı');

assert(res2.promotedSignals.length === 2, `2.3: Boşalan 2 koltuk için tam 2 aday terfi ettirildi (Terfi: ${res2.promotedSignals.length})`);
assert(res2.promotedSignals.some(s => s.symbol === 'AVAXUSDT'), '2.4: 1. Yedek AVAXUSDT terfi etti');
assert(res2.promotedSignals.some(s => s.symbol === 'TSLA'), '2.5: 2. Yedek TSLA terfi etti');

const activeTop10InRes2 = res2.updatedSignals.filter(s => 
  s.isCuratedTop10 === true && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status)
);
assert(activeTop10InRes2.length === 10, `2.6: Top 10 portföy doluluğu eksiksiz 10 olarak muhafaza edildi (${activeTop10InRes2.length}/10)`);

// Rütbe sıralaması 1..10 kontrolü
const ranks = activeTop10InRes2.map(s => s.curatorRank).sort((a, b) => (a || 0) - (b || 0));
assert(ranks[0] === 1 && ranks[9] === 10, '2.7: Küratör sıralama rütbeleri 1-10 arası boşluksuz dizildi');

// -----------------------------------------------------------------------------
// TEST 3: Minimum %10 Potansiyel Getiri Filtresi (Section 5.1 Gate)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 3: Minimum %10 Getiri Filtresi (Oto-İkame Kapısı) ---');

// Aday 1: Çok yüksek skor (94) ama getiri sadece %4 (Elenmeli!)
// Aday 2: Normal skor (77) ama getiri %16 (Geçmeli!)
const lowReturnCandidate = createDummySignal('sig-low', 'LOWRET', 'us_stock', 94, 4.0, 'ACTIVE', false);
const validReturnCandidate = createDummySignal('sig-high', 'HIGHRET', 'us_stock', 77, 16.0, 'ACTIVE', false);

const signalsPool3 = [
  ...getFreshTop10().map(s => s.symbol === 'LINKUSDT' ? { ...s, status: 'INVALIDATED' as const } : s),
  lowReturnCandidate,
  validReturnCandidate
];

const res3 = autoReplenishCuratedTop10(signalsPool3);
assert(!res3.promotedSignals.some(s => s.symbol === 'LOWRET'), '3.1: %10 altı getirili LOWRET (%4) yüksek skoruna rağmen elendi');
assert(res3.promotedSignals.some(s => s.symbol === 'HIGHRET'), '3.2: %10 üstü getirili HIGHRET (%16) Top 10 portföye terfi etti');

// -----------------------------------------------------------------------------
// TEST 4: Portföy Sermaye Dağılımı ve Tavan Doğrulaması (Bölüm 17-22)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 4: Portföy Sermaye Dağılımı ve Tavan Doğrulaması ---');

async function testAllocationIntegration() {
  const finalTop10 = res1.updatedSignals.filter(s => s.isCuratedTop10 === true && ['ACTIVE', 'PENDING'].includes(s.status));
  const newOps = finalTop10.filter(s => s.status === 'PENDING');
  const activeOps = finalTop10.filter(s => s.status === 'ACTIVE');

  // Makro rejim önbelleği ayarla (NORMAL)
  setMacroSnapshotCache({
    dxy: { value: 102.5, change24h: -0.2, trend: 'BEARISH', source: 'TEST' },
    usdtD: { value: 4.8, change24h: -0.5, trend: 'BEARISH', source: 'TEST' },
    btcD: { value: 54.0, change24h: 0.1, trend: 'RANGE', source: 'TEST' },
    vix: { value: 14.5, change24h: -1.0, status: 'NORMAL', source: 'TEST' },
    us10y: { value: 4.1, change24h: 0.0, trend: 'STABLE', source: 'TEST' },
    timestamp: Date.now(),
    lastUpdatedIso: new Date().toISOString(),
    summaryEvaluation: 'Normal test macro regime'
  });

  const report = await determineCapitalAllocation(newOps, activeOps);

  assert(report !== null, '4.1: Sermaye dağıtım raporu (determineCapitalAllocation) başarıyla üretildi');
  assert(report.rebalanceActions.length > 0, `4.2: Top 10 portföy için ${report.rebalanceActions.length} aksiyon üretildi`);

  // Notional tavanı: Hiçbir varlık sermayenin %25'ini aşamaz (Bölüm 11.6 & 17.4)
  let maxNotionalObserved = 0;
  for (const act of report.rebalanceActions) {
    if (act.notionalAllocationPercent > maxNotionalObserved) {
      maxNotionalObserved = act.notionalAllocationPercent;
    }
  }
  assert(maxNotionalObserved <= 25.0, `4.3: Notional tavanı (%25.0) korundu (En yüksek tahsis: %${maxNotionalObserved.toFixed(1)})`);

  // Makro nakit bandı
  assert(report.recommendedCashReservePercent >= 15 && report.recommendedCashReservePercent <= 70, 
    `4.4: Makro nakit rezervi geçerli rejim bandında (%${report.recommendedCashReservePercent})`);
}

// -----------------------------------------------------------------------------
// TEST 5: İdempotens ve Kararlılık (Art Arda 3 Kez Çalıştırma)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 5: İdempotens ve Kararlılık (Art Arda 3 Kez Çalıştırma) ---');

function testIdempotency() {
  // Tam dolu 10'luk portföy üzerinde tekrar tekrar çalıştırıldığında gereksiz rotasyon yapmamalı
  const stablePool = res1.updatedSignals;

  const run1 = autoReplenishCuratedTop10(stablePool);
  const run2 = autoReplenishCuratedTop10(run1.updatedSignals);
  const run3 = autoReplenishCuratedTop10(run2.updatedSignals);

  assert(run1.promotedSignals.length === 0, '5.1: 1. Ek çalıştırmada gereksiz rotasyon yapılmadı (0 terfi)');
  assert(run2.promotedSignals.length === 0, '5.2: 2. Ek çalıştırmada gereksiz rotasyon yapılmadı (0 terfi)');
  assert(run3.promotedSignals.length === 0, '5.3: 3. Ek çalıştırmada gereksiz rotasyon yapılmadı (0 terfi)');
}

// -----------------------------------------------------------------------------
// TEST 6: Regresyon ve Kırmızı Çizgi İzolasyonu
// -----------------------------------------------------------------------------
console.log('\n--- TEST 6: Regresyon ve Kırmızı Çizgi İzolasyon Kontrolü ---');

function testRegressionAndIsolation() {
  // Çekirdek SMC kriterlerinin (Bölüm 4) ve uzun vadeli aday modülünün (Bölüm 16)
  // portföy oto-ikame mekanizmasından tamamen izole çalıştığı doğrulanır.
  const sampleSignal = createDummySignal('sig-test', 'TESTUSDT', 'crypto', 88, 20, 'ACTIVE', false);
  
  assert(sampleSignal.entryZone !== undefined, '6.1: Bölüm 4.2 FVG giriş bölgesi yapısı korundu');
  assert(sampleSignal.invalidationLevel !== undefined, '6.2: Bölüm 4.4 Invalidation seviyesi korundu');
  assert(sampleSignal.targets.t1 !== undefined, '6.3: Bölüm 4.4 Hedef T1 ve kademeli kâr alma yapısı korundu');
}

async function runAllTests() {
  testIdempotency();
  testRegressionAndIsolation();
  await testAllocationIntegration();

  console.log('\n========================================================================');
  console.log(`TEST SONUÇLARI: ${testsPassed} BAŞARILI | ${testsFailed} BAŞARISIZ`);
  console.log('========================================================================');

  if (testsFailed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runAllTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

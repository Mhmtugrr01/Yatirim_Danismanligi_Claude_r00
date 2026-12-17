import { curateOpportunitiesDualLayer } from '../server/agents/curator-engine';
import { SignalOpportunity } from '../server/types';
import { determineCapitalAllocation } from '../server/agents/portfolio-manager';
import { setMacroSnapshotCache } from '../server/market-data';

console.log('========================================================================');
console.log('OLYMPUS SENIOR ARCHITECT: TOP 10 CURATION & ROTATION FORENSIC TEST SUITE');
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
  rr: number,
  status: 'ACTIVE' | 'PENDING' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'SL_HIT' | 'INVALIDATED' = 'ACTIVE'
): SignalOpportunity {
  const currentPrice = 100;
  const stopLoss = 95;
  const target1 = currentPrice + (currentPrice - stopLoss) * rr;
  const target2 = target1 * 1.05;
  const target3 = target1 * 1.10;
  return {
    id,
    symbol,
    name: symbol,
    assetType,
    direction: 'LONG',
    overallScore: score,
    score,
    timestamp: Date.now(),
    currentPrice,
    initialPrice: currentPrice,
    entryZone: { min: 98, max: 102, currentPrice },
    invalidationLevel: stopLoss,
    stopLoss,
    target1,
    target2,
    target3,
    targets: {
      t1: { price: target1, percentage: ((target1 - currentPrice) / currentPrice) * 100, rr, allocation: 0.3 },
      t2: { price: target2, percentage: ((target2 - currentPrice) / currentPrice) * 100, rr: rr * 1.2, allocation: 0.3 },
      t3: { price: target3, percentage: ((target3 - currentPrice) / currentPrice) * 100, rr: rr * 1.5, allocation: 0.4 },
    },
    riskRewardRatio: rr,
    status,
    catalyst: 'SMC Structure Break + Sweep',
    timeframe: '4h',
    isCuratedTop10: false,
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 45,
      divergenceType: 'BULLISH_REGULAR',
      sweepLevel: 94,
      chochLevel: 102,
      fvgRange: [98, 102],
      volumeSurgeRatio: 2.1,
      ema21: 99,
      ema50: 97
    }
  } as any;
}

async function runTestSuite() {
  // --------------------------------------------------------------------------
  // TEST 1: Global Elit Portföy Kapasitesi (Azami 10 Varlık)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 1: Global Elit Portföy Kapasitesi (Azami 10 Varlık) ---');
  
  // 25 candidates across all asset classes
  const largeCandidatePool: SignalOpportunity[] = [
    // 8 Crypto
    createDummySignal('sig-btc', 'BTCUSDT', 'crypto', 95, 3.5),
    createDummySignal('sig-eth', 'ETHUSDT', 'crypto', 92, 3.0),
    createDummySignal('sig-sol', 'SOLUSDT', 'crypto', 88, 2.8),
    createDummySignal('sig-bnb', 'BNBUSDT', 'crypto', 85, 2.5),
    createDummySignal('sig-avax', 'AVAXUSDT', 'crypto', 84, 2.4),
    createDummySignal('sig-link', 'LINKUSDT', 'crypto', 82, 2.2),
    createDummySignal('sig-near', 'NEARUSDT', 'crypto', 80, 2.0),
    createDummySignal('sig-sui', 'SUIUSDT', 'crypto', 78, 1.9),

    // 8 US Stocks
    createDummySignal('sig-aapl', 'AAPL', 'us_stock', 94, 3.2),
    createDummySignal('sig-nvda', 'NVDA', 'us_stock', 91, 3.1),
    createDummySignal('sig-msft', 'MSFT', 'us_stock', 87, 2.7),
    createDummySignal('sig-amzn', 'AMZN', 'us_stock', 86, 2.6),
    createDummySignal('sig-googl', 'GOOGL', 'us_stock', 83, 2.3),
    createDummySignal('sig-meta', 'META', 'us_stock', 81, 2.1),
    createDummySignal('sig-tsla', 'TSLA', 'us_stock', 79, 2.0),
    createDummySignal('sig-amd', 'AMD', 'us_stock', 77, 1.8),

    // 7 BIST
    createDummySignal('sig-thyao', 'THYAO', 'bist', 90, 3.0),
    createDummySignal('sig-bimas', 'BIMAS', 'bist', 89, 2.9),
    createDummySignal('sig-akbnk', 'AKBNK', 'bist', 85, 2.5),
    createDummySignal('sig-kchol', 'KCHOL', 'bist', 82, 2.2),
    createDummySignal('sig-tuprs', 'TUPRS', 'bist', 80, 2.1),
    createDummySignal('sig-isctr', 'ISCTR', 'bist', 76, 1.8),
    createDummySignal('sig-eregl', 'EREGL', 'bist', 75, 1.7),

    // 2 Commodity
    createDummySignal('sig-gold', 'XAUUSD', 'commodity', 93, 3.4),
    createDummySignal('sig-silver', 'XAGUSD', 'commodity', 84, 2.4),
  ];

  const result1 = curateOpportunitiesDualLayer(largeCandidatePool, []);
  
  assert(
    result1.curatedList.length === 10,
    'Kapasite Kontrolü: 25 aday arasından tam olarak 10 adet elit varlık seçildi',
    `curatedList.length = ${result1.curatedList.length}`
  );

  assert(
    result1.curatedList.every(c => c.isCuratedTop10 === true),
    'Bayrak Kontrolü: Seçilen 10 varlığın tümünde isCuratedTop10 === true'
  );

  assert(
    result1.archivedList.every(a => a.isCuratedTop10 === false),
    'Arşiv Kontrolü: Elenen 15 varlığın tümünde isCuratedTop10 === false'
  );

  // Verify that the top 10 are indeed the highest scored assets
  const scores = result1.curatedList.map(c => c.overallScore ?? 0);
  const minCuratedScore = Math.min(...scores);
  assert(
    minCuratedScore >= 86,
    `En Yüksek Asimetri Kontrolü: Seçilen 10 varlığın en düşük skoru ${minCuratedScore} (Beklenen >= 86)`
  );

  // --------------------------------------------------------------------------
  // TEST 2: Çift Eşikli Histerezis (Dual-Layer Hysteresis: Score Delta & R:R Delta)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 2: Çift Eşikli Histerezis (Dual-Layer Hysteresis) ---');

  // Baseline 10 active assets
  const activeTen: SignalOpportunity[] = [
    createDummySignal('sig-1', 'ASSET1', 'crypto', 95, 4.0),
    createDummySignal('sig-2', 'ASSET2', 'us_stock', 94, 3.8),
    createDummySignal('sig-3', 'ASSET3', 'commodity', 93, 3.5),
    createDummySignal('sig-4', 'ASSET4', 'crypto', 92, 3.2),
    createDummySignal('sig-5', 'ASSET5', 'bist', 91, 3.0),
    createDummySignal('sig-6', 'ASSET6', 'us_stock', 90, 2.9),
    createDummySignal('sig-7', 'ASSET7', 'crypto', 89, 2.8),
    createDummySignal('sig-8', 'ASSET8', 'bist', 88, 2.7),
    createDummySignal('sig-9', 'ASSET9', 'us_stock', 87, 2.6),
    createDummySignal('sig-10', 'WEAKEST', 'crypto', 80, 2.0), // Weakest asset: Score 80, R:R 2.0
  ].map(s => ({ ...s, isCuratedTop10: true }));

  // CASE 2A: Challenger has Score 83 (Delta = +3.0 < +5.0 threshold), R:R 2.0 -> MUST BE REJECTED
  const challengerLowScore = createDummySignal('sig-challenger-1', 'CHALLENGER_LOW_SCORE', 'crypto', 83, 2.0);
  const result2A = curateOpportunitiesDualLayer([challengerLowScore], activeTen);
  
  assert(
    result2A.rotationEvents.length === 0,
    'Histerezis Katman 1 (Skor Barajı): +3.0 puanlık aday (eşik +5.0) rotasyon yapamadı'
  );
  assert(
    result2A.curatedList.some(c => c.symbol === 'WEAKEST'),
    'Mevcut zayıf varlık portföyde korundu'
  );

  // CASE 2B: Challenger has Score 87 (Delta = +7.0 >= +5.0), but R:R is 2.2 (Delta = +0.2R < +0.5R friction) -> MUST BE REJECTED
  const challengerLowRR = createDummySignal('sig-challenger-2', 'CHALLENGER_LOW_RR', 'crypto', 87, 2.2);
  const result2B = curateOpportunitiesDualLayer([challengerLowRR], activeTen);

  assert(
    result2B.rotationEvents.length === 0,
    'Histerezis Katman 2 (R:R Sürtünme Barajı): +7.0 puan ama sadece +0.2R asimetri adayı rotasyon yapamadı'
  );

  // CASE 2C: Challenger has Score 88 (Delta = +8.0 >= +5.0) AND R:R is 3.5 (Delta = +1.5R >= +0.5R) -> MUST ROTATE
  const challengerValid = createDummySignal('sig-challenger-3', 'CHALLENGER_VALID', 'us_stock', 88, 3.5);
  const result2C = curateOpportunitiesDualLayer([challengerValid], activeTen);

  assert(
    result2C.rotationEvents.length === 1,
    'Çift Eşik Başarılı: Hem Skor (+8.0) hem R:R (+1.5R) eşiklerini aşan aday rotasyon tetikledi'
  );
  assert(
    result2C.rotationEvents[0]?.evictedSymbol === 'WEAKEST' && result2C.rotationEvents[0]?.newSymbol === 'CHALLENGER_VALID',
    'Rotasyon Hedefi Doğru: WEAKEST çıkarıldı, CHALLENGER_VALID girdi'
  );
  assert(
    result2C.curatedList.some(c => c.symbol === 'CHALLENGER_VALID'),
    'Yeni lider Aktif Elit Portföye dahil edildi'
  );
  assert(
    result2C.archivedList.some(a => a.symbol === 'WEAKEST' && a.status === 'ROTATED_OUT'),
    'Elenen varlık ROTATED_OUT statüsüne alındı ve Arşive aktarıldı'
  );

  // --------------------------------------------------------------------------
  // TEST 3: Kazanan Koruma Kalkanı (Winner Protection Shield: T1 / T2 Immunity)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 3: Kazanan Koruma Kalkanı (Winner Protection Shield) ---');

  const activeTenWithWinner: SignalOpportunity[] = [
    createDummySignal('sig-1', 'ASSET1', 'crypto', 95, 4.0),
    createDummySignal('sig-2', 'ASSET2', 'us_stock', 94, 3.8),
    createDummySignal('sig-3', 'ASSET3', 'commodity', 93, 3.5),
    createDummySignal('sig-4', 'ASSET4', 'crypto', 92, 3.2),
    createDummySignal('sig-5', 'ASSET5', 'bist', 91, 3.0),
    createDummySignal('sig-6', 'ASSET6', 'us_stock', 90, 2.9),
    createDummySignal('sig-7', 'ASSET7', 'crypto', 89, 2.8),
    createDummySignal('sig-8', 'ASSET8', 'bist', 88, 2.7),
    createDummySignal('sig-9', 'SACRIFICEABLE', 'us_stock', 82, 2.2, 'ACTIVE'), // Second weakest, unprotected
    createDummySignal('sig-10', 'PROTECTED_WINNER', 'crypto', 78, 2.0, 'HIT_T1'), // Weakest score, BUT HIT_T1
  ].map(s => ({ ...s, isCuratedTop10: true }));

  // Strong challenger: Score 90, R:R 3.5
  const strongChallenger = createDummySignal('sig-strong', 'SUPER_CHALLENGER', 'bist', 90, 3.5);
  const result3 = curateOpportunitiesDualLayer([strongChallenger], activeTenWithWinner);

  assert(
    result3.rotationEvents.length === 1,
    'Rotasyon gerçekleşti'
  );
  assert(
    result3.rotationEvents[0]?.evictedSymbol === 'SACRIFICEABLE',
    'Kazanan Korundu: En düşük skorlu PROTECTED_WINNER (T1 Vuruldu) kalkan sayesinde elenmedi, korunmayan SACRIFICEABLE elendi',
    `Evicted: ${result3.rotationEvents[0]?.evictedSymbol}`
  );
  assert(
    result3.curatedList.some(c => c.symbol === 'PROTECTED_WINNER'),
    'PROTECTED_WINNER aktif elit portföyde kalmaya devam ediyor'
  );

  // --------------------------------------------------------------------------
  // TEST 4: Portföy Sermaye Tahsisi Sınırlandırması (Top 10 Sadece)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 4: Portföy Sermaye Tahsisi Sınırlandırması ---');

  setMacroSnapshotCache({
    timestamp: Date.now(),
    dxy: { value: 104.2, change24h: 0.1, trend: 'BULLISH', source: 'Yahoo Finance' },
    usdtD: { value: 5.4, change24h: -0.2, trend: 'BEARISH', source: 'DefiLlama' },
    btcD: { value: 54.2, change24h: 0.5, trend: 'BULLISH', source: 'CoinGecko' },
    vix: { value: 14.5, change24h: -0.5, status: 'NORMAL', source: 'Yahoo Finance' },
    us10y: { value: 4.25, change24h: 0.02, trend: 'STABLE', source: 'Yahoo Finance' },
    lastUpdatedIso: new Date().toISOString(),
    summaryEvaluation: 'Live Macro Test Snapshot'
  });

  const allSignalsMix: SignalOpportunity[] = [
    ...result1.curatedList,
    ...result1.archivedList
  ];

  const allocation = await determineCapitalAllocation(
    allSignalsMix,
    []
  );

  assert(
    allocation.rebalanceActions.length <= 10,
    `Sermaye Dağılımı Kapasitesi: En fazla 10 pozisyona sermaye tahsis edildi (${allocation.rebalanceActions.length} pozisyon)`,
    `Actual actions: ${allocation.rebalanceActions.length}`
  );

  const allocatedSymbols = allocation.rebalanceActions
    .filter(a => Number(a.notionalAllocationPercent) > 0 || Number(a.targetAllocationPercent) > 0)
    .map(p => p.symbol);

  const nonCuratedAllocated = allocatedSymbols.filter(sym => 
    result1.archivedList.some(a => a.symbol === sym)
  );

  assert(
    nonCuratedAllocated.length === 0,
    'Sermaye İzolasyonu: Arşivdeki / elenmiş hiçbir varlığa tek bir kuruş sermaye tahsis edilmedi'
  );

  // --------------------------------------------------------------------------
  // TEST 5: Event Sourcing & Rotated Out İçi Doluluk
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 5: Rotated Out Metadata & Gerekçe Şeffaflığı ---');

  const rotEv = result2C.rotationEvents[0];
  assert(
    !!rotEv && !!rotEv.reason && rotEv.reason.includes('Histerezis'),
    'Rotasyon Gerekçesi Şeffaflığı: Açık ve net histerezis gerekçesi kaydedildi',
    rotEv?.reason
  );

  const evictedItem = result2C.archivedList.find(a => a.symbol === 'WEAKEST');
  assert(
    evictedItem?.evictionReason !== undefined && evictedItem?.swappedWithSymbol === 'CHALLENGER_VALID',
    'Arşiv Kayıt Bütünlüğü: Elenen varlıkta evictionReason ve swappedWithSymbol eksiksiz'
  );

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n========================================================================');
  console.log(`TEST SONUÇLARI: ${testsPassed} BAŞARILI, ${testsFailed} BAŞARISIZ`);
  console.log('========================================================================');

  if (testsFailed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});

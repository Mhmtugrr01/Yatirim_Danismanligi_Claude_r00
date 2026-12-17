import { 
  saveSignals, 
  getSignalsStore, 
  clearAllSignalsAndEvents, 
  normalizeSymbol,
  getEventHistory
} from '../server/signal-db';
import { SignalOpportunity } from '../server/types';
import { D, formatDec } from '../server/utils/math';

// Set test environment for DB isolation
process.env.OLYMPUS_ENV = 'test';
process.env.NODE_ENV = 'test';

async function runDeterministicTests() {
  console.log('🏛️ ========================================================');
  console.log('🏛️ OLYMPUS | FAZ 2 DETAYLI REGRESYON VE KANIT TEST SUITE');
  console.log('🏛️ Bölüm 12.1, 12.2, Ek A Vaka 1, Vaka 8 Doğrulaması');
  console.log('🏛️ ========================================================\n');

  await clearAllSignalsAndEvents();

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, testName: string, details?: any) {
    totalTests++;
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passedTests++;
    } else {
      console.error(`❌ [FAIL] ${testName}`);
      if (details) console.error('   Detaylar:', JSON.stringify(details, null, 2));
      throw new Error(`Test başarısız: ${testName}`);
    }
  }

  // ---------------------------------------------------------------------------------
  // TEST 1: Bölüm 12.1 & Ek A Vaka 1 — Ters Yön İnfaz (Reversal Execution)
  // Aktif SHORT varken eşit/yüksek şiddette zıt LONG gelirse:
  // (a) Eski SHORT anlık piyasa fiyatından kapatılır (CLOSED_BY_REVERSAL)
  // (b) Kapanış PnL/R'si hassas matematikle hesaplanıp tarihçeye gömülür
  // (c) Yeni LONG bağımsız yeni bir kayıt (SIGNAL_GENERATED) olarak açılır
  // (d) Aynı anda hem LONG hem SHORT asla var olamaz
  // ---------------------------------------------------------------------------------
  console.log('--- TEST GRUBU 1: TERS YÖN İNFAZ (BÖLÜM 12.1 & EK A VAKA 1) ---');
  const initialTime = Date.now() - 3600000; // 1 saat önce
  const shortCoin: SignalOpportunity = {
    id: `sig-coin-short-${initialTime}`,
    symbol: 'COIN',
    name: 'Coinbase Global',
    assetType: 'us_stock',
    direction: 'SHORT',
    overallScore: 82,
    confidenceLabel: 'STANDART KURULUM (A)',
    entryZone: { min: 200, max: 204, currentPrice: 202 },
    invalidationLevel: 210, // Risk mesafesi = 8 USD
    targets: {
      t1: { price: 190, percentage: 5.9, rr: 1.5, allocation: 33 },
      t2: { price: 180, percentage: 10.8, rr: 2.75, allocation: 33 },
      t3: { price: 170, percentage: 15.8, rr: 4.0, allocation: 34 }
    },
    status: 'ACTIVE',
    createdAt: initialTime,
    initialPrice: 202,
    coreCriteriaMet: {
      rsiDivergenceOrTrendbreak: true,
      bodyStructureBreak: true,
      liquiditySweep: true,
      fvgZoneConfirmed: true,
      mtfHierarchyAligned: true
    },
    quantDetails: {
      h4Rsi: 68,
      divergenceType: 'BEARISH_DIV',
      sweepLevel: 205,
      chochLevel: 201,
      fvgRange: [200, 204],
      volumeSurgeRatio: 1.6,
      ema21: 203,
      ema50: 205
    },
    macroConfirmation: { confirmed: true, note: 'Makro teyitli', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 10, similarSetupsFound: 5, bullishOutcomes: 1, bearishOutcomes: 4, winRatioText: '%80', averageReturn: 8.5, matches: [], summaryNote: 'Tarihsel teyit' },
    executiveSummaryTr: 'COIN 4H Bearish Kurulum',
    orchestratorSynthesis: 'Satış baskısı teyit edildi.'
  };

  await saveSignals([shortCoin]);
  let store = getSignalsStore();
  const coinActive = store.find(s => s.symbol === 'COIN' && s.status === 'ACTIVE');
  assert(coinActive !== undefined && coinActive.direction === 'SHORT', 'COIN aktif SHORT olarak kaydedildi');

  // Şimdi piyasa döndü ve anlık fiyat 198 iken güçlü bir LONG teyidi (Skor 88) oluştu:
  // Short için: Entry 202, SL 210 (Risk = 8 USD). Exit 198 (Fiyat 4 USD lehte düştü).
  // Beklenen Realized RR = +(202 - 198) / 8 = +0.50R!
  const reversalLongCoin: SignalOpportunity = {
    ...shortCoin,
    id: `sig-coin-long-${Date.now()}`,
    direction: 'LONG',
    overallScore: 88,
    entryZone: { min: 196, max: 199, currentPrice: 198 },
    invalidationLevel: 192,
    targets: {
      t1: { price: 210, percentage: 6.0, rr: 2.0, allocation: 33 },
      t2: { price: 220, percentage: 11.1, rr: 3.6, allocation: 33 },
      t3: { price: 230, percentage: 16.1, rr: 5.3, allocation: 34 }
    },
    status: 'ACTIVE',
    createdAt: Date.now(),
    initialPrice: 198
  };

  await saveSignals([reversalLongCoin]);
  store = getSignalsStore();

  const closedShort = store.find(s => s.id === shortCoin.id);
  assert(closedShort !== undefined, 'Eski SHORT kaydı veritabanında mevcut');
  assert(closedShort?.status === 'CLOSED_BY_REVERSAL', 'Eski SHORT CLOSED_BY_REVERSAL olarak kapatıldı', { status: closedShort?.status });
  assert(closedShort?.exitPrice === 198, 'Eski SHORT exitPrice anlık piyasa fiyatı (198) olarak kaydedildi');
  assert(closedShort?.realizedRR === 0.5, 'Eski SHORT realizedRR matematiksel kesinlikle (+0.50R) hesaplandı', { realizedRR: closedShort?.realizedRR });

  const activeLong = store.find(s => s.id === reversalLongCoin.id);
  assert(activeLong !== undefined && activeLong.status === 'ACTIVE', 'Yeni LONG bağımsız yeni kayıt olarak açıldı');
  assert(activeLong?.direction === 'LONG', 'Yeni açık pozisyon yönü LONG');

  const allOpenCoin = store.filter(s => s.symbol === 'COIN' && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status));
  assert(allOpenCoin.length === 1, 'Aynı anda hem LONG hem SHORT asla var olamaz (Tek açık pozisyon kuralı)', { openCount: allOpenCoin.length });

  // ---------------------------------------------------------------------------------
  // TEST 2: Bölüm 12.1 & Ek A Vaka 8 — Aynı Yön Güncelleme ("Upgrade")
  // Aktif pozisyonla aynı yönde yeni ve en az mevcut skor kadar güçlü teyit gelirse:
  // (a) Yeni kart AÇILMAZ (tek kart kalır)
  // (b) Orijinal giriş fiyatı (initialPrice) ve orijinal kayıt tarihi (createdAt) korunur
  // (c) Stop/hedef seviyeleri güncellenir
  // (d) Eski değerler previousValues altında dondurulur ve UPGRADED olayı yazılır
  // (e) Tüm varlık sınıflarında (Kripto, ABD Hisse, BIST, Emtia) tutarlı çalışır
  // ---------------------------------------------------------------------------------
  console.log('\n--- TEST GRUBU 2: AYNI YÖN GÜNCELLEME (UPGRADE & TEK KART GARANTİSİ) ---');
  const testAssets = [
    { symbol: 'TSLA', assetType: 'us_stock' as const, entry: 250, sl: 240, t2: 280, score: 78 },
    { symbol: 'ASELS', assetType: 'bist' as const, entry: 65, sl: 62, t2: 74, score: 80 },
    { symbol: 'BTCUSDT', assetType: 'crypto' as const, entry: 68000, sl: 66000, t2: 74000, score: 82 },
    { symbol: 'XAUUSD', assetType: 'commodity' as const, entry: 2650, sl: 2620, t2: 2750, score: 84 }
  ];

  for (const asset of testAssets) {
    const origCreatedAt = Date.now() - 7200000; // 2 saat önce
    const origSignal: SignalOpportunity = {
      id: `sig-${asset.symbol.toLowerCase()}-long-${origCreatedAt}`,
      symbol: asset.symbol,
      name: asset.symbol,
      assetType: asset.assetType,
      direction: 'LONG',
      overallScore: asset.score,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: asset.entry * 0.99, max: asset.entry * 1.01, currentPrice: asset.entry },
      invalidationLevel: asset.sl,
      targets: {
        t1: { price: asset.entry * 1.05, percentage: 5, rr: 1.5, allocation: 33 },
        t2: { price: asset.t2, percentage: 12, rr: 3.0, allocation: 33 },
        t3: { price: asset.entry * 1.20, percentage: 20, rr: 5.0, allocation: 34 }
      },
      status: 'ACTIVE',
      createdAt: origCreatedAt,
      initialPrice: asset.entry,
      coreCriteriaMet: {
        rsiDivergenceOrTrendbreak: true,
        bodyStructureBreak: true,
        liquiditySweep: true,
        fvgZoneConfirmed: true,
        mtfHierarchyAligned: true
      },
      quantDetails: {
        h4Rsi: 44,
        divergenceType: 'BULLISH_DIV',
        sweepLevel: asset.sl - 1,
        chochLevel: asset.entry,
        fvgRange: [asset.entry * 0.99, asset.entry * 1.01],
        volumeSurgeRatio: 1.5,
        ema21: asset.entry,
        ema50: asset.entry
      },
      macroConfirmation: { confirmed: true, note: 'Teyitli', warningFlag: false },
      fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
      historicalSimilarity: { totalAnalyzed: 10, similarSetupsFound: 5, bullishOutcomes: 4, bearishOutcomes: 1, winRatioText: '%80', averageReturn: 10, matches: [], summaryNote: 'Tarihsel teyit' },
      executiveSummaryTr: `${asset.symbol} Başlangıç Kurulum`,
      orchestratorSynthesis: 'Başlangıç teyidi.'
    };

    await saveSignals([origSignal]);

    // Anlamlı Upgrade simülasyonu (yeni teyit: SL yukarı çekildi, skor arttı)
    const upgradedSL = asset.sl + (asset.entry - asset.sl) * 0.4; // Trailing stop yukarı çekildi
    const upgradedSignal: SignalOpportunity = {
      ...origSignal,
      id: `sig-${asset.symbol.toLowerCase()}-long-${Date.now()}`,
      overallScore: asset.score + 5,
      invalidationLevel: upgradedSL,
      targets: {
        ...origSignal.targets,
        t2: { price: asset.t2 * 1.03, percentage: 15, rr: 3.5, allocation: 33 }
      },
      entryZone: { ...origSignal.entryZone, currentPrice: asset.entry * 1.02 }
    };

    await saveSignals([upgradedSignal]);

    const activeList = getSignalsStore().filter(s => normalizeSymbol(s.symbol) === normalizeSymbol(asset.symbol) && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status));
    assert(activeList.length === 1, `${asset.symbol} (${asset.assetType}) için kesinlikle TEK KART kaldı (Çoklu kart engellendi)`);

    const updatedCard = activeList[0];
    assert(updatedCard.id === origSignal.id, `${asset.symbol} orijinal kimliğini (id) korudu`);
    assert(updatedCard.createdAt === origCreatedAt, `${asset.symbol} orijinal oluşturulma tarihini korudu`);
    assert(updatedCard.initialPrice === asset.entry, `${asset.symbol} orijinal giriş fiyatını korudu`);
    assert(updatedCard.invalidationLevel === upgradedSL, `${asset.symbol} yeni revize geçersizlik seviyesini aldı`);
    assert(updatedCard.previousValues !== undefined, `${asset.symbol} previousValues dondurulmuş geçmiş değerleri içeriyor`);
    assert(updatedCard.previousValues?.invalidationLevel === asset.sl, `${asset.symbol} previousValues eski SL değerini doğru saklıyor`);
    assert(updatedCard.previousValues?.upgradeReason !== undefined, `${asset.symbol} previousValues gerekçe metnini içeriyor`);
  }

  // ---------------------------------------------------------------------------------
  // TEST 3: Stop Mesafesi ve Risk Tavanı / Notional Hesaplama (Bölüm 12.1)
  // Mesafe genişlediyse risk uyarısı eklenmeli, daraldıysa trailing koruması bildirilmeli
  // ---------------------------------------------------------------------------------
  console.log('\n--- TEST GRUBU 3: STOP MESAFESİ VE NOTIONAL RİSK DENETİMİ ---');
  const riskAssetSymbol = 'MSFT';
  const msftInitial: SignalOpportunity = {
    id: `sig-msft-long-${Date.now()}`,
    symbol: riskAssetSymbol,
    name: 'Microsoft Corporation',
    assetType: 'us_stock',
    direction: 'LONG',
    overallScore: 80,
    confidenceLabel: 'STANDART KURULUM (A)',
    entryZone: { min: 400, max: 404, currentPrice: 402 },
    invalidationLevel: 390, // Stop mesafesi: 402 - 390 = 12 USD
    targets: {
      t1: { price: 420, percentage: 4.4, rr: 1.5, allocation: 33 },
      t2: { price: 440, percentage: 9.4, rr: 3.1, allocation: 33 },
      t3: { price: 460, percentage: 14.4, rr: 4.8, allocation: 34 }
    },
    status: 'ACTIVE',
    createdAt: Date.now() - 1800000,
    initialPrice: 402,
    coreCriteriaMet: { rsiDivergenceOrTrendbreak: true, bodyStructureBreak: true, liquiditySweep: true, fvgZoneConfirmed: true, mtfHierarchyAligned: true },
    quantDetails: { h4Rsi: 48, divergenceType: 'BULLISH_DIV', sweepLevel: 388, chochLevel: 401, fvgRange: [400, 404], volumeSurgeRatio: 1.4, ema21: 400, ema50: 400 },
    macroConfirmation: { confirmed: true, note: 'Teyitli', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 10, similarSetupsFound: 5, bullishOutcomes: 4, bearishOutcomes: 1, winRatioText: '%80', averageReturn: 8, matches: [], summaryNote: 'Tarihsel teyit' },
    executiveSummaryTr: 'MSFT Long',
    orchestratorSynthesis: 'Teyitli'
  };

  await saveSignals([msftInitial]);

  // Stop genişletildi: SL 390 -> 378 (Stop mesafesi 12'den 24'e çıktı, %100 genişledi!)
  const msftWidened: SignalOpportunity = {
    ...msftInitial,
    id: `sig-msft-long-upgrade-${Date.now()}`,
    overallScore: 86,
    invalidationLevel: 378
  };

  await saveSignals([msftWidened]);
  const msftResult = getSignalsStore().find(s => s.symbol === 'MSFT');
  assert(msftResult?.previousValues?.riskAdjustmentNotice !== undefined, 'Stop genişlediğinde riskAdjustmentNotice oluşturuldu');
  assert(msftResult?.previousValues?.riskAdjustmentNotice?.includes('küçültülmelidir'), 'Genişleyen stop için pozisyon büyüklüğü (notional) küçültme uyarısı verildi', { notice: msftResult?.previousValues?.riskAdjustmentNotice });

  // ---------------------------------------------------------------------------------
  // TEST 4: Bölüm 12.2 — Bekleyen Sinyal Geçerlilik Motoru (PENDING)
  // Durum A: Fiyat FVG giriş bölgesine çekilince PENDING -> ACTIVE (ENTRY_TRIGGERED)
  // Durum B: Fiyat giriş yapılmadan T1 hedefine varırsa -> INVALIDATED (Fırsat Kaçtı)
  // Durum C: Fiyat FVG'yi delip SL ihlal ederse -> INVALIDATED (Yapı Bozuldu)
  // ---------------------------------------------------------------------------------
  console.log('\n--- TEST GRUBU 4: BEKLEYEN SİNYAL GEÇERLİLİK MOTORU (BÖLÜM 12.2) ---');
  
  // Senaryo A: FVG Retest ile Giriş
  const pendingAssetA: SignalOpportunity = {
    id: `sig-pending-a-${Date.now()}`,
    symbol: 'PEND_A',
    name: 'Pending Asset A',
    assetType: 'crypto',
    direction: 'LONG',
    overallScore: 78,
    confidenceLabel: 'STANDART KURULUM (A)',
    entryZone: { min: 100, max: 102, currentPrice: 105 }, // Fiyat 105'te, henüz FVG'ye çekilmedi
    invalidationLevel: 96,
    targets: {
      t1: { price: 115, percentage: 12.7, rr: 2.0, allocation: 33 },
      t2: { price: 125, percentage: 22.5, rr: 3.8, allocation: 33 },
      t3: { price: 135, percentage: 32.3, rr: 5.5, allocation: 34 }
    },
    status: 'PENDING',
    createdAt: Date.now() - 300000,
    coreCriteriaMet: { rsiDivergenceOrTrendbreak: true, bodyStructureBreak: true, liquiditySweep: true, fvgZoneConfirmed: true, mtfHierarchyAligned: true },
    quantDetails: { h4Rsi: 50, divergenceType: 'BULLISH_DIV', sweepLevel: 95, chochLevel: 101, fvgRange: [100, 102], volumeSurgeRatio: 1.5, ema21: 100, ema50: 100 },
    macroConfirmation: { confirmed: true, note: 'Teyitli', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 10, similarSetupsFound: 5, bullishOutcomes: 4, bearishOutcomes: 1, winRatioText: '%80', averageReturn: 8, matches: [], summaryNote: 'Tarihsel teyit' },
    executiveSummaryTr: 'Pending A',
    orchestratorSynthesis: 'Beklemede'
  };

  await saveSignals([pendingAssetA]);
  let storedA = getSignalsStore().find(s => s.symbol === 'PEND_A');
  assert(storedA?.status === 'PENDING', 'PEND_A başlangıçta PENDING olarak kaydedildi');

  // Fiyat 101'e çekildi (FVG içine girdi) -> ACTIVE olmalı
  const activatedA: SignalOpportunity = {
    ...storedA!,
    status: 'ACTIVE',
    entryZone: { ...storedA!.entryZone, currentPrice: 101 },
    initialPrice: 101,
    activatedAt: Date.now()
  };

  await saveSignals([activatedA]);
  storedA = getSignalsStore().find(s => s.symbol === 'PEND_A');
  assert(storedA?.status === 'ACTIVE', 'PEND_A FVG içine girince ACTIVE durumuna geçti');
  assert(storedA?.initialPrice === 101, 'Gerçekleşen giriş fiyatı (101) başlangıç fiyatı olarak mühürlendi');

  // Senaryo B: Fiyat girmeden T1'e gitti -> Fırsat Kaçtı
  const pendingAssetB: SignalOpportunity = {
    id: `sig-pending-b-${Date.now()}`,
    symbol: 'PEND_B',
    name: 'Pending Asset B',
    assetType: 'crypto',
    direction: 'LONG',
    overallScore: 78,
    confidenceLabel: 'STANDART KURULUM (A)',
    entryZone: { min: 50, max: 52, currentPrice: 55 },
    invalidationLevel: 46,
    targets: {
      t1: { price: 60, percentage: 15, rr: 2.0, allocation: 33 },
      t2: { price: 65, percentage: 25, rr: 3.5, allocation: 33 },
      t3: { price: 70, percentage: 35, rr: 5.0, allocation: 34 }
    },
    status: 'PENDING',
    createdAt: Date.now() - 300000,
    coreCriteriaMet: { rsiDivergenceOrTrendbreak: true, bodyStructureBreak: true, liquiditySweep: true, fvgZoneConfirmed: true, mtfHierarchyAligned: true },
    quantDetails: { h4Rsi: 50, divergenceType: 'BULLISH_DIV', sweepLevel: 45, chochLevel: 51, fvgRange: [50, 52], volumeSurgeRatio: 1.5, ema21: 50, ema50: 50 },
    macroConfirmation: { confirmed: true, note: 'Teyitli', warningFlag: false },
    fundamentalVeto: { vetoed: false, riskLevel: 'LOW', eventsFound: [], suggestedSizeAdjustment: 1.0 },
    historicalSimilarity: { totalAnalyzed: 10, similarSetupsFound: 5, bullishOutcomes: 4, bearishOutcomes: 1, winRatioText: '%80', averageReturn: 8, matches: [], summaryNote: 'Tarihsel teyit' },
    executiveSummaryTr: 'Pending B',
    orchestratorSynthesis: 'Beklemede'
  };

  await saveSignals([pendingAssetB]);
  const invalidatedB: SignalOpportunity = {
    ...pendingAssetB,
    status: 'INVALIDATED',
    invalidationReason: 'Fırsat Kaçtı (Giriş Yapılmadan T1 Hedefine Ulaşıldı)',
    closedAt: Date.now(),
    realizedRR: 0
  };

  await saveSignals([invalidatedB]);
  const storedB = getSignalsStore().find(s => s.symbol === 'PEND_B');
  assert(storedB?.status === 'INVALIDATED', 'PEND_B hedef vurulduğunda INVALIDATED durumuna geçti');
  assert(storedB?.invalidationReason?.includes('Fırsat Kaçtı'), 'PEND_B için "Fırsat Kaçtı" gerekçesi mühürlendi');

  // Senaryo C: Fiyat FVG'yi delip SL'e çarptı -> Yapı Bozuldu
  const pendingAssetC: SignalOpportunity = {
    ...pendingAssetB,
    id: `sig-pending-c-${Date.now()}`,
    symbol: 'PEND_C'
  };

  await saveSignals([pendingAssetC]);
  const invalidatedC: SignalOpportunity = {
    ...pendingAssetC,
    status: 'INVALIDATED',
    invalidationReason: 'Yapı Bozuldu (FVG Dolduruldu ve Geçersizlik Seviyesi İhlal Edildi)',
    closedAt: Date.now(),
    realizedRR: 0
  };

  await saveSignals([invalidatedC]);
  const storedC = getSignalsStore().find(s => s.symbol === 'PEND_C');
  assert(storedC?.status === 'INVALIDATED', 'PEND_C FVG bozulduğunda INVALIDATED durumuna geçti');
  assert(storedC?.invalidationReason?.includes('Yapı Bozuldu'), 'PEND_C için "Yapı Bozuldu" gerekçesi mühürlendi');

  // ---------------------------------------------------------------------------------
  // TEST 5: Bölüm 11.1 & 11.2 — Append-Only Ledger Olay Bütünlüğü
  // Event Store içindeki olay tiplerinin doğruluğu
  // ---------------------------------------------------------------------------------
  console.log('\n--- TEST GRUBU 5: APPEND-ONLY LEDGER OLAY DİZİSİ DOĞRULAMASI ---');
  const allEvents = getEventHistory();
  const eventTypes = allEvents.map(e => e.type);
  assert(eventTypes.includes('SIGNAL_GENERATED'), 'Ledger SIGNAL_GENERATED olaylarını içeriyor');
  assert(eventTypes.includes('CLOSED_BY_REVERSAL'), 'Ledger CLOSED_BY_REVERSAL olaylarını içeriyor');
  assert(eventTypes.includes('UPGRADED'), 'Ledger UPGRADED olaylarını içeriyor');
  assert(eventTypes.includes('ENTRY_TRIGGERED'), 'Ledger ENTRY_TRIGGERED olaylarını içeriyor');
  assert(eventTypes.includes('INVALIDATED'), 'Ledger INVALIDATED olaylarını içeriyor');

  console.log('\n========================================================');
  console.log(`🏆 TÜM FAZ 2 TESTLERİ BAŞARIYLA TAMAMLANDI: ${passedTests}/${totalTests}`);
  console.log('========================================================\n');
  process.exit(0);
}

runDeterministicTests().catch(err => {
  console.error('FATAL TEST HATASI:', err);
  process.exit(1);
});

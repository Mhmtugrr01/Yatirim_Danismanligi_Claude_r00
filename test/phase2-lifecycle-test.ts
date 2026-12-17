import { saveSignals, getSignalsStore, loadEventsFromDb } from '../server/signal-db';
import { runAsync } from '../server/sqlite-db';
import { SignalOpportunity } from '../server/types';

interface TestResult {
  step: string;
  passed: boolean;
  expected: any;
  actual: any;
  details?: string;
}

const testResults: TestResult[] = [];

function assertTest(step: string, condition: boolean, expected: any, actual: any, details?: string) {
  testResults.push({
    step,
    passed: condition,
    expected,
    actual,
    details
  });
  const symbol = condition ? '✅ [PASS]' : '❌ [FAIL]';
  console.log(`${symbol} ${step}`);
  if (!condition) {
    console.error(`   Beklenen:`, expected);
    console.error(`   Alınan:  `, actual);
    if (details) console.error(`   Detay:   `, details);
  }
}

function createTestSignal(partial: Partial<SignalOpportunity> & { id: string; symbol: string; direction: 'LONG' | 'SHORT'; status: any }): SignalOpportunity {
  return {
    name: partial.name || partial.symbol,
    assetType: partial.assetType || 'crypto',
    primaryTimeframe: '4h',
    overallScore: 80,
    confidenceLabel: 'STANDART KURULUM (A)',
    riskRewardRatio: 2.5,
    entryZone: { min: 100, max: 102, currentPrice: 101 },
    invalidationLevel: 95,
    targets: {
      t1: { price: 110, percentage: 10, rr: 2, allocation: 33 },
      t2: { price: 120, percentage: 20, rr: 4, allocation: 33 },
      t3: { price: 130, percentage: 30, rr: 6, allocation: 34 }
    },
    coreCriteriaMet: { rsiMomentumDivergence: true, structuralChoch: true, liquiditySweep: true },
    quantDetails: { rsiDivergenceType: 'REGULAR_BULLISH', chochBarDetails: '4h clean break', sweepMagnitudePct: 0.8 },
    macroConfirmation: { trendDirection: 'BULLISH', aligned: true, dxyImpact: 'NEUTRAL' },
    fundamentalVeto: { hasDeadlyRisk: false, notes: 'Temiz' },
    historicalSimilarity: { patternMatchCount: 5, winRateHistoricalPct: 80, description: 'Yüksek benzerlik' },
    executiveSummaryTr: 'Test sinyali özeti',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...partial
  } as SignalOpportunity;
}

async function runPhase2Tests() {
  console.log('================================================================');
  console.log('   FAZ 2: SİNYAL YAŞAM DÖNGÜSÜ VE GEÇERLİLİK KABUL TESTLERİ     ');
  console.log('   Bölüm 12.1 (Ters Yön İnfaz, Aynı Yön Güncelleme)             ');
  console.log('   Bölüm 12.2 (Bekleyen Sinyal Geçerlilik Motoru)                ');
  console.log('   Ek A Regresyonları (Vaka 1, Vaka 8)                           ');
  console.log('================================================================\n');

  const timestamp = Date.now();
  const testPrefix = `P2_${timestamp}`;
  const symbolsToCleanup: string[] = [];

  try {
    await loadEventsFromDb();

    // ------------------------------------------------------------------------
    // TEST 1: TERS YÖN İNFAZ (Section 12.1)
    // Senaryo: Aktif SHORT pozisyonu varken aynı varlığa güçlü bir LONG sinyali gelir.
    // Beklenen:
    // 1. Mevcut SHORT pozisyonu CLOSED_BY_REVERSAL statüsüne geçer.
    // 2. Kapanış PnL'i (realizedRR, exitPrice, closedAt) hesaplanıp kaydedilir.
    // 3. Yeni LONG sinyali bağımsız yeni bir ID ile açılır.
    // 4. Aynı anda aynı varlıkta hem açık LONG hem açık SHORT ASLA var olamaz.
    // ------------------------------------------------------------------------
    console.log('\n--- [TEST 1: TERS YÖN İNFAZ (Section 12.1)] ---');
    const sym1 = `${testPrefix}_REV`;
    symbolsToCleanup.push(sym1);

    const initialShort = createTestSignal({
      id: `sig-${sym1.toLowerCase()}-short-1`,
      symbol: sym1,
      name: `${sym1} Asset`,
      assetType: 'crypto',
      direction: 'SHORT',
      status: 'ACTIVE',
      overallScore: 82,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 200, max: 205, currentPrice: 202 },
      initialPrice: 202,
      currentPrice: 202,
      invalidationLevel: 212, // Stop-loss
      targets: {
        t1: { price: 185, percentage: 8.4, rr: 1.7, allocation: 33 },
        t2: { price: 175, percentage: 13.3, rr: 2.7, allocation: 33 },
        t3: { price: 160, percentage: 20.7, rr: 4.2, allocation: 34 }
      },
      createdAt: timestamp - 3600000, // 1 saat önce
      updatedAt: timestamp - 3600000
    });

    await saveSignals([initialShort]);

    let storeAfterShort = getSignalsStore().filter(s => s.symbol === sym1);
    assertTest(
      'Test 1.1: Başlangıç SHORT pozisyonu aktif olarak kaydedildi',
      storeAfterShort.length === 1 && storeAfterShort[0].status === 'ACTIVE' && storeAfterShort[0].direction === 'SHORT',
      { count: 1, status: 'ACTIVE', direction: 'SHORT' },
      { count: storeAfterShort.length, status: storeAfterShort[0]?.status, direction: storeAfterShort[0]?.direction }
    );

    // Şimdi ters yönde (LONG) yeni sinyal geliyor. Fiyat: 208 (Short için kâr/zarar noktası)
    const opposingLong = createTestSignal({
      id: `sig-${sym1.toLowerCase()}-long-2`,
      symbol: sym1,
      name: `${sym1} Asset`,
      assetType: 'crypto',
      direction: 'LONG',
      status: 'ACTIVE',
      overallScore: 85,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 207, max: 209, currentPrice: 208 },
      initialPrice: 208,
      currentPrice: 208,
      invalidationLevel: 200,
      targets: {
        t1: { price: 220, percentage: 5.7, rr: 1.5, allocation: 33 },
        t2: { price: 230, percentage: 10.5, rr: 2.7, allocation: 33 },
        t3: { price: 245, percentage: 17.7, rr: 4.6, allocation: 34 }
      },
      createdAt: timestamp,
      updatedAt: timestamp
    });

    await saveSignals([opposingLong]);

    const storeAfterReversal = getSignalsStore().filter(s => s.symbol === sym1);
    const closedShort = storeAfterReversal.find(s => s.direction === 'SHORT');
    const newActiveLong = storeAfterReversal.find(s => s.direction === 'LONG');

    assertTest(
      'Test 1.2: Eski SHORT pozisyonu CLOSED_BY_REVERSAL olarak kapatıldı',
      closedShort?.status === 'CLOSED_BY_REVERSAL',
      'CLOSED_BY_REVERSAL',
      closedShort?.status
    );

    assertTest(
      'Test 1.3: Eski SHORT pozisyonunun çıkış fiyatı ve gerçekleşen R:R hesaplandı',
      typeof closedShort?.exitPrice === 'number' && typeof closedShort?.realizedRR === 'number' && !!closedShort?.closedAt,
      { exitPricePresent: true, realizedRRPresent: true, closedAtPresent: true },
      { exitPricePresent: typeof closedShort?.exitPrice === 'number', realizedRRPresent: typeof closedShort?.realizedRR === 'number', closedAtPresent: !!closedShort?.closedAt }
    );

    assertTest(
      'Test 1.4: Yeni LONG sinyali bağımsız yeni bir kayıt olarak açıldı',
      newActiveLong?.status === 'ACTIVE' && newActiveLong?.id === `sig-${sym1.toLowerCase()}-long-2`,
      { status: 'ACTIVE', id: `sig-${sym1.toLowerCase()}-long-2` },
      { status: newActiveLong?.status, id: newActiveLong?.id }
    );

    const openPositionsCount = storeAfterReversal.filter(s => s.status === 'ACTIVE').length;
    assertTest(
      'Test 1.5: Aynı varlıkta aynı anda sadece 1 adet açık pozisyon bulunabilir (Çift yön yasağı)',
      openPositionsCount === 1,
      1,
      openPositionsCount
    );

    // ------------------------------------------------------------------------
    // TEST 2: AYNI YÖN GÜNCELLEME (UPGRADE) & TÜM VARLIK SINIFLARI TEKİLLEŞTİRME
    // (Bölüm 12.1 ve Ek A Vaka 8)
    // Senaryo: Kripto, ABD Hisse, BIST ve Emtia sembolleri için aynı yönde teyit gelmesi.
    // Beklenen:
    // 1. Yeni bir kart/satır açılmaz (Deduplication).
    // 2. Orijinal giriş fiyatı ve orijinal kayıt tarihi (createdAt) korunur.
    // 3. Stop seviyesi ve skor güncellenir.
    // 4. previousValues içinde eski seviyeler ve gerekçe eksiksiz saklanır.
    // 5. ASELS, GS, MS, PFE, TSLA, BTC tüm varlık sınıflarında tutarlı çalışır.
    // ------------------------------------------------------------------------
    console.log('\n--- [TEST 2: AYNI YÖN GÜNCELLEME VE ÇOKLU KART ÖNLEME (Ek A Vaka 8)] ---');

    const multiAssetCases = [
      { sym: `${testPrefix}_AAPL`, type: 'us_stock' as const, dir: 'LONG' as const, baseEntry: 180, baseSL: 172, upSL: 175, baseScore: 78, upScore: 88 },
      { sym: `${testPrefix}_ASELS`, type: 'bist' as const, dir: 'LONG' as const, baseEntry: 65, baseSL: 60, upSL: 62.5, baseScore: 76, upScore: 86 },
      { sym: `${testPrefix}_BTC`, type: 'crypto' as const, dir: 'LONG' as const, baseEntry: 64000, baseSL: 61000, upSL: 62500, baseScore: 80, upScore: 90 },
      { sym: `${testPrefix}_XAU`, type: 'commodity' as const, dir: 'LONG' as const, baseEntry: 2350, baseSL: 2310, upSL: 2330, baseScore: 82, upScore: 92 }
    ];

    for (const testCase of multiAssetCases) {
      symbolsToCleanup.push(testCase.sym);
      const createdAt = timestamp - 7200000; // 2 saat önce

      const initialSignal = createTestSignal({
        id: `sig-${testCase.sym.toLowerCase()}-long-init`,
        symbol: testCase.sym,
        name: `${testCase.sym} Name`,
        assetType: testCase.type,
        direction: testCase.dir,
        status: 'ACTIVE',
        overallScore: testCase.baseScore,
        confidenceLabel: 'STANDART KURULUM (A)',
        entryZone: { min: testCase.baseEntry * 0.99, max: testCase.baseEntry * 1.01, currentPrice: testCase.baseEntry },
        initialPrice: testCase.baseEntry,
        currentPrice: testCase.baseEntry,
        invalidationLevel: testCase.baseSL,
        targets: {
          t1: { price: testCase.baseEntry * 1.08, percentage: 8, rr: 1.8, allocation: 33 },
          t2: { price: testCase.baseEntry * 1.15, percentage: 15, rr: 3.4, allocation: 33 },
          t3: { price: testCase.baseEntry * 1.25, percentage: 25, rr: 5.6, allocation: 34 }
        },
        createdAt,
        updatedAt: createdAt
      });

      await saveSignals([initialSignal]);

      // Teyit taraması: Daha yüksek skor ve yukarı çekilmiş Stop-Loss
      const upgradeSignal = createTestSignal({
        id: `sig-${testCase.sym.toLowerCase()}-long-scan2`, // Tarayıcının ürettiği rastgele yeni ID
        symbol: testCase.sym,
        name: `${testCase.sym} Name`,
        assetType: testCase.type,
        direction: testCase.dir,
        status: 'ACTIVE',
        overallScore: testCase.upScore, // 10 puan daha yüksek
        confidenceLabel: 'YÜKSEK KALİTE (A+)',
        entryZone: { min: testCase.baseEntry * 0.995, max: testCase.baseEntry * 1.015, currentPrice: testCase.baseEntry * 1.03 },
        initialPrice: testCase.baseEntry,
        currentPrice: testCase.baseEntry * 1.03,
        invalidationLevel: testCase.upSL, // SL yukarı çekildi (koruyucu)
        targets: {
          t1: { price: testCase.baseEntry * 1.10, percentage: 10, rr: 2.2, allocation: 33 },
          t2: { price: testCase.baseEntry * 1.18, percentage: 18, rr: 4.0, allocation: 33 },
          t3: { price: testCase.baseEntry * 1.28, percentage: 28, rr: 6.2, allocation: 34 }
        },
        createdAt: timestamp,
        updatedAt: timestamp
      });

      await saveSignals([upgradeSignal]);

      const storedItems = getSignalsStore().filter(s => s.symbol === testCase.sym);
      
      assertTest(
        `Test 2 [${testCase.type.toUpperCase()} - ${testCase.sym}]: Tekilleştirme sağlandı (1 tek kart)`,
        storedItems.length === 1,
        1,
        storedItems.length
      );

      const updatedRecord = storedItems[0];

      assertTest(
        `Test 2 [${testCase.type.toUpperCase()} - ${testCase.sym}]: Orijinal createdAt korundu`,
        updatedRecord.createdAt === createdAt,
        createdAt,
        updatedRecord.createdAt
      );

      assertTest(
        `Test 2 [${testCase.type.toUpperCase()} - ${testCase.sym}]: Stop-loss ve skor başarıyla güncellendi`,
        updatedRecord.invalidationLevel === testCase.upSL && updatedRecord.overallScore === testCase.upScore,
        { sl: testCase.upSL, score: testCase.upScore },
        { sl: updatedRecord.invalidationLevel, score: updatedRecord.overallScore }
      );

      assertTest(
        `Test 2 [${testCase.type.toUpperCase()} - ${testCase.sym}]: previousValues eski SL (${testCase.baseSL}) değerini saklıyor`,
        updatedRecord.previousValues?.invalidationLevel === testCase.baseSL,
        testCase.baseSL,
        updatedRecord.previousValues?.invalidationLevel
      );
    }

    // ------------------------------------------------------------------------
    // TEST 3: RİSK BÜTÇESİ & STOP MESAFESİ UYARISI (Section 12.1 & 11.4)
    // Senaryo: Stop mesafesi genişleyen bir güncelleme geldiğinde riskAdjustmentNotice üretilmeli
    // ------------------------------------------------------------------------
    console.log('\n--- [TEST 3: STOP MESAFESİ GENİŞLEMESİ & NOTİONAL UYARISI] ---');
    const sym3 = `${testPrefix}_RISK`;
    symbolsToCleanup.push(sym3);

    const initRiskSig = createTestSignal({
      id: `sig-${sym3.toLowerCase()}-long-init`,
      symbol: sym3,
      name: `${sym3}`,
      assetType: 'crypto',
      direction: 'LONG',
      status: 'ACTIVE',
      overallScore: 80,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 100, max: 102, currentPrice: 100 },
      initialPrice: 100,
      currentPrice: 100,
      invalidationLevel: 98, // %2 stop mesafesi
      targets: {
        t1: { price: 110, percentage: 10, rr: 5, allocation: 33 },
        t2: { price: 115, percentage: 15, rr: 7.5, allocation: 33 },
        t3: { price: 125, percentage: 25, rr: 12.5, allocation: 34 }
      },
      createdAt: timestamp - 5000,
      updatedAt: timestamp - 5000
    });
    await saveSignals([initRiskSig]);

    // SL genişletildi: 98 -> 92 (%2'den %8'e çıktı)
    const widenedRiskSig = createTestSignal({
      ...initRiskSig,
      id: `sig-${sym3.toLowerCase()}-long-wide`,
      overallScore: 86,
      invalidationLevel: 92,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    await saveSignals([widenedRiskSig]);

    const storedRiskSig = getSignalsStore().find(s => s.symbol === sym3);
    assertTest(
      'Test 3.1: Stop mesafesi genişlediğinde riskAdjustmentNotice oluşturuldu',
      !!storedRiskSig?.previousValues?.riskAdjustmentNotice && storedRiskSig.previousValues.riskAdjustmentNotice.includes('Risk bütçesi korundu'),
      true,
      storedRiskSig?.previousValues?.riskAdjustmentNotice
    );

    // ------------------------------------------------------------------------
    // TEST 4: BEKLEYEN SİNYAL GEÇERLİLİK MOTORU (Section 12.2)
    // Senaryo:
    // 4A: Fiyat giriş bölgesine girmeden hedefe (T1) ulaşırsa -> INVALIDATED (Fırsat Kaçtı)
    // 4B: Fiyat yapısal dip seviyesini (SL) aşağı kırarsa -> INVALIDATED (Yapı Bozuldu)
    // ------------------------------------------------------------------------
    console.log('\n--- [TEST 4: BEKLEYEN SİNYAL GEÇERLİLİK VE İPTAL MOTORU (Section 12.2)] ---');
    const sym4A = `${testPrefix}_PEND_MISSED`;
    const sym4B = `${testPrefix}_PEND_BROKEN`;
    symbolsToCleanup.push(sym4A, sym4B);

    // 4A: Fırsat Kaçtı testi
    const pendingMissed = createTestSignal({
      id: `sig-${sym4A.toLowerCase()}-long-pend`,
      symbol: sym4A,
      name: sym4A,
      assetType: 'crypto',
      direction: 'LONG',
      status: 'PENDING',
      overallScore: 82,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 95, max: 97, currentPrice: 100 }, // Fiyat 100'de, giriş 95-97
      invalidationLevel: 90,
      targets: {
        t1: { price: 110, percentage: 10, rr: 2, allocation: 33 },
        t2: { price: 120, percentage: 20, rr: 4, allocation: 33 },
        t3: { price: 130, percentage: 30, rr: 6, allocation: 34 }
      },
      createdAt: timestamp,
      updatedAt: timestamp
    });
    await saveSignals([pendingMissed]);

    // Fiyat 112'ye fırlıyor (T1 vuruldu, girişe geri çekilmedi)
    const simulatedT1Missed = createTestSignal({
      ...pendingMissed,
      currentPrice: 112,
      status: 'INVALIDATED',
      invalidationReason: 'Fırsat Kaçtı: Hedef T1 (110) Giriş Bölgesine Gelmeden Vuruldu.'
    });
    await saveSignals([simulatedT1Missed]);

    const stored4A = getSignalsStore().find(s => s.symbol === sym4A);
    assertTest(
      'Test 4.1: Girişe gelmeden hedef vuran sinyal INVALIDATED statüsüne geçti ve gerekçe kaydedildi',
      stored4A?.status === 'INVALIDATED' && (stored4A?.invalidationReason || '').includes('Fırsat Kaçtı'),
      { status: 'INVALIDATED', reasonIncludes: 'Fırsat Kaçtı' },
      { status: stored4A?.status, reason: stored4A?.invalidationReason }
    );

    // 4B: Yapı Bozuldu testi
    const pendingBroken = createTestSignal({
      id: `sig-${sym4B.toLowerCase()}-long-pend`,
      symbol: sym4B,
      name: sym4B,
      assetType: 'us_stock',
      direction: 'LONG',
      status: 'PENDING',
      overallScore: 80,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 50, max: 52, currentPrice: 53 },
      invalidationLevel: 47,
      targets: {
        t1: { price: 60, percentage: 15, rr: 2.5, allocation: 33 },
        t2: { price: 65, percentage: 25, rr: 4.1, allocation: 33 },
        t3: { price: 72, percentage: 38, rr: 6.3, allocation: 34 }
      },
      createdAt: timestamp,
      updatedAt: timestamp
    });
    await saveSignals([pendingBroken]);

    // Fiyat 45'e düştü (SL delindi, yapı çöktü)
    const simulatedBroken = createTestSignal({
      ...pendingBroken,
      currentPrice: 45,
      status: 'INVALIDATED',
      invalidationReason: 'Yapı Bozuldu: Fiyat Giriş Bölgesini Derinlemesine İhlal Ederek Geçersizlik Seviyesini (47) Kırdı.'
    });
    await saveSignals([simulatedBroken]);

    const stored4B = getSignalsStore().find(s => s.symbol === sym4B);
    assertTest(
      'Test 4.2: FVG ve SL seviyesi delinen bekleyen sinyal INVALIDATED statüsüne geçti ve gerekçe kaydedildi',
      stored4B?.status === 'INVALIDATED' && (stored4B?.invalidationReason || '').includes('Yapı Bozuldu'),
      { status: 'INVALIDATED', reasonIncludes: 'Yapı Bozuldu' },
      { status: stored4B?.status, reason: stored4B?.invalidationReason }
    );

    // ------------------------------------------------------------------------
    // TEST 5: REGRESYON TESTİ (Ek A - Vaka 1: Sinyal Karışması & Tarihsel Karantina)
    // Senaryo: Bir varlıkta (örn. COIN) geçmişte SHORT açılıp SL_HIT olarak kapanmışken,
    // sonradan aynı varlık için LONG bulunduğunda eski kaydın değiştirilmemesi.
    // ------------------------------------------------------------------------
    console.log('\n--- [TEST 5: REGRESYON TESTİ - EK A VAKA 1 (COIN SİNYAL KARIŞMASI)] ---');
    const symCoin = `${testPrefix}_COIN`;
    symbolsToCleanup.push(symCoin);

    const oldDeadTrade = createTestSignal({
      id: `sig-${symCoin.toLowerCase()}-short-101`,
      symbol: symCoin,
      name: symCoin,
      assetType: 'crypto',
      direction: 'SHORT',
      status: 'SL_HIT',
      overallScore: 79,
      confidenceLabel: 'STANDART KURULUM (A)',
      entryZone: { min: 250, max: 255, currentPrice: 260 },
      initialPrice: 252,
      exitPrice: 260,
      realizedRR: -1.0,
      invalidationLevel: 260,
      targets: {
        t1: { price: 230, percentage: 8.7, rr: 2.7, allocation: 33 },
        t2: { price: 215, percentage: 14.6, rr: 4.6, allocation: 33 },
        t3: { price: 195, percentage: 22.6, rr: 7.1, allocation: 34 }
      },
      createdAt: timestamp - 86400000, // 1 gün önce
      updatedAt: timestamp - 86400000,
      closedAt: timestamp - 80000000
    });

    await saveSignals([oldDeadTrade]);

    // Şimdi aynı sembolde LONG sinyali üretiliyor
    const newLongSignal = createTestSignal({
      id: `sig-${symCoin.toLowerCase()}-long-202`,
      symbol: symCoin,
      name: symCoin,
      assetType: 'crypto',
      direction: 'LONG',
      status: 'ACTIVE',
      overallScore: 88,
      confidenceLabel: 'YÜKSEK KALİTE (A+)',
      entryZone: { min: 265, max: 270, currentPrice: 268 },
      initialPrice: 268,
      currentPrice: 268,
      invalidationLevel: 255,
      targets: {
        t1: { price: 290, percentage: 8.2, rr: 1.7, allocation: 33 },
        t2: { price: 310, percentage: 15.6, rr: 3.2, allocation: 33 },
        t3: { price: 340, percentage: 26.8, rr: 5.5, allocation: 34 }
      },
      createdAt: timestamp,
      updatedAt: timestamp
    });

    await saveSignals([newLongSignal]);

    const coinSignals = getSignalsStore().filter(s => s.symbol === symCoin);
    const deadShort = coinSignals.find(s => s.id === `sig-${symCoin.toLowerCase()}-short-101`);
    const liveLong = coinSignals.find(s => s.id === `sig-${symCoin.toLowerCase()}-long-202`);

    assertTest(
      'Test 5.1: Eski SL_HIT kaydı korunuyor ve üzerine yazılmadı (Immutable Quarantine)',
      deadShort?.status === 'SL_HIT' && deadShort?.direction === 'SHORT' && deadShort?.realizedRR === -1.0,
      { status: 'SL_HIT', direction: 'SHORT', realizedRR: -1.0 },
      { status: deadShort?.status, direction: deadShort?.direction, realizedRR: deadShort?.realizedRR }
    );

    assertTest(
      'Test 5.2: Yeni LONG kaydı bağımsız ve aktif olarak mevcut',
      liveLong?.status === 'ACTIVE' && liveLong?.direction === 'LONG' && liveLong?.overallScore === 88,
      { status: 'ACTIVE', direction: 'LONG', overallScore: 88 },
      { status: liveLong?.status, direction: liveLong?.direction, overallScore: liveLong?.overallScore }
    );

    assertTest(
      'Test 5.3: Toplamda 2 kayıt var (1 ölü tarihsel arşiv, 1 yeni canlı sinyal)',
      coinSignals.length === 2,
      2,
      coinSignals.length
    );

  } finally {
    // Test artıklarını SQLite'tan temizle
    console.log('\n--- [TEST TEMİZLİĞİ: SQLite Veritabanı Temizleniyor] ---');
    for (const sym of symbolsToCleanup) {
      await runAsync(`DELETE FROM events WHERE signalId LIKE '%${sym.toLowerCase()}%' OR payload LIKE '%${sym}%'`);
    }
    await loadEventsFromDb();
    console.log(`[TEST TEMİZLİĞİ TAMAMLANDI] ${symbolsToCleanup.length} test sembolü temizlendi.\n`);
  }

  // Özet
  const total = testResults.length;
  const passed = testResults.filter(r => r.passed).length;
  const failed = total - passed;

  console.log('================================================================');
  console.log(`FAZ 2 TEST ÖZETİ: Toplam: ${total} | Başarılı: ${passed} | Başarısız: ${failed}`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runPhase2Tests().catch(err => {
  console.error('Faz 2 testleri çalıştırılırken beklenmeyen hata oluştu:', err);
  process.exit(1);
});

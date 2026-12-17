import { DeterministicBacktestEngine } from './backtest-engine';
import { validateCandleQuality } from './data-quality-guard';
import { getLiveAssetCandles } from './market-data';

async function runQuantitativeSuite() {
  console.log('========================================================================================================');
  console.log('OLYMPUS PROFESYONEL KANTİTATİF STANDART DOĞRULAMA MOTORU (KANIT SUITE)');
  console.log('========================================================================================================\n');

  // ====================================================================================
  // TEST 1: VERİ KALİTESİ VE ANOMALİ TESPİT KATMANI (Madde 3)
  // ====================================================================================
  console.log('[TEST 1] VERİ KALİTESİ & ANOMALİ TESPİT TESTİ:');
  console.log('--------------------------------------------------------------------------------------------------------');

  // 1.1 Anormal Bad-Tick Glitch Testi
  const syntheticGlitchCandles = [
    { time: 1000, open: 100, high: 105, low: 98, close: 102, volume: 1000 },
    { time: 2000, open: 102, high: 106, low: 100, close: 104, volume: 1100 },
    { time: 3000, open: 104, high: 220, low: 104, close: 215, volume: 50 }, // +%106 Bad Tick
    { time: 4000, open: 105, high: 107, low: 102, close: 105, volume: 1200 },
  ];
  // 20 bara tamamlayalım
  for (let i = 5; i <= 25; i++) {
    syntheticGlitchCandles.push({ time: i * 1000, open: 105, high: 107, low: 103, close: 105, volume: 1000 });
  }

  const glitchResult = validateCandleQuality(syntheticGlitchCandles, { symbol: 'TEST-GLITCH', assetType: 'us_stock' });
  console.log(`- 1.1 Bad-Tick Sıçrama Tespiti: ${glitchResult.passed ? 'BAŞARISIZ' : 'BAŞARILI (YAKALANDI)'}`);
  console.log(`  Gerekçe: ${glitchResult.rejectedReason}`);

  // 1.2 Donmuş / Bayat Veri Testi
  const syntheticFrozenCandles = [];
  for (let i = 1; i <= 25; i++) {
    syntheticFrozenCandles.push({ time: i * 1000, open: 50.0, high: 50.0, low: 50.0, close: 50.0, volume: 0 });
  }
  const frozenResult = validateCandleQuality(syntheticFrozenCandles, { symbol: 'TEST-FROZEN', assetType: 'crypto' });
  console.log(`\n- 1.2 Donmuş API Verisi Tespiti: ${frozenResult.passed ? 'BAŞARISIZ' : 'BAŞARILI (YAKALANDI)'}`);
  console.log(`  Gerekçe: ${frozenResult.rejectedReason}\n`);

  // ====================================================================================
  // TEST 2: GERÇEK GEÇMİŞ VERİ ÜZERİNDE DETERMINISTIC BACKTEST & DPM ÇIKIŞ KARŞILAŞTIRMASI
  // ====================================================================================
  console.log('--------------------------------------------------------------------------------------------------------');
  console.log('[TEST 2] GERÇEK GEÇMİŞ VERİ İLE BACKTEST MOTORU: DPM ÖNCESİ (STATİK) vs DPM SONRASI (DİNAMİK ÇIKIŞ):');
  console.log('--------------------------------------------------------------------------------------------------------');

  const testAssets = [
    { symbol: 'BTC-USD', name: 'Bitcoin', assetType: 'crypto' as const, basePrice: 64000, dailyVolumeMillions: 500, sectorOrCategory: 'Layer-1' },
    { symbol: 'AAPL', name: 'Apple', assetType: 'us_stock' as const, basePrice: 220, dailyVolumeMillions: 1000, sectorOrCategory: 'Tech' },
    { symbol: 'THYAO.IS', name: 'THY', assetType: 'bist' as const, basePrice: 300, dailyVolumeMillions: 50, sectorOrCategory: 'Aviation' },
    { symbol: 'GC=F', name: 'Gold', assetType: 'commodity' as const, basePrice: 2500, dailyVolumeMillions: 800, sectorOrCategory: 'Precious Metals' }
  ];

  for (const asset of testAssets) {
    try {
      const d1 = await getLiveAssetCandles(asset, '1d', 120);
      const h4 = await getLiveAssetCandles(asset, '4h', 150);

      // 1. DPM Öncesi (Statik SL / TP çıkışı)
      const staticResult = DeterministicBacktestEngine.runSingleAssetBacktest(
        asset.symbol,
        asset.assetType,
        d1,
        h4,
        undefined,
        { minPotentialReturnPct: 5, commissionBps: 10, slippageBps: 5, enableActiveDpmExit: false }
      );

      // 2. DPM Sonrası (Dinamik ATR Trailing, Klimaks Tükeniş, Diyagonal & Ters CHOCH Çıkışı)
      const dpmResult = DeterministicBacktestEngine.runSingleAssetBacktest(
        asset.symbol,
        asset.assetType,
        d1,
        h4,
        undefined,
        { minPotentialReturnPct: 5, commissionBps: 10, slippageBps: 5, enableActiveDpmExit: true }
      );

      console.log(`\n📊 [${asset.name} (${asset.symbol}) - ${asset.assetType.toUpperCase()}] KARŞILAŞTIRMA RAPORU:`);
      console.log(`+----------------------------------+-----------------------+-----------------------+`);
      console.log(`| Metrik                           | ÖNCESİ (Statik SL/TP) | SONRASI (Dinamik DPM) |`);
      console.log(`+----------------------------------+-----------------------+-----------------------+`);
      console.log(`| Toplam İşlem Sayısı              | ${String(staticResult.metrics.totalTrades).padEnd(21)} | ${String(dpmResult.metrics.totalTrades).padEnd(21)} |`);
      console.log(`| Win-Rate (%)                     | %${String(staticResult.metrics.winRatePct).padEnd(20)} | %${String(dpmResult.metrics.winRatePct).padEnd(20)} |`);
      console.log(`| Profit Factor (Kâr Faktörü)      | ${String(staticResult.metrics.profitFactor).padEnd(21)} | ${String(dpmResult.metrics.profitFactor).padEnd(21)} |`);
      console.log(`| Maksimum Drawdown (%)            | %${String(staticResult.metrics.maxDrawdownPct).padEnd(20)} | %${String(dpmResult.metrics.maxDrawdownPct).padEnd(20)} |`);
      console.log(`| Ortalama Risk:Reward (R:R)       | ${String(staticResult.metrics.averageRiskReward).padEnd(21)} | ${String(dpmResult.metrics.averageRiskReward).padEnd(21)} |`);
      console.log(`| Ortalama Tutma Süresi (Saat)     | ${String(staticResult.metrics.averageTradeDurationHours + ' sa').padEnd(21)} | ${String(dpmResult.metrics.averageTradeDurationHours + ' sa').padEnd(21)} |`);
      console.log(`| Kümülatif Net Getiri (%)         | %${String(staticResult.metrics.cumulativeReturnPct).padEnd(20)} | %${String(dpmResult.metrics.cumulativeReturnPct).padEnd(20)} |`);
      console.log(`+----------------------------------+-----------------------+-----------------------+`);

      if (dpmResult.trades.length > 0) {
        console.log(`  * DPM Çıkış Ayrıntıları (${dpmResult.trades.length} işlem):`);
        for (const tr of dpmResult.trades) {
          console.log(`    - [${tr.direction}] Giriş: $${tr.entryPrice.toFixed(2)} -> Çıkış: $${tr.exitPrice?.toFixed(2)} | Net PnL: %${tr.realizedPnLPct.toFixed(2)} | Durum: ${tr.status} | Sebep: ${tr.exitReason || 'Normal'}`);
        }
      }
    } catch (err: any) {
      console.error(`  Hata (${asset.symbol}):`, err.message);
    }
  }

  // ====================================================================================
  // TEST 3: WALK-FORWARD DOĞRULAMA (AŞIRI UYDURMA / OVERFITTING ÖNLEME) (Madde 2)
  // ====================================================================================
  console.log('\n--------------------------------------------------------------------------------------------------------');
  console.log('[TEST 3] WALK-FORWARD DOĞRULAMA (IN-SAMPLE %70 / OUT-OF-SAMPLE %30 GÖRÜLMEMİŞ VERİ TESTİ):');
  console.log('--------------------------------------------------------------------------------------------------------');

  try {
    const btcDef = { symbol: 'BTC-USD', name: 'BTC', assetType: 'crypto' as const, basePrice: 64000, dailyVolumeMillions: 500, sectorOrCategory: 'Crypto' };
    const btcD1 = await getLiveAssetCandles(btcDef, '1d', 150);
    const btcH4 = await getLiveAssetCandles(btcDef, '4h', 200);

    const wfResult = DeterministicBacktestEngine.runWalkForwardTest('BTC-USD', 'crypto', btcD1, btcH4, 0.7);

    console.log(`Test Periyodu: ${wfResult.periodName}`);
    console.log(`In-Sample (Eğitim/Kalibrasyon) Penceresi: ${wfResult.inSampleStartDate} -> ${wfResult.inSampleEndDate}`);
    console.log(`  - İşlem Sayısı: ${wfResult.inSampleMetrics.totalTrades}, Win-Rate: %${wfResult.inSampleMetrics.winRatePct}, Profit Factor: ${wfResult.inSampleMetrics.profitFactor}`);
    
    console.log(`\nOut-Of-Sample (Görülmemiş Gerçek Test) Penceresi: ${wfResult.outOfSampleStartDate} -> ${wfResult.outOfSampleEndDate}`);
    console.log(`  - İşlem Sayısı: ${wfResult.outOfSampleMetrics.totalTrades}, Win-Rate: %${wfResult.outOfSampleMetrics.winRatePct}, Profit Factor: ${wfResult.outOfSampleMetrics.profitFactor}`);
    console.log(`  - Out-of-Sample Sharpe: ${wfResult.outOfSampleMetrics.sharpeRatio}, Sortino: ${wfResult.outOfSampleMetrics.sortinoRatio}`);
    console.log(`\n>> Model Dayanıklılık Kararı (Walk-Forward Robustness): ${wfResult.isRobust ? '✅ SAĞLAM (Görülmemiş veride kârlılık korundu)' : '⚠️ DİKKAT (Parametre kalibrasyonu gerekiyor)'}`);
  } catch (err: any) {
    console.error('Walk-forward testi hatası:', err.message);
  }

  console.log('========================================================================================================\n');
}

runQuantitativeSuite().catch(console.error);

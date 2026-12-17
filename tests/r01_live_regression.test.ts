import { analyzeAssetOrchestrated } from '../server/agents/orchestrator';
import { getLiveAssetCandles } from '../server/market-data';
import { evaluateTechnicalSetup, evaluateMTF } from '../server/quant-engine';

async function testAsset(symbol: string) {
  console.log(`\n================================================================`);
  console.log(`🔍 CANLI BİNANCE TESTİ: ${symbol}`);
  console.log(`================================================================`);

  const asset = {
    symbol,
    name: symbol,
    assetType: 'crypto' as const,
    category: 'crypto' as const
  };

  const startTime = Date.now();
  try {
    const h4 = await getLiveAssetCandles(asset as any, '4h', 80);
    const d1 = await getLiveAssetCandles(asset as any, '1d', 100);
    const w1 = await getLiveAssetCandles(asset as any, '1w', 40);
    const h1 = await getLiveAssetCandles(asset as any, '1h', 50);
    const m15 = await getLiveAssetCandles(asset as any, '15m', 50);

    console.log(`📊 Mum Verisi Çekildi (${Date.now() - startTime}ms):`);
    console.log(`   - 4H: ${h4.length} bar (Son mum: ${new Date(h4[h4.length - 1]?.time || 0).toISOString()}, Kapanış: ${h4[h4.length - 1]?.close})`);
    console.log(`   - 1D: ${d1.length} bar`);
    console.log(`   - 1W: ${w1.length} bar`);

    if (h4.length < 20) {
      console.log(`⚠️ ${symbol}: Yetersiz 4H mum verisi (${h4.length} bar).`);
      return;
    }

    // 1. Quant Engine Direct Diagnostic
    const h4Tech = evaluateTechnicalSetup(h4, '4h');
    console.log(`\n📐 Deterministik Quant Göstergeleri:`);
    console.log(`   - Yapı Kırılımı (CHOCH): ${h4Tech.structureBreak.detected ? 'EVET' : 'HAYIR'} (${h4Tech.structureBreak.type}), Seviye: ${h4Tech.structureBreak.brokenLevel}, Güç: ${h4Tech.structureBreak.strength}`);
    console.log(`   - Likidite Sweep: ${h4Tech.liquiditySweep.detected ? 'EVET' : 'HAYIR'} (${h4Tech.liquiditySweep.type}), Seviye: ${h4Tech.liquiditySweep.sweptLevel}, Güç: ${h4Tech.liquiditySweep.strength}`);
    console.log(`   - RSI Uyumsuzluk: ${h4Tech.rsiDivergence.detected ? 'EVET' : 'HAYIR'} (${h4Tech.rsiDivergence.type})`);
    console.log(`   - RSI Trendline Kırılımı: ${h4Tech.rsiTrendlineBreak?.detected ? 'EVET' : 'HAYIR'}`);
    console.log(`   - FVG Bölgesi: ${h4Tech.fvgZone ? `${h4Tech.fvgZone.bottom} - ${h4Tech.fvgZone.top} (Güç: ${h4Tech.fvgZone.strength})` : 'YOK'}`);
    console.log(`   - Trendline Kırılımı (Price TL): ${h4Tech.trendlineBreak?.detected ? 'EVET' : 'HAYIR'} (Güç: ${h4Tech.trendlineBreak?.strength})`);

    // 2. MTF Setup Diagnostic
    const mtf = evaluateMTF(w1, d1.slice(-60), h4, h1, m15);
    console.log(`\n🧭 Çoklu Zaman Dilimi (MTF):`);
    console.log(`   - Haftalık Yön: ${mtf.weeklyBias}`);
    console.log(`   - Günlük Yön: ${mtf.dailyBias}`);
    console.log(`   - 4H Kurulum Yönü: ${mtf.h4Setup.direction}`);
    console.log(`   - MTF Çatışma Durumu: ${mtf.mtfConflict ? 'VAR (Karşı Trend / Kısmi Uyumsuzluk)' : 'YOK (Uyumlu)'}`);

    // 3. Orchestrator Confluence Analysis
    const result = await analyzeAssetOrchestrated(asset as any);
    console.log(`\n🎯 Orchestrator (Bayesian Confluence) Sonucu:`);
    console.log(`   - Geçti mi: ${result.passed ? '✅ EVET (Fırsat Üretildi)' : '❌ HAYIR'}`);
    if (result.passed && result.opportunity) {
      const opp = result.opportunity;
      console.log(`   - Sinyal ID: ${opp.id}`);
      console.log(`   - Yön: ${opp.direction}`);
      console.log(`   - Güç Skoru: %${opp.overallScore}`);
      console.log(`   - Sınıf: ${opp.confidenceLabel}`);
      console.log(`   - Giriş Bölgesi: ${opp.entryZone.min} - ${opp.entryZone.max} (Anlık: ${opp.entryZone.currentPrice})`);
      console.log(`   - Stop-Loss: ${opp.invalidationLevel}`);
      console.log(`   - T1 / T2 / T3: ${opp.targets.t1.price} / ${opp.targets.t2.price} / ${opp.targets.t3.price}`);
      console.log(`   - R:R Oranı: ${opp.riskRewardRatio}`);
      console.log(`   - Geç Giriş Cezası (Late Entry): ${opp.isLateEntry ? 'EVET' : 'HAYIR'}`);
      console.log(`   - Kanıt Güçleri (evidenceStrengths):`, JSON.stringify(opp.evidenceStrengths, null, 2));
    } else {
      console.log(`   - Elenme Aşaması: ${result.stageDropped}`);
      console.log(`   - Gerekçe: ${result.rejectionReason}`);
    }
  } catch (error: any) {
    console.error(`❌ ${symbol} testi sırasında hata:`, error?.message || error);
  }
}

async function runAll() {
  console.log("================================================================");
  console.log("🚀 OLYMPUS R01-FINAL CANLI PİYASA REGRESYON TESTİ");
  console.log("   Varlıklar: PUMPUSDT, TIAUSDT, INJUSDT, CAKEUSDT, HEMIUSDT");
  console.log("   Kaynak: Canlı Binance API (ccxt)");
  console.log("================================================================");

  const testSymbols = ['PUMPUSDT', 'TIAUSDT', 'INJUSDT', 'CAKEUSDT', 'HEMIUSDT'];

  for (const sym of testSymbols) {
    await testAsset(sym);
  }

  console.log(`\n================================================================`);
  console.log("🏁 TÜM CANLI BİNANCE REGRESYON TESTLERİ TAMAMLANDI");
  console.log("================================================================\n");
}

runAll().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});

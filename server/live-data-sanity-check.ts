import { evaluateMarketRegime } from './agents/market-regime-agent';
import { getLiveAssetCandles } from './market-data';
import { AssetType } from './types';

async function runSanityCheck() {
  console.log('================================================================================');
  console.log('--- OLYMPUS APEX — 7 AŞAMALI PİYASA REJİMİ & CANLI VERİ DOĞRULAMA KANITI ---');
  console.log('================================================================================');
  
  // 1. GERÇEK ZAMANLI MAKRO VERİ DOĞRULAMASI
  console.log('\n[KANIT 1] VIX 10-Günlük SMA ve DXY 5-Günlük % Değişim (Canlı Yahoo Finance):');
  
  try {
    const vixCandles = await getLiveAssetCandles({ symbol: '^VIX', name: 'VIX', assetType: 'us_stock', basePrice: 15, dailyVolumeMillions: 100, sectorOrCategory: 'Index' }, '1d', 40);
    const dxyCandles = await getLiveAssetCandles({ symbol: 'DX-Y.NYB', name: 'DXY', assetType: 'us_stock', basePrice: 100, dailyVolumeMillions: 100, sectorOrCategory: 'Currency' }, '1d', 40);
    
    if (vixCandles && vixCandles.length >= 10) {
      const last10 = vixCandles.slice(-10);
      const vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
      const currentVix = vixCandles[vixCandles.length - 1].close;
      const isSpiked = currentVix > vix10dSMA * 1.20;
      console.log(`- VIX Güncel: ${currentVix.toFixed(2)}`);
      console.log(`- VIX 10-Günlük SMA: ${vix10dSMA.toFixed(2)}`);
      console.log(`- VIX Sıçrama Durumu (Güncel > SMA * 1.20): ${isSpiked ? 'EVET' : 'HAYIR'}`);
    }
    
    if (dxyCandles && dxyCandles.length >= 5) {
      const dxy5DaysAgo = dxyCandles[dxyCandles.length - 5].close;
      const currentDxy = dxyCandles[dxyCandles.length - 1].close;
      const dxyChangePct = ((currentDxy - dxy5DaysAgo) / dxy5DaysAgo) * 100;
      const isDxySpiked = dxyChangePct > 1.5;
      console.log(`- DXY 5 Gün Önceki Kapanış: ${dxy5DaysAgo.toFixed(2)}`);
      console.log(`- DXY Güncel Kapanış: ${currentDxy.toFixed(2)}`);
      console.log(`- DXY 5-Günlük % Değişim: %${dxyChangePct.toFixed(2)}`);
      console.log(`- DXY Güçlenme Durumu (> %1.5): ${isDxySpiked ? 'EVET' : 'HAYIR'}`);
    }
    
    // 2. TÜM 4 VARLIK SINIFI İÇİN BAĞIMSIZ 7-AŞAMALI REJİM DEĞERLENDİRMESİ
    console.log('\n[KANIT 2] 4 VARLIK SINIFI İÇİN BAĞIMSIZ REJİM SINIFLANDIRMA TABLOSU:');
    console.log('--------------------------------------------------------------------------------');
    
    const assetClasses: AssetType[] = ['crypto', 'us_stock', 'bist', 'commodity'];
    for (const ac of assetClasses) {
      const regime = await evaluateMarketRegime(ac);
      console.log(`\n🏛️ [${ac.toUpperCase()}] REJİM RAPORU:`);
      console.log(`- Sınıflandırma: ${regime.stage} (${regime.stageTitleTr})`);
      console.log(`- Nakit Bandı: ${regime.recommendedCashBand} (Tavsiye: %${regime.recommendedCashPercent})`);
      console.log(`- Boyut Çarpanı: ${regime.regimeSizeMultiplier}x | Skor: ${regime.score}/100`);
      console.log(`- Piyasa Genişliği: %${regime.factors.marketBreadth} | 200 SMA Durumu: ${regime.factors.trendSMA200} | RSI: ${regime.factors.momentumRsi}`);
      console.log(`- Makro Sağlık: ${regime.factors.macroHealth} | Volatilite Riski: ${regime.factors.volatilityRisk}`);
      console.log(`- Gerekçe Detayı:`);
      const lines = regime.executiveRationaleTr.split('\n');
      lines.forEach(l => console.log(`    ${l}`));
    }
    console.log('\n================================================================================');
    
  } catch (err) {
    console.error('Veri çekilirken hata oluştu:', err);
  }
}

runSanityCheck().catch(console.error);

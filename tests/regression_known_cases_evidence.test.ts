import { runKnownCasesValidation } from '../server/backtest/backtest-service';

async function runEvidenceTest() {
  console.log("================================================================");
  console.log("🏛️ OLYMPUS R02 - DİAGNOSTİK DERİNLİK VE SAYISAL KANIT TESTİ");
  console.log("================================================================");

  const testCases = [
    { 
      symbol: 'TSLA', 
      expected_direction: 'LONG', 
      expected_signal_window_start: new Date(Date.now() - 45 * 86400000).toISOString().split('T')[0], 
      user_note: 'Yükseliş setup ve tanı derinliği testi' 
    },
    { 
      symbol: 'KO', 
      expected_direction: 'NONE', 
      expected_signal_window_start: '2024-03-01', 
      user_note: 'Kontrol Vaka - Konsolidasyon, sinyal üretilmemeli (False Positive engeli)' 
    },
    { 
      symbol: 'THYAO.IS', 
      expected_direction: 'LONG', 
      expected_signal_window_start: new Date(Date.now() - 20 * 86400000).toISOString().split('T')[0], 
      user_note: 'BIST hissesi likidite ve yapı kırılımı teyidi' 
    }
  ];

  try {
    const { results, autoDiagnosticPrompt } = await runKnownCasesValidation(testCases);
    
    console.log(`\n✅ Toplam Vaka İşlendi: ${results.length}`);
    let allValid = true;

    for (const r of results) {
      console.log(`\n----------------------------------------------------------------`);
      console.log(`📌 Sembol: ${r.symbol} | Beklenen: ${r.expected_direction} | Sınıflandırma: ${r.classification}`);
      console.log(`   Tarih: ${r.expected_signal_window_start} | Bar Offset: ${r.bar_offset_desc}`);
      
      const sb = r.details.structureBreak;
      const ls = r.details.liquiditySweep;
      const rsi = r.details.rsiTrigger;
      const mtf = r.details.mtfGate;

      console.log(`   [1. CHOCH]: ${sb.passed ? 'GEÇTİ' : 'GEÇMEDİ'} -> Seviye: $${sb.value.brokenLevel}, Kapanış: $${sb.value.closePrice}`);
      console.log(`      Açıklama: ${sb.text}`);

      console.log(`   [2. SWEEP]: ${ls.passed ? 'GEÇTİ' : 'GEÇMEDİ'} -> Sweep Seviyesi: $${ls.value.sweptLevel}`);
      console.log(`      Açıklama: ${ls.text}`);

      console.log(`   [3. RSI]: ${rsi.passed ? 'GEÇTİ' : 'GEÇMEDİ'} -> Anlık RSI: ${rsi.value.rsi14}, Dip: ${rsi.value.minRecentRsi}, V-Dönüş: ${rsi.value.isOversoldReversal}`);
      console.log(`      Açıklama: ${rsi.text}`);

      console.log(`   [4. MTF]: ${mtf.passed ? 'GEÇTİ' : 'GEÇMEDİ'} -> 1W: ${mtf.value.weekly}, 1D: ${mtf.value.daily}`);
      console.log(`      Açıklama: ${mtf.text}`);

      // Numerical validity assertions
      if (isNaN(sb.value.brokenLevel) || isNaN(sb.value.closePrice)) {
        console.error(`❌ [HATA] ${r.symbol} için CHOCH sayısal seviyeleri NaN!`);
        allValid = false;
      }
      if (isNaN(ls.value.sweptLevel)) {
        console.error(`❌ [HATA] ${r.symbol} için Sweep sayısal seviyesi NaN!`);
        allValid = false;
      }
      if (isNaN(rsi.value.rsi14)) {
        console.error(`❌ [HATA] ${r.symbol} için RSI sayısal değeri NaN!`);
        allValid = false;
      }

      // Control case assertion
      if (r.expected_direction === 'NONE' && r.classification === 'FALSE_POSITIVE') {
        console.error(`❌ [KONTROL VAKASI İHLALİ] ${r.symbol} için NONE beklenirken FALSE_POSITIVE sinyal üretildi!`);
        allValid = false;
      }
    }

    console.log(`\n================================================================`);
    console.log(`📋 ÜRETİLEN GELİŞTİRİCİ AI DİREKTİFİ METNİ:\n`);
    console.log(autoDiagnosticPrompt);
    console.log(`================================================================`);

    if (autoDiagnosticPrompt.includes('[OLYMPUS BİLİNEN VAKA DOĞRULAMA RAPORU — GELİŞTİRİCİ AI TALİMATI]')) {
      console.log(`✅ Otomatik Direktif Şablonu Eksiksiz Doğrulandı.`);
    } else {
      console.error(`❌ Otomatik Direktif Başlığı Beklenen Formatla Uyuşmuyor!`);
      allValid = false;
    }

    if (allValid) {
      console.log(`\n🏆 TÜM SAYISAL VE DİAGNOSTİK KANITLAR BAŞARIYLA GEÇTİ!`);
      process.exit(0);
    } else {
      console.error(`\n❌ TEST BAŞARISIZ!`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`[Test Çalıştırma Hatası]:`, err);
    process.exit(1);
  }
}

runEvidenceTest();

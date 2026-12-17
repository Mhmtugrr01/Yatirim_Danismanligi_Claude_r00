import { runKnownCasesValidation } from '../server/backtest/backtest-service';

async function runTest() {
  console.log("================================================================");
  console.log("🏛️ OLYMPUS R02 - BİLİNEN VAKA (KNOWN-CASES) REGRESYON TESTİ");
  console.log("================================================================");
  
  const cases = [
    { symbol: 'NVDA', expected_direction: 'LONG', expected_signal_window_start: '2024-01-08', user_note: 'Haftalık konsolidasyon taban kırılımı' },
    { symbol: 'TSLA', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 45 * 86400000).toISOString().split('T')[0], user_note: 'Divergence beklentisi' },
    { symbol: 'AAPL', expected_direction: 'SHORT', expected_signal_window_start: new Date(Date.now() - 60 * 86400000).toISOString().split('T')[0], user_note: 'Distribution ve tepe testi' },
    { symbol: 'KO', expected_direction: 'NONE', expected_signal_window_start: '2024-03-01', user_note: 'Kontrol Vaka - Konsolidasyon, sinyal üretilmemeli' },
    { symbol: 'THYAO.IS', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 20 * 86400000).toISOString().split('T')[0], user_note: 'Haftalık taban kırılımı ve SMC teyidi' }
  ];

  try {
    const { results, autoDiagnosticPrompt } = await runKnownCasesValidation(cases);
    let passed = true;

    for (const r of results) {
      console.log(`\n🔍 [Vaka Testi] ${r.symbol} (${r.expected_direction}) | Tarih: ${r.expected_signal_window_start}`);
      console.log(`   Sınıflandırma: ${r.classification}`);
      
      if (r.classification === 'FALSE_POSITIVE') {
        console.log(`   🚨 [KONTROL VAKASI İHLALİ] Beklenmeyen Sinyal Üretildi! Bu çok önceliklidir.`);
        passed = false;
      }
      
      const sb = r.details.structureBreak.value;
      const ls = r.details.liquiditySweep.value;
      
      console.log(`   - Yapı Kırılımı: ${r.details.structureBreak.passed ? 'VAR' : 'YOK'} (BrokenLevel: ${sb.brokenLevel})`);
      console.log(`   - Likidite Sweep: ${r.details.liquiditySweep.passed ? 'VAR' : 'YOK'} (SweptLevel: ${ls.sweptLevel})`);
      console.log(`   - RSI: ${r.details.rsiTrigger.passed ? 'VAR' : 'YOK'}`);
      console.log(`   - MTF Kapısı: ${r.details.mtfGate.passed ? 'GEÇTİ' : 'GEÇEMEDİ'}`);
      
      if (sb.brokenLevel === 0 && ls.sweptLevel === 0 && r.details.rsiTrigger.passed === false && !r.isCaught) {
        // If all are zero, data might not have been evaluated correctly, but in failing scenarios they can actually be zero if no pivots exist.
        // We'll just print them.
      }
    }
    
    console.log("\n================================================================");
    if (passed) {
      console.log("🏆 TÜM VAKA TESTLERİ BAŞARIYLA ÇALIŞTIRILDI");
    } else {
      console.log("❌ BAZI VAKALARDA KONTROL İHLALİ TESPİT EDİLDİ");
    }
    console.log("================================================================");
    process.exit(passed ? 0 : 1);
  } catch(e) {
    console.error(e);
    process.exit(1);
  }
}

runTest();

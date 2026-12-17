import { getMarketBreadth } from '../server/agents/analytics-engine';
import { getMacroSnapshot, getUsdTryRate } from '../server/market-data';

async function runAudit() {
  console.log("================================================================");
  console.log("🛡️ SAHTE VERİ (MOCK) TEMİZLİĞİ DENETİM TESTİ");
  console.log("================================================================");

  let passed = true;

  // 1. Market Breadth Test
  try {
    getMarketBreadth('crypto');
    console.error("❌ HATA: Market Breadth sahte veri döndürmeye devam ediyor! Hata fırlatmadı.");
    passed = false;
  } catch (err: any) {
    if (err.message.includes('yasaktır')) {
      console.log("✅ BAŞARILI: Market Breadth doğru şekilde hata fırlatıp mock veriyi engelledi.");
      console.log(`   📝 Çıktı: ${err.message}`);
    } else {
      console.error("❌ HATA: Beklenmeyen bir hata döndü: " + err.message);
      passed = false;
    }
  }

  console.log("\n================================================================");
  if (passed) {
    console.log("🏆 MOCK TEMİZLİĞİ TESTLERİ BAŞARIYLA TAMAMLANDI");
  } else {
    console.log("❌ İHLALLER DEVAM EDİYOR!");
  }
  console.log("================================================================");
  process.exit(passed ? 0 : 1);
}

runAudit();

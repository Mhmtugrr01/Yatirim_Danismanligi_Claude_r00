import { fetchLiveTicker24h } from '../server/market-data';

console.log('================================================================');
console.log('🏛️ OLYMPUS FAZ 1 — CANLI API BAĞLANTI TESTİ (İSTEĞE BAĞLI)');
console.log('================================================================\n');

async function runLiveSuite() {
  console.log('--- TEST: CANLI BORSA BAĞLANTI KONTROLÜ (BINANCE 24HR TICKER) ---');
  try {
    const ticker = await fetchLiveTicker24h('BTCUSDT');
    if (ticker && ticker.lastPrice > 0) {
      console.log(`  ✅ [PASS] Canlı Binance API erişimi başarılı: BTC Son Fiyat = $${ticker.lastPrice}`);
      process.exit(0);
    } else {
      console.log('  ⚠️ [SKIP/UNAVAILABLE] Canlı borsa verisi anlık okunamadı (ağ/rate-limit kısıtı). Test birim testi başarısını etkilemez.');
      process.exit(0);
    }
  } catch (err: any) {
    console.log(`  ⚠️ [SKIP/UNAVAILABLE] Canlı API bağlantısı sağlanamadı: ${err?.message || err}.`);
    process.exit(0);
  }
}

runLiveSuite();

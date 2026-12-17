import { calculateATR, detectClimaxCandle, evaluateDiagonalAndStructureStatus, evaluateMTF } from '../server/quant-engine';
import { getLiveAssetCandles, resolveAssetType } from '../server/market-data';

async function runAudit() {
  console.log("=== KANIT 1: PROAKTİF ZİRVE TESPİTİ VE POZİSYON İPTALİ (FULL_REVERSAL_EXIT) ===");
  // Test scenario where price goes up, then forms a climax and breaks diagonal structure
  const testCandles = [];
  let currentPrice = 100;
  for (let i = 0; i < 40; i++) {
    testCandles.push({
      time: Date.now() - (40 - i) * 4 * 3600 * 1000,
      open: currentPrice,
      close: currentPrice + 2,
      high: currentPrice + 3,
      low: currentPrice - 1,
      volume: 1000
    });
    currentPrice += 2;
  }
  // 41st candle: CLIMAX (Huge volume, huge upper wick)
  testCandles.push({
    time: Date.now() - 4 * 3600 * 1000,
    open: currentPrice,
    close: currentPrice + 5,
    high: currentPrice + 25, // huge upper wick
    low: currentPrice - 2,
    volume: 10000 // 10x volume
  });
  // 42nd candle: REVERSAL (Massive drop breaking structure)
  testCandles.push({
    time: Date.now(),
    open: currentPrice + 5,
    close: currentPrice - 15,
    high: currentPrice + 6,
    low: currentPrice - 20,
    volume: 8000
  });

  const climax = detectClimaxCandle(testCandles, 20);
  const struct = evaluateDiagonalAndStructureStatus(testCandles, 'LONG');
  console.log(`Climax Tespit Edildi mi? : ${climax.detected}`);
  console.log(`Aksiyon Önerisi        : ${struct.actionRecommendation}`);
  console.log(`Gerekçe (Rationale)    : ${struct.rationaleTr}`);
  if (struct.actionRecommendation === 'FULL_REVERSAL_EXIT') {
    console.log("-> SONUÇ: Pozisyon statik stop/hedef seviyesini beklemeden mekanik olarak CLOSED_BY_REVERSAL moduna geçer.");
  }

  console.log("\n=== KANIT 2: GERÇEK ATR (AVERAGE TRUE RANGE) HESAPLAMASI ===");
  const assets = ['BTCUSDT', 'NVDA', 'THYAO'];
  for (const sym of assets) {
    const resolved = resolveAssetType(sym);
    if (!resolved.asset) continue;
    try {
      const candles = await getLiveAssetCandles(resolved.asset, '1d', 30);
      if (candles.length > 20) {
        const atr = calculateATR(candles, 14);
        const lastClose = candles[candles.length - 1].close;
        const atrPercent = ((atr / lastClose) * 100).toFixed(2);
        console.log(`Sembol: ${sym.padEnd(8)} | Son Fiyat: ${lastClose.toFixed(2).padStart(8)} | Günlük ATR (14): ${atr.toFixed(2).padStart(6)} | Volatilite Oranı: %${atrPercent}`);
      }
    } catch (e: any) {
      console.log(`Sembol: ${sym} - Veri çekilemedi: ${e.message}`);
    }
  }

  console.log("\n=== KANIT 3: 15 DAKİKALIK (15m) ZAMAN DİLİMİ MTF TETİKLEYİCİSİ ===");
  const m15Conflict = [];
  let p = 100;
  for (let i = 0; i < 20; i++) {
    p = p - 1; // consistent downtrend to make RSI low
    m15Conflict.push({ time: i, open: p+1, close: p, high: p+1, low: p-1, volume: 100 });
  }
  
  const mtfConflict = evaluateMTF(
    testCandles.slice(0, 5),
    testCandles.slice(0, 20),
    testCandles.slice(0, 20),
    testCandles.slice(0, 20),
    m15Conflict
  );
  
  console.log(`15m RSI < 45 (Düşen trend) iken LONG sinyali için m15Timing.localStructure: ${mtfConflict.m15Timing.localStructure}`);

  const m15Aligned = [];
  p = 100;
  for (let i = 0; i < 20; i++) {
    p = p + 1; // consistent uptrend to make RSI high
    m15Aligned.push({ time: i, open: p-1, close: p, high: p+1, low: p-1, volume: 100 });
  }

  const mtfAligned = evaluateMTF(
    testCandles.slice(0, 5),
    testCandles.slice(0, 20),
    testCandles.slice(0, 20),
    testCandles.slice(0, 20),
    m15Aligned
  );
  console.log(`15m RSI > 45 (Yükselen trend) iken LONG sinyali için m15Timing.localStructure: ${mtfAligned.m15Timing.localStructure}`);
}

runAudit().catch(console.error);

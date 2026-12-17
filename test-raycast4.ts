import { ASSET_UNIVERSE, getLiveAssetCandles } from './server/market-data';
import { cleanCandles } from './server/z-score';
import { extractCandidatePivots } from './server/trendline-solver';

async function run() {
  const sym = 'INJUSDT';
  const asset = ASSET_UNIVERSE.find(a => a.symbol === sym) || { symbol: sym, assetType: 'crypto', basePrice: 10, dailyVolumeMillions: 100, sectorOrCategory: 'Test', binanceSymbol: 'INJUSDT' };
  
  const raw15m = await getLiveAssetCandles(asset as any, '15m');
  const candles = cleanCandles(raw15m);
  
  console.log(`Loaded ${candles.length} candles for ${sym} (15m)`);
  
  const p3 = extractCandidatePivots(candles, 3);
  const p5 = extractCandidatePivots(candles, 5);
  const p8 = extractCandidatePivots(candles, 8);
  
  const map = new Map();
  [...p3.highs, ...p5.highs, ...p8.highs].forEach(p => map.set(p.index, p));
  const highs = Array.from(map.values()).sort((a: any, b: any) => a.index - b.index);

  let best = null;
  let bestScore = -1;

  const lastIdx = candles.length - 1;
  const currentPrice = candles[lastIdx].close;

  for (let i = 0; i < highs.length - 1; i++) {
    const p1 = highs[i];
    if (p1.index < lastIdx - 1000) continue; // max lookback

    for (let j = i + 1; j < highs.length; j++) {
      const p2 = highs[j];
      if (p2.index - p1.index < 5) continue; // min span

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      if (slope >= 0) continue; // must be downward

      // Check inner cuts (strict wick)
      let innerCut = false;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const line = p1.price + slope * (k - p1.index);
        if (candles[k].high > line * 1.0005) { // tiny tolerance
          innerCut = true;
          break;
        }
      }
      if (innerCut) continue;

      // Check outer cuts (after P2) based on timeframe rules
      // User rule: 15m requires CLOSE to break.
      let brokenIdx = -1;
      let touches = 2;
      for (let k = p2.index + 1; k <= lastIdx; k++) {
        const line = p1.price + slope * (k - p1.index);
        
        // Break condition for 15m: CLOSE > line
        if (candles[k].close > line) {
          brokenIdx = k;
          break;
        }
        
        if (candles[k].high >= line * 0.999 && candles[k].high <= line * 1.005) {
            touches++;
        }
      }

      // If broken a long time ago, discard
      if (brokenIdx !== -1 && brokenIdx < lastIdx - 20) {
        continue;
      }

      // Score
      const span = p2.index - p1.index;
      const recency = lastIdx - p2.index;
      const dist = Math.abs(currentPrice - (p1.price + slope * (lastIdx - p1.index))) / currentPrice;
      
      let score = touches * 50 + span * 0.5 - dist * 1000;
      if (brokenIdx !== -1) score += 100; // Breakout bonus

      if (score > bestScore) {
        bestScore = score;
        best = { p1, p2, slope, touches, brokenIdx, score };
      }
    }
  }

  console.log(best);
}

run();

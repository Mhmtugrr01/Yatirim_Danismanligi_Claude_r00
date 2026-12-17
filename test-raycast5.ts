import { ASSET_UNIVERSE, getLiveAssetCandles } from './server/market-data';
import { cleanCandles } from './server/z-score';
import { extractCandidatePivots } from './server/trendline-solver';

async function run() {
  const sym = 'INJUSDT';
  const tf = '15m';
  const asset = ASSET_UNIVERSE.find(a => a.symbol === sym) || { symbol: sym, assetType: 'crypto', basePrice: 10, dailyVolumeMillions: 100, sectorOrCategory: 'Test', binanceSymbol: sym };
  
  const raw = await getLiveAssetCandles(asset as any, tf);
  const candles = cleanCandles(raw);
  
  const p3 = extractCandidatePivots(candles, 3);
  const p5 = extractCandidatePivots(candles, 5);
  const p8 = extractCandidatePivots(candles, 8);
  
  const map = new Map();
  [...p3.highs, ...p5.highs, ...p8.highs].forEach(p => map.set(p.index, p));
  const highs = Array.from(map.values()).sort((a: any, b: any) => a.index - b.index);

  let best = null;
  let bestScore = -1;
  const lastIdx = candles.length - 1;

  for (let i = 0; i < highs.length - 1; i++) {
    const p1 = highs[i];
    if (p1.index < lastIdx - 500) continue; // Don't go too far back

    for (let j = i + 1; j < highs.length; j++) {
      const p2 = highs[j];
      if (p2.index - p1.index < 5) continue; 

      const slope = (p2.price - p1.price) / (p2.index - p1.index);
      if (slope >= 0) continue; // Resistance must point down

      // Inner Cut Check (Strict)
      let innerCut = false;
      for (let k = p1.index + 1; k < p2.index; k++) {
        const line = p1.price + slope * (k - p1.index);
        if (candles[k].high > line * 1.0001) {
          innerCut = true;
          break;
        }
      }
      if (innerCut) continue;

      let brokenIdx = -1;
      let touches = 0;
      for (let k = p1.index + 1; k <= lastIdx; k++) {
        const line = p1.price + slope * (k - p1.index);
        
        // Count touches
        if (k > p2.index && Math.abs(candles[k].high - line) / line < 0.002) touches++;

        // Break condition
        if (k > p2.index && brokenIdx === -1) {
            if (tf === '15m') {
                if (candles[k].close > line) brokenIdx = k;
            } else {
                if (candles[k].high > line) brokenIdx = k;
            }
        }
      }

      // Reject lines broken long ago
      if (brokenIdx !== -1 && lastIdx - brokenIdx > 15) {
          continue;
      }

      const span = p2.index - p1.index;
      const recency = lastIdx - p2.index;
      
      let score = (touches * 20) + (span * 0.1) - (recency * 0.05);
      if (brokenIdx !== -1) score += 50; // Bonus for fresh breakout

      if (score > bestScore) {
          bestScore = score;
          best = { p1, p2, slope, touches, brokenIdx, score, linePriceNow: p1.price + slope*(lastIdx - p1.index) };
      }
    }
  }

  console.log('BEST RESISTANCE:', best);
}

run();

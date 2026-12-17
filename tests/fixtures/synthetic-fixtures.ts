import { Candle } from '../../server/types';

/**
 * TEST ONLY / CONSTRUCTED_MATH_ONLY fixture helper.
 * Strictly isolated for offline test environments only.
 * Forbidden from production import trees.
 */
export async function getSyntheticUsdtDCandles(timeframe: string = '1h'): Promise<Candle[]> {
  try {
    const symbols = [
      { sym: 'BTCUSDT', supply: 19700000 },
      { sym: 'ETHUSDT', supply: 120000000 },
      { sym: 'BNBUSDT', supply: 153000000 },
      { sym: 'SOLUSDT', supply: 450000000 }
    ];

    const candleSets = await Promise.all(symbols.map(async s => {
      const url = `https://api.binance.com/api/v3/klines?symbol=${s.sym}&interval=${timeframe}&limit=100`;
      const res = await fetch(url);
      const data = await res.json() as any[];
      return { supply: s.supply, data };
    }));

    const usdtCap = 115000000000; // 115B fixed short-term proxy

    const baseCandles = candleSets[0].data;
    const syntheticCandles: Candle[] = [];

    for (let i = 0; i < baseCandles.length; i++) {
      let totalCapOpen = 0;
      let totalCapHigh = 0;
      let totalCapLow = 0;
      let totalCapClose = 0;
      let totalCapVol = 0;
      let valid = true;

      for (const set of candleSets) {
        if (!set.data[i]) { valid = false; break; }
        const c = set.data[i];
        totalCapOpen += parseFloat(c[1]) * set.supply;
        totalCapHigh += parseFloat(c[2]) * set.supply;
        totalCapLow += parseFloat(c[3]) * set.supply;
        totalCapClose += parseFloat(c[4]) * set.supply;
        totalCapVol += parseFloat(c[5]) * parseFloat(c[4]);
      }

      if (valid) {
        syntheticCandles.push({
          time: baseCandles[i][0],
          open: (usdtCap / totalCapOpen) * 100,
          high: (usdtCap / totalCapLow) * 100,
          low: (usdtCap / totalCapHigh) * 100,
          close: (usdtCap / totalCapClose) * 100,
          volume: totalCapVol
        });
      }
    }
    
    return syntheticCandles;
  } catch {
    return [];
  }
}

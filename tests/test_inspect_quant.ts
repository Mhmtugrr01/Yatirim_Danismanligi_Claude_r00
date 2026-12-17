import { getAssetUniverse, getLiveAssetCandles } from '../server/market-data';
import { evaluateTechnicalSetup, evaluateMTF } from '../server/quant-engine';
import { findPivots } from '../server/quant-engine';
import { findOperativeTrendlines, checkBOS } from '../server/trendline-solver';

async function run() {
  const universe = await getAssetUniverse();
  const sample = [
    universe.find(a => a.symbol === 'BTCUSDT') || { symbol: 'BTCUSDT', assetType: 'crypto' },
    universe.find(a => a.symbol === 'ETHUSDT') || { symbol: 'ETHUSDT', assetType: 'crypto' },
    universe.find(a => a.symbol === 'NVDA') || { symbol: 'NVDA', assetType: 'us_stock' },
    universe.find(a => a.symbol === 'AAPL') || { symbol: 'AAPL', assetType: 'us_stock' },
    universe.find(a => a.symbol === 'THYAO') || { symbol: 'THYAO', assetType: 'bist' },
  ];

  for (const asset of sample as any[]) {
    console.log(`\n=== Testing ${asset.symbol} ===`);
    const h4 = await getLiveAssetCandles(asset, '4h', 80);
    const d1 = await getLiveAssetCandles(asset, '1d', 100);
    const w1 = await getLiveAssetCandles(asset, '1w', 40);
    const h1 = await getLiveAssetCandles(asset, '1h', 50);
    const m15 = await getLiveAssetCandles(asset, '15m', 50);

    console.log(`Candles fetched: 4h=${h4.length}, 1d=${d1.length}`);
    if (h4.length < 30) continue;

    const h4Tech = evaluateTechnicalSetup(h4, '4h');
    console.log('h4Tech structureBreak:', h4Tech.structureBreak);
    console.log('h4Tech operativeBOS:', h4Tech.operativeBOS);
    console.log('h4Tech liquiditySweep:', h4Tech.liquiditySweep);
    console.log('h4Tech rsiDivergence:', h4Tech.rsiDivergence);
    console.log('h4Tech rsiTrendlineBreak:', h4Tech.rsiTrendlineBreak);

    const mtf = evaluateMTF(w1, d1.slice(-60), h4, h1, m15);
    console.log('MTF valid:', mtf.h4Setup.valid);
    console.log('MTF direction:', mtf.h4Setup.direction);
    console.log('MTF score:', mtf.h4Setup.score);
    console.log('MTF conflict:', mtf.mtfConflict);
  }
}

run().catch(console.error);

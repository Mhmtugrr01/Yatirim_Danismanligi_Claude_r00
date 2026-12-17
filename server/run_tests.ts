import { evaluateMTF } from './quant-engine';
import { getLiveAssetCandles, AssetDefinition } from './market-data';

async function runTests() {
  const symbols = ['PUMPUSDT', 'TIAUSDT', 'INJUSDT', 'CAKEUSDT', 'HEMIUSDT'];

  for (const sym of symbols) {
    console.log(`===========================================`);
    console.log(`[TEST] DETAILED ANALYZING ${sym}...`);
    
    const asset: AssetDefinition = {
      symbol: sym,
      name: sym.replace('USDT', ''),
      assetType: 'crypto',
      binanceSymbol: sym,
      basePrice: 1.0,
      dailyVolumeMillions: 25,
      sectorOrCategory: 'Layer-1'
    };

    try {
      const weeklyCandles = await getLiveAssetCandles(asset, '1w', 250);
      const dailyCandles = await getLiveAssetCandles(asset, '1d', 500);
      const h4Candles = await getLiveAssetCandles(asset, '4h', 500);
      const h1Candles = await getLiveAssetCandles(asset, '1h', 1000);
      const m15Candles = await getLiveAssetCandles(asset, '15m', 1500);

      const mtf = evaluateMTF(weeklyCandles, dailyCandles.slice(-60), h4Candles, h1Candles, m15Candles);
      const indicators = mtf.h4Setup.indicators;

      console.log(`Weekly Bias: ${mtf.weeklyBias}, Daily Bias: ${mtf.dailyBias}`);
      console.log(`CHOCH: detected=${indicators.structureBreak?.detected}, strength=${indicators.structureBreak?.strength}, type=${indicators.structureBreak?.type}`);
      console.log(`Sweep: detected=${indicators.liquiditySweep?.detected}, strength=${indicators.liquiditySweep?.strength}, quality=${indicators.liquiditySweep?.quality}`);
      console.log(`RSI Div: detected=${indicators.rsiDivergence?.detected}, RSI TL: detected=${indicators.rsiTrendlineBreak?.detected}`);
      console.log(`TL Break: detected=${indicators.trendlineBreak?.detected}, strength=${indicators.trendlineBreak?.strength}`);
      console.log(`FVG: detected=${indicators.fvgZone?.detected}, strength=${indicators.fvgZone?.strength}`);
      
    } catch (e) {
      console.error(`Error analyzing ${sym}:`, e);
    }
  }
}

runTests();


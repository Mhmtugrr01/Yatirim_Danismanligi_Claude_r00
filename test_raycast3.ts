import { getLiveAssetCandles } from './server/market-data';

async function run() {
  const candles = await getLiveAssetCandles({ symbol: 'AAPL', class: 'stock', minVolume: 0, description: '' } as any, '1h', 200);
  if (!candles || candles.length === 0) { return; }
  
  const lookback = candles.slice(-150);
  
  let maxIdx = 0;
  let maxPrice = lookback[0].high;
  for(let i=1; i<lookback.length; i++) {
    if(lookback[i].high > maxPrice) {
      maxPrice = lookback[i].high;
      maxIdx = i;
    }
  }
  
  console.log(`Global Max at index ${maxIdx} with price ${maxPrice}`);
  
  let bestLine = null;
  let bestLength = 0;
  
  // For every point after global max
  for(let j = maxIdx + 1; j < lookback.length - 1; j++) {
    const slope = (lookback[j].high - lookback[maxIdx].high) / (j - maxIdx);
    
    // Check if clipped between maxIdx and j
    let isClipped = false;
    for(let k = maxIdx + 1; k < j; k++) {
      const linePrice = maxPrice + slope * (k - maxIdx);
      if(lookback[k].high > linePrice + 0.0001) {
        isClipped = true;
        break;
      }
    }
    
    if(!isClipped) {
      // Find how long it survives
      let surviveIdx = j;
      for(let k = j + 1; k < lookback.length; k++) {
        const linePrice = maxPrice + slope * (k - maxIdx);
        // If price breaks above it, it dies
        if(lookback[k].high > linePrice + 0.0001) {
          break;
        }
        surviveIdx = k;
      }
      
      const survivalLength = surviveIdx - maxIdx;
      console.log(`Line to ${j} survives until ${surviveIdx} (len: ${survivalLength}), slope: ${slope.toFixed(2)}`);
      
      if(survivalLength > bestLength) {
        bestLength = survivalLength;
        bestLine = { p1: maxIdx, p2: j, survive: surviveIdx, slope };
      }
    }
  }
  
  console.log("Best Line:", bestLine);
}
run().catch(console.error);

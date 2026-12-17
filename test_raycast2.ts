import { getLiveAssetCandles } from './server/market-data';

async function run() {
  const candles = await getLiveAssetCandles({ symbol: 'AAPL', class: 'stock', minVolume: 0, description: '' } as any, '1h', 200);
  if (!candles || candles.length === 0) { return; }
  
  const lookback = candles.slice(-150);
  
  // Find upper hull
  let maxIdx = 0;
  let maxPrice = lookback[0].high;
  for(let i=1; i<lookback.length; i++) {
    if(lookback[i].high > maxPrice) {
      maxPrice = lookback[i].high;
      maxIdx = i;
    }
  }
  
  let currentIdx = maxIdx;
  const hullPoints = [currentIdx];
  
  while(currentIdx < lookback.length - 1) {
    let bestSlope = -Infinity;
    let nextIdx = currentIdx + 1;
    for(let j = currentIdx + 1; j < lookback.length; j++) {
      const slope = (lookback[j].high - lookback[currentIdx].high) / (j - currentIdx);
      if (slope >= bestSlope) {
        bestSlope = slope;
        nextIdx = j;
      }
    }
    hullPoints.push(nextIdx);
    currentIdx = nextIdx;
  }
  
  console.log("Hull points (indices):", hullPoints);
}
run().catch(console.error);

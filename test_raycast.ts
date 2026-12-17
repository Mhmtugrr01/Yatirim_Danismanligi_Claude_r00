import { getLiveAssetCandles } from './server/market-data';

async function run() {
  const candles = await getLiveAssetCandles({ symbol: 'AAPL', class: 'stock', minVolume: 0, description: '' } as any, '1h', 200);
  if (!candles || candles.length === 0) {
    console.log("No data");
    return;
  }
  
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
  
  for(let i=0; i<hullPoints.length-1; i++) {
    const i1 = hullPoints[i];
    const i2 = hullPoints[i+1];
    const p1 = lookback[i1].high;
    const p2 = lookback[i2].high;
    const slope = (p2 - p1) / (i2 - i1);
    
    console.log(`Segment ${i+1}: idx ${i1} (${p1}) -> idx ${i2} (${p2}), slope: ${slope.toFixed(2)}, len: ${i2 - i1}`);
    
    let maxClip = 0;
    for(let k = i1 + 1; k < i2; k++) {
      const linePrice = p1 + slope * (k - i1);
      if (lookback[k].high > linePrice + 0.0001) {
         maxClip = Math.max(maxClip, lookback[k].high - linePrice);
      }
    }
    console.log(`  Max clipping distance: ${maxClip}`);
  }
}

run().catch(console.error);

const fs = require('fs');
let content = fs.readFileSync('server/trendline-solver.ts', 'utf8');

// Find checkBOS function
const startIdx = content.indexOf('export function checkBOS(');
if (startIdx === -1) throw new Error("Not found checkBOS");
// Find the end of checkBOS function
// It ends right before "export function trackOpenPosition" or something similar.
const nextExport = content.indexOf('export function', startIdx + 10);
let bosContent = content.substring(startIdx, nextExport !== -1 ? nextExport : undefined);

// I will just replace the whole body of the function in a targeted way.
let newBosContent = `export function checkBOS(
  candles: Candle[], 
  line: Trendline | null, 
  currentAtr?: number, 
  prevAtr?: number,
  timeframe?: string,
  m15Candles?: Candle[]
) {
  if (!line || candles.length < 2 || line.touches < 2) return { detected: false };

  let maturityMultiplier = 1.0;
  const barsSinceAnchor = candles.length - 1 - line.point1.index;
  
  if (barsSinceAnchor < 20) {
    maturityMultiplier = 0.85;
  } else if (barsSinceAnchor > 100) {
    if (currentAtr && prevAtr && currentAtr < prevAtr) {
      maturityMultiplier = 1.15;
    } else {
      maturityMultiplier = 0.85;
    }
  } else {
    maturityMultiplier = 1.0;
  }

  const lastIdx = candles.length - 1;
  const prevIdx = lastIdx - 1;
  const prev2Idx = lastIdx - 2;
  
  if (prev2Idx < 0) return { detected: false };

  const lineAtLast = line.point1.price + line.slope * (lastIdx - line.point1.index);
  const lineAtPrev = line.point1.price + line.slope * (prevIdx - line.point1.index);
  
  const lastCandle = candles[lastIdx];
  const prevCandle = candles[prevIdx];

  if (line.type === 'RESISTANCE') {
    let isBroke = false;
    let breakIndex = -1;

    // Strict Body Close Rule for all timeframes (Closed candles only)
    if (lastCandle.close > lineAtLast && prevCandle.close <= lineAtPrev * 1.002) {
      isBroke = true;
      breakIndex = lastIdx;
    } else if (prevCandle.close > lineAtPrev && lastCandle.close >= lineAtLast * 0.998) {
      isBroke = true;
      breakIndex = prevIdx;
    }

    if (isBroke) {
      const isRetracingDeep = (lastCandle.low < lineAtLast) && 
        ((lineAtLast - lastCandle.low) > (lastCandle.high - lastCandle.low) * 0.7);
      
      if (!isRetracingDeep) {
        return { 
          detected: true, 
          direction: 'LONG' as const, 
          level: lineAtLast, 
          maturityMultiplier: maturityMultiplier,
          touches: line.touches, 
          breakIndex, 
          confirmIndex: lastIdx
        };
      }
    }
  } else {
    let isBroke = false;
    let breakIndex = -1;

    // Strict Body Close Rule for all timeframes (Closed candles only)
    if (lastCandle.close < lineAtLast && prevCandle.close >= lineAtPrev * 0.998) {
      isBroke = true;
      breakIndex = lastIdx;
    } else if (prevCandle.close < lineAtPrev && lastCandle.close <= lineAtLast * 1.002) {
      isBroke = true;
      breakIndex = prevIdx;
    }

    if (isBroke) {
      const isRetracingDeep = (lastCandle.high > lineAtLast) && 
        ((lastCandle.high - lineAtLast) > (lastCandle.high - lastCandle.low) * 0.7);
        
      if (!isRetracingDeep) {
        return { 
          detected: true, 
          direction: 'SHORT' as const, 
          level: lineAtLast, 
          maturityMultiplier: maturityMultiplier,
          touches: line.touches, 
          breakIndex, 
          confirmIndex: lastIdx
        };
      }
    }
  }

  return { detected: false };
}
\n`;

content = content.replace(bosContent, newBosContent);
fs.writeFileSync('server/trendline-solver.ts', content);

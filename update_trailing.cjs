const fs = require('fs');
const file = 'server/quant-engine.trailing.ts';
let content = fs.readFileSync(file, 'utf8');
content = content.replace(/export function evaluateTrailingExit\(candles: Candle\[\], isLong: boolean\): \{ isBroken: boolean; lineLevel: number \} \{[\s\S]*?return \{ isBroken: false, lineLevel: 0 \};\n\}/, 
`export function evaluateTrailingExit(candles: Candle[], isLong: boolean, timeframe: string = '15m'): { isBroken: boolean; lineLevel: number } {
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(candles, timeframe);
  
  if (isLong) {
    if (operativeSupport) {
      return { isBroken: operativeSupport.isBroken, lineLevel: operativeSupport.linePriceNow };
    }
  } else {
    if (operativeResistance) {
      return { isBroken: operativeResistance.isBroken, lineLevel: operativeResistance.linePriceNow };
    }
  }

  return { isBroken: false, lineLevel: 0 };
}`);
fs.writeFileSync(file, content);

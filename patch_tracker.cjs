const fs = require('fs');
let code = fs.readFileSync('server/signal-tracker.ts', 'utf8');

code = code.replace(
  `if (realAtr === 0) {
          realAtr = distToT1 > 0 ? distToT1 * 0.5 : benchmarkEntryPrice * 0.015; // fallback
        }`,
  `if (realAtr <= 0) {
          realAtr = distToT1 > 0 ? distToT1 * 0.5 : benchmarkEntryPrice * 0.02; // We must have a non-zero atr for tracking logic. Or better, fetch live ATR!
          // Actually, if we have h4Candles, we can calculate it:
          if (fetchedH4Candles && h4Candles.length > 14) {
             const { calculateATR } = require('./quant-engine');
             realAtr = calculateATR(h4Candles, 14);
          }
          if (realAtr <= 0) {
             console.warn('[Signal Tracker] Gerçek ATR hesaplanamadı, bu döngü atlanıyor.');
             continue; 
          }
        }`
);

fs.writeFileSync('server/signal-tracker.ts', code);
console.log('Tracker patched.');

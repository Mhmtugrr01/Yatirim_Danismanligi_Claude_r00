const fs = require('fs');
let code = fs.readFileSync('server/quant-engine.ts', 'utf8');

// ATR fallback removal 1
code = code.replace(
  `const fallbackAtr = candles.length > 0 ? candles[candles.length - 1].close * 0.005 : 0;
  const minDepth = (atr > 0 ? atr : fallbackAtr) * 1.5;`,
  `if (atr <= 0) return { detected: false, type: 'NONE', strength: 'NONE', pivotPrices: [0, 0], pivotRsi: [0, 0] };
  const minDepth = atr * 1.5;`
);

// ATR fallback removal 2
code = code.replace(
  `const atrD = D(currentAtr > 0 ? currentAtr : currentPrice * 0.018);`,
  `if (currentAtr <= 0) return null;
  const atrD = D(currentAtr);`
);

fs.writeFileSync('server/quant-engine.ts', code);
console.log('ATR fallback patched.');

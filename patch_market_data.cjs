const fs = require('fs');
let code = fs.readFileSync('server/market-data.ts', 'utf8');

code = code.replace(
  `if (dxyVal === undefined || vixVal === undefined || usdtDominance === undefined || btcDominance === undefined) {`,
  `if (dxyVal === undefined || vixVal === undefined || usdtDominance === undefined || btcDominance === undefined || us10yVal === undefined) {`
);

code = code.replace(
  `throw new Error('[Gerçek Veri Eksikliği] Makro veriler (DXY, VIX, USDT.D, BTC.D) API\\'lerden veya önbellekten sağlanamadı. Sabit/Sahte veri (mock) kullanımı yasaktır.');`,
  `throw new Error('[Gerçek Veri Eksikliği] Makro veriler (DXY, VIX, USDT.D, BTC.D, US10Y) API\\'lerden veya önbellekten sağlanamadı. Sabit/Sahte veri (mock) kullanımı yasaktır.');`
);

code = code.replace(
  `value: +(us10yVal?.toFixed(2) || 4.5),`,
  `value: +(us10yVal.toFixed(2)),`
);

fs.writeFileSync('server/market-data.ts', code);
console.log('Patched market-data.ts');

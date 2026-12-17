const fs = require('fs');
let content = fs.readFileSync('server/quant-engine.dpm.ts', 'utf8');

content = content.replace(
  'if (time <= candles[0].time) return 0;',
  `if (time <= candles[0].time) {
    let avgMsPerBar = 3600000;
    if (candles.length > 1) {
       avgMsPerBar = (candles[candles.length - 1].time - candles[0].time) / (candles.length - 1);
    }
    return (time - candles[0].time) / avgMsPerBar;
  }`
);

fs.writeFileSync('server/quant-engine.dpm.ts', content);

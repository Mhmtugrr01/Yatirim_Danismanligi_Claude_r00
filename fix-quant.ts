import fs from 'fs';
let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const target1 = `      if (weeklyBias === direction) mtfAlignCount++;
      if (dailyBias === direction) mtfAlignCount++;
      const h4Trend = h4Candles[h4Candles.length - 1]?.close >= primaryIndicators.ema50 ? 'LONG' : 'SHORT';
      if (h4Trend === direction) mtfAlignCount++;
      if (direction === direction) mtfAlignCount++; // BOS Direction
      if (hasRsiTrigger) mtfAlignCount++;`;

const repl1 = `      const dirBias = direction === 'LONG' ? 'BULLISH' : 'BEARISH';
      if (weeklyBias === dirBias) mtfAlignCount++;
      if (dailyBias === dirBias) mtfAlignCount++;
      const h4Trend = h4Candles[h4Candles.length - 1]?.close >= primaryIndicators.ema50 ? 'LONG' : 'SHORT';
      if (h4Trend === direction) mtfAlignCount++;
      if (direction === direction) mtfAlignCount++; // BOS Direction
      if (hasRsiTrigger) mtfAlignCount++;`;
content = content.replace(target1, repl1);

const target2 = `      let exhScore = 0;
      if (primaryIndicators.exhaustion?.detected && primaryIndicators.exhaustion.direction === direction) {
        exhScore = wExh;
      }`;
const repl2 = `      let exhScore = 0;
      const exhDir = direction === 'LONG' ? 'BULLISH' : 'BEARISH';
      if (primaryIndicators.exhaustion?.detected && primaryIndicators.exhaustion.direction === exhDir) {
        exhScore = wExh;
      }`;
content = content.replace(target2, repl2);

fs.writeFileSync('server/quant-engine.ts', content);

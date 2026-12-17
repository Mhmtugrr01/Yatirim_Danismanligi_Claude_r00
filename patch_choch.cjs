const fs = require('fs');
let code = fs.readFileSync('server/quant-engine.ts', 'utf8');

const oldChochLogic = `  if (lookbackSwingsHigh.length > 0) {
    // Scan from most recent swing high back through major resistance levels
    for (let si = lookbackSwingsHigh.length - 1; si >= 0; si--) {
      const targetHigh = lookbackSwingsHigh[si];
      for (let gi = Math.max(recentStart, targetHigh.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close > targetHigh.price && (prevC.close <= targetHigh.price || c.open < targetHigh.price);
        
        // NEW: Pump & Dump Rejection Candle Filter
        let isRejection = false;
        if (isBreak && c.close > c.open) {
          const wickLength = c.high - c.close;
          const bodyLength = c.close - c.open;
          if (wickLength > bodyLength) isRejection = true;
        }
        
        if (isBreak && !isRejection) {
          structureBreak = {
            detected: true,
            type: 'BULLISH_CHOCH',
            brokenLevel: targetHigh.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetHigh.time
          };
          structureBreakGlobalIndex = gi;
          break;
        }
      }
      if (structureBreak.detected) break;
    }
  }

  if (!structureBreak.detected && lookbackSwingsLow.length > 0) {
    for (let si = lookbackSwingsLow.length - 1; si >= 0; si--) {
      const targetLow = lookbackSwingsLow[si];
      for (let gi = Math.max(recentStart, targetLow.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close < targetLow.price && (prevC.close >= targetLow.price || c.open > targetLow.price);
        
        // NEW: Dump & Pump Rejection Candle Filter
        let isRejection = false;
        if (isBreak && c.close < c.open) {
          const wickLength = c.close - c.low;
          const bodyLength = c.open - c.close;
          if (wickLength > bodyLength) isRejection = true;
        }

        if (isBreak && !isRejection) {
          structureBreak = {
            detected: true,
            type: 'BEARISH_CHOCH',
            brokenLevel: targetLow.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetLow.time
          };
          structureBreakGlobalIndex = gi;
          break;
        }
      }
      if (structureBreak.detected) break;
    }
  }`;

const newChochLogic = `  let candidateBullish: any = null;
  let candidateBearish: any = null;
  let candidateBullishIdx = -1;
  let candidateBearishIdx = -1;

  if (lookbackSwingsHigh.length > 0) {
    for (let si = lookbackSwingsHigh.length - 1; si >= 0; si--) {
      const targetHigh = lookbackSwingsHigh[si];
      for (let gi = Math.max(recentStart, targetHigh.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close > targetHigh.price && (prevC.close <= targetHigh.price || c.open < targetHigh.price);
        
        let isRejection = false;
        if (isBreak && c.close > c.open) {
          const wickLength = c.high - c.close;
          const bodyLength = c.close - c.open;
          if (wickLength > bodyLength) isRejection = true;
        }
        
        if (isBreak && !isRejection) {
          candidateBullish = {
            detected: true,
            type: 'BULLISH_CHOCH',
            brokenLevel: targetHigh.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetHigh.time
          };
          candidateBullishIdx = gi;
          break;
        }
      }
      if (candidateBullish) break;
    }
  }

  if (lookbackSwingsLow.length > 0) {
    for (let si = lookbackSwingsLow.length - 1; si >= 0; si--) {
      const targetLow = lookbackSwingsLow[si];
      for (let gi = Math.max(recentStart, targetLow.index + 1); gi < candles.length; gi++) {
        const c = candles[gi];
        const prevC = gi > 0 ? candles[gi - 1] : c;
        const isBreak = c.close < targetLow.price && (prevC.close >= targetLow.price || c.open > targetLow.price);
        
        let isRejection = false;
        if (isBreak && c.close < c.open) {
          const wickLength = c.close - c.low;
          const bodyLength = c.open - c.close;
          if (wickLength > bodyLength) isRejection = true;
        }

        if (isBreak && !isRejection) {
          candidateBearish = {
            detected: true,
            type: 'BEARISH_CHOCH',
            brokenLevel: targetLow.price,
            breakCandleClose: c.close,
            isBodyBreak: true,
            breakCandleTime: c.time,
            brokenLevelTime: targetLow.time
          };
          candidateBearishIdx = gi;
          break;
        }
      }
      if (candidateBearish) break;
    }
  }

  if (candidateBullish && candidateBearish) {
    if (candidateBullishIdx >= candidateBearishIdx) {
      structureBreak = candidateBullish;
      structureBreakGlobalIndex = candidateBullishIdx;
    } else {
      structureBreak = candidateBearish;
      structureBreakGlobalIndex = candidateBearishIdx;
    }
  } else if (candidateBullish) {
    structureBreak = candidateBullish;
    structureBreakGlobalIndex = candidateBullishIdx;
  } else if (candidateBearish) {
    structureBreak = candidateBearish;
    structureBreakGlobalIndex = candidateBearishIdx;
  }`;

if (code.includes('if (!structureBreak.detected && lookbackSwingsLow.length > 0) {')) {
  code = code.replace(oldChochLogic, newChochLogic);
  fs.writeFileSync('server/quant-engine.ts', code);
  console.log('CHOCH logic patched successfully.');
} else {
  console.log('CHOCH logic not found! Aborting patch.');
}

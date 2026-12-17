import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const targetStr = `  // 2. Liquidity Sweep / Second Path (MADDE 2)
  let liquiditySweep: TechnicalIndicators['liquiditySweep'] = {
    detected: false,
    sweptLevel: 0,
    sweepWickPrice: 0,
    type: 'NONE',
    sweepCandleTime: 0
  };
  let sweepCandleIndex = -1;

  const sweepCeilingIndex = structureBreak.detected ? structureBreakGlobalIndex : candles.length;
  const sweepScanStart = Math.max(0, candles.length - RECENT_WINDOW - 5);

  const isBullishChoch = structureBreak.detected && structureBreak.type.includes('BULLISH');
  const isBearishChoch = structureBreak.detected && structureBreak.type.includes('BEARISH');

  // ONLY scan for BULLISH SWEEP if it's a BULLISH CHOCH (or if no CHOCH and we are just scanning)
  if (!isBearishChoch && lookbackSwingsLow.length > 0) {
    for (const swing of lookbackSwingsLow) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.low < swing.price && c.close > swing.price) {
          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.low,
            type: 'BULLISH_SWEEP',
            sweepCandleTime: c.time
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }

  // ONLY scan for BEARISH SWEEP if it's a BEARISH CHOCH (or if no CHOCH and no Bullish Sweep)
  if (!liquiditySweep.detected && !isBullishChoch && lookbackSwingsHigh.length > 0) {
    for (const swing of lookbackSwingsHigh) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.high > swing.price && c.close < swing.price) {
          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.high,
            type: 'BEARISH_SWEEP',
            sweepCandleTime: c.time
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }`;

const replacementStr = `  // 2. Liquidity Sweep / Second Path (MADDE 2 & R03 Section 7)
  let liquiditySweep: TechnicalIndicators['liquiditySweep'] & { scoreBonus?: number } = {
    detected: false,
    sweptLevel: 0,
    sweepWickPrice: 0,
    type: 'NONE',
    sweepCandleTime: 0,
    scoreBonus: 0
  };
  let sweepCandleIndex = -1;

  const sweepCeilingIndex = structureBreak.detected ? structureBreakGlobalIndex : candles.length;
  const sweepScanStart = Math.max(0, candles.length - RECENT_WINDOW - 5);

  const isBullishChoch = structureBreak.detected && structureBreak.type.includes('BULLISH');
  const isBearishChoch = structureBreak.detected && structureBreak.type.includes('BEARISH');
  
  // Helper for R03 Vol & Reaction
  const checkSweepReaction = (gi: number, type: 'BULLISH' | 'BEARISH', wickLen: number) => {
    let bonus = 0;
    const c = candles[gi];
    const nextC = gi + 1 < candles.length ? candles[gi + 1] : null;
    
    const volWindow = candles.slice(Math.max(0, gi - 20), gi);
    const avgVol = volWindow.reduce((s, x) => s + (x.volume || 0), 0) / (volWindow.length || 1);
    
    // Vol filter
    if (c.volume && c.volume >= avgVol * 1.5) bonus += 3;
    else if (nextC && nextC.volume && nextC.volume >= avgVol * 1.5) bonus += 3;
    
    // Reaction filter
    if (nextC) {
      if (type === 'BULLISH' && nextC.close > c.close) {
        if ((nextC.close - c.close) >= wickLen * 0.6) bonus += 5;
      } else if (type === 'BEARISH' && nextC.close < c.close) {
        if ((c.close - nextC.close) >= wickLen * 0.6) bonus += 5;
      }
    }
    return bonus;
  };
  
  // Helper for Equal Highs/Lows
  const checkEqualLevels = (swings: typeof lookbackSwingsLow, price: number) => {
    let count = 0;
    for (const s of swings) {
      if (Math.abs(s.price - price) / price <= 0.002) count++;
    }
    return count > 1 ? 5 : 0; // Bonus for sweeping equal highs/lows
  };

  // ONLY scan for BULLISH SWEEP if it's a BULLISH CHOCH (or if no CHOCH and we are just scanning)
  if (!isBearishChoch && lookbackSwingsLow.length > 0) {
    for (const swing of lookbackSwingsLow) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.low < swing.price && c.close > swing.price) {
          const wickLen = Math.min(c.open, c.close) - c.low;
          let baseBonus = 5; // Base sweep
          baseBonus += checkSweepReaction(gi, 'BULLISH', wickLen);
          baseBonus += checkEqualLevels(lookbackSwingsLow, swing.price);
          
          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.low,
            type: 'BULLISH_SWEEP',
            sweepCandleTime: c.time,
            scoreBonus: Math.min(baseBonus, 15) // Cap at 15
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }

  // ONLY scan for BEARISH SWEEP if it's a BEARISH CHOCH (or if no CHOCH and no Bullish Sweep)
  if (!liquiditySweep.detected && !isBullishChoch && lookbackSwingsHigh.length > 0) {
    for (const swing of lookbackSwingsHigh) {
      const startGi = Math.max(swing.index + 1, sweepScanStart);
      for (let gi = startGi; gi < sweepCeilingIndex; gi++) {
        const c = candles[gi];
        if (c.high > swing.price && c.close < swing.price) {
          const wickLen = c.high - Math.max(c.open, c.close);
          let baseBonus = 5;
          baseBonus += checkSweepReaction(gi, 'BEARISH', wickLen);
          baseBonus += checkEqualLevels(lookbackSwingsHigh, swing.price);
          
          liquiditySweep = {
            detected: true,
            sweptLevel: swing.price,
            sweepWickPrice: c.high,
            type: 'BEARISH_SWEEP',
            sweepCandleTime: c.time,
            scoreBonus: Math.min(baseBonus, 15)
          };
          sweepCandleIndex = gi;
          break;
        }
      }
      if (liquiditySweep.detected) break;
    }
  }`;

content = content.replace(targetStr, replacementStr);
fs.writeFileSync('server/quant-engine.ts', content);

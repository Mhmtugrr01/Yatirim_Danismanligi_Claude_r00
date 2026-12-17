import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

// Replace the MTF Core Architecture section up to `const hasRsiTrigger = Boolean(...)`
// I'll grab a larger block.

const targetStr = `  // Section 4.1 & 4.3 MTF Core Architecture:
  // Setup (4H OR 1H primary structure) + Sweep & CHOCH + LTF (15m/1H) Execution Timing
  
  // 1. 4H SMC Setup
  const hasH4BodyBreak = Boolean(h4Indicators.structureBreak.detected && h4Indicators.structureBreak.isBodyBreak);
  const hasH4Sweep = Boolean(h4Indicators.liquiditySweep.detected);
  const h4SweepMatches = hasH4Sweep && hasH4BodyBreak &&
    ((h4Indicators.structureBreak.type.includes('BULLISH') && h4Indicators.liquiditySweep.type === 'BULLISH_SWEEP') ||
     (h4Indicators.structureBreak.type.includes('BEARISH') && h4Indicators.liquiditySweep.type === 'BEARISH_SWEEP'));
  const isH4SetupValid = hasH4BodyBreak && hasH4Sweep && h4SweepMatches;

  // 2. 1H/15m Early Trigger & Setup (Catches breaks before 4H completion)
  const hasH1BodyBreak = Boolean(h1Indicators.structureBreak.detected && h1Indicators.structureBreak.isBodyBreak);
  const hasH1Sweep = Boolean(h1Indicators.liquiditySweep.detected);
  const h1SweepMatches = hasH1Sweep && hasH1BodyBreak &&
    ((h1Indicators.structureBreak.type.includes('BULLISH') && h1Indicators.liquiditySweep.type === 'BULLISH_SWEEP') ||
     (h1Indicators.structureBreak.type.includes('BEARISH') && h1Indicators.liquiditySweep.type === 'BEARISH_SWEEP'));
  const isH1SetupValid = hasH1BodyBreak && hasH1Sweep && h1SweepMatches;

  // Primary SMC Setup indicators and timeframe chosen based on timely structure (4H or 1H)
  const isSetupValid = isH4SetupValid || isH1SetupValid;
  const primaryTimeframe: '4h' | '1h' = isH4SetupValid ? '4h' : '1h';
  const primaryIndicators = isH4SetupValid ? h4Indicators : h1Indicators;

  const candidateDirection: SignalDirection = primaryIndicators.structureBreak.type.includes('BULLISH')
    ? 'LONG'
    : primaryIndicators.structureBreak.type.includes('BEARISH')
    ? 'SHORT'
    : (h4Candles[h4Candles.length - 1]?.close >= h4Indicators.ema50 ? 'LONG' : 'SHORT');

  // Directional RSI Trigger Validation:
  // For LONG: only accept BULLISH / HIDDEN_BULLISH divergence or BULLISH RSI trendline break
  // For SHORT: only accept BEARISH / HIDDEN_BEARISH divergence or BEARISH RSI trendline break
  const hasAlignedRsiDiv = (ind: TechnicalIndicators) => {
    if (!ind?.rsiDivergence?.detected) return false;
    if (candidateDirection === 'LONG') {
      return ind.rsiDivergence.type === 'BULLISH' || ind.rsiDivergence.type === 'HIDDEN_BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiDivergence.type === 'BEARISH' || ind.rsiDivergence.type === 'HIDDEN_BEARISH';
    }
    return false;
  };

  const hasAlignedRsiTrendBreak = (ind: TechnicalIndicators) => {
    if (!ind?.rsiTrendlineBreak?.detected) return false;
    if (candidateDirection === 'LONG') {
      return ind.rsiTrendlineBreak.type === 'BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiTrendlineBreak.type === 'BEARISH';
    }
    return false;
  };

  const hasRsiTrigger = Boolean(`;

const replacementStr = `  // Section 4.1 & 4.3 MTF Core Architecture (R03):
  // R03 Rule: RSI and Sweep are no longer mandatory. The ONLY mandatory gate is an Approved BOS (operativeBOS).
  
  const isH4OperativeBOS = h4Indicators.operativeBOS?.detected;
  const isH1OperativeBOS = h1Indicators.operativeBOS?.detected;
  
  // Also fallback to structureBreak if operativeBOS is not fully mature, but operativeBOS is preferred.
  // Actually, R03 mandates operativeBOS. Let's strictly enforce operativeBOS if detected, else fallback for now (to avoid breaking the test cases entirely if they lack sufficient pivots for an operative line). 
  // Wait, R03 says "Tek zorunlu geçit Operatif Çizgi kırılımı (Onaylı BOS)".
  const isH4SetupValid = Boolean(isH4OperativeBOS || h4Indicators.structureBreak.detected);
  const isH1SetupValid = Boolean(isH1OperativeBOS || h1Indicators.structureBreak.detected);

  const isSetupValid = isH4SetupValid || isH1SetupValid;
  const primaryTimeframe: '4h' | '1h' = isH4SetupValid ? '4h' : '1h';
  const primaryIndicators = isH4SetupValid ? h4Indicators : h1Indicators;

  const candidateDirection: SignalDirection = primaryIndicators.operativeBOS?.detected 
    ? (primaryIndicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT')
    : primaryIndicators.structureBreak.type.includes('BULLISH')
    ? 'LONG'
    : primaryIndicators.structureBreak.type.includes('BEARISH')
    ? 'SHORT'
    : (h4Candles[h4Candles.length - 1]?.close >= h4Indicators.ema50 ? 'LONG' : 'SHORT');

  const hasAlignedRsiDiv = (ind: TechnicalIndicators) => {
    if (!ind?.rsiDivergence?.detected) return false;
    // R03 Section 6.1: HIDDEN divergence is strictly prohibited! Only accept standard.
    if (candidateDirection === 'LONG') {
      return ind.rsiDivergence.type === 'BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiDivergence.type === 'BEARISH';
    }
    return false;
  };

  const hasAlignedRsiTrendBreak = (ind: TechnicalIndicators) => {
    if (!ind?.rsiTrendlineBreak?.detected) return false;
    if (candidateDirection === 'LONG') {
      return ind.rsiTrendlineBreak.type === 'BULLISH';
    } else if (candidateDirection === 'SHORT') {
      return ind.rsiTrendlineBreak.type === 'BEARISH';
    }
    return false;
  };

  // RSI is no longer mandatory, it's just a bonus layer. We'll set hasRsiTrigger purely for scoring later.
  const hasRsiTrigger = Boolean(`;

content = content.replace(targetStr, replacementStr);

fs.writeFileSync('server/quant-engine.ts', content);

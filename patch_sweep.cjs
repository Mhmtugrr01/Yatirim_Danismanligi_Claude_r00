const fs = require('fs');
let code = fs.readFileSync('server/quant-engine.ts', 'utf8');

// Patch 1: Remove setting liquiditySweep.detected = true for clean higher low / lower high
code = code.replace(
  `  if (!liquiditySweep.detected && (hasCleanHigherLow || hasCleanLowerHigh)) {
    liquiditySweep.detected = true;
    liquiditySweep.type = liquidityTriggerType;
    liquiditySweep.sweptLevel = hasCleanHigherLow ? cleanHigherLowPrice : cleanLowerHighPrice;
    liquiditySweep.sweepWickPrice = hasCleanHigherLow ? cleanHigherLowPrice : cleanLowerHighPrice;
  }`,
  `  // !liquiditySweep.detected logic removed to enforce STRICT wick sweep requirement.`
);

// Patch 2: Remove CLEAN_HIGHER_LOW and CLEAN_LOWER_HIGH from H4 and H1 setup matching
code = code.replace(
  `((h4Indicators.structureBreak.type.includes('BULLISH') && (h4Indicators.liquiditySweep.type === 'BULLISH_SWEEP' || h4Indicators.liquiditySweep.type === 'CLEAN_HIGHER_LOW')) ||
     (h4Indicators.structureBreak.type.includes('BEARISH') && (h4Indicators.liquiditySweep.type === 'BEARISH_SWEEP' || h4Indicators.liquiditySweep.type === 'CLEAN_LOWER_HIGH')))`,
  `((h4Indicators.structureBreak.type.includes('BULLISH') && h4Indicators.liquiditySweep.type === 'BULLISH_SWEEP') ||
     (h4Indicators.structureBreak.type.includes('BEARISH') && h4Indicators.liquiditySweep.type === 'BEARISH_SWEEP'))`
);

code = code.replace(
  `((h1Indicators.structureBreak.type.includes('BULLISH') && (h1Indicators.liquiditySweep.type === 'BULLISH_SWEEP' || h1Indicators.liquiditySweep.type === 'CLEAN_HIGHER_LOW')) ||
     (h1Indicators.structureBreak.type.includes('BEARISH') && (h1Indicators.liquiditySweep.type === 'BEARISH_SWEEP' || h1Indicators.liquiditySweep.type === 'CLEAN_LOWER_HIGH')))`,
  `((h1Indicators.structureBreak.type.includes('BULLISH') && h1Indicators.liquiditySweep.type === 'BULLISH_SWEEP') ||
     (h1Indicators.structureBreak.type.includes('BEARISH') && h1Indicators.liquiditySweep.type === 'BEARISH_SWEEP'))`
);

// Patch 3: MTF gate enforcement (if weekly/daily is bearish, H4 bullish is hard-rejected).
// Let's first read how MTF gate is currently working.
fs.writeFileSync('server/quant-engine.ts', code);
console.log('Sweep logic patched.');

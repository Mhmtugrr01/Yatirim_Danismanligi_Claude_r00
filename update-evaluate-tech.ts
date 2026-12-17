import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const importStr = `import { cleanCandles } from './z-score';`;
const addImport = `import { cleanCandles } from './z-score';\nimport { findOperativeTrendlines, checkBOS } from './trendline-solver';`;
content = content.replace(importStr, addImport);

const targetStr = `  // Convert raw local pivot indices to global candle indices
  const pivotHighs = rawPivotHighs.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  const pivotLows = rawPivotLows.map(p => ({ ...p, localIndex: p.index, index: p.index }));`;

const replacement = `  // Convert raw local pivot indices to global candle indices
  const pivotHighs = rawPivotHighs.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  const pivotLows = rawPivotLows.map(p => ({ ...p, localIndex: p.index, index: p.index }));
  
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(analysisCandles, pivotHighs, pivotLows);
  const bosUp = checkBOS(analysisCandles, operativeResistance);
  const bosDown = checkBOS(analysisCandles, operativeSupport);
  
  let operativeBOS = { detected: false, direction: undefined as 'LONG' | 'SHORT' | undefined, level: 0, operativeLine: undefined as any };
  if (bosUp.detected) {
    operativeBOS = { detected: true, direction: 'LONG', level: bosUp.level, operativeLine: operativeResistance };
  } else if (bosDown.detected) {
    operativeBOS = { detected: true, direction: 'SHORT', level: bosDown.level, operativeLine: operativeSupport };
  }`;

content = content.replace(targetStr, replacement);

const returnStr = `    volumeExpansionRatio: (candles[lastIdx].volume || 1) / (avgVolume || 1)
  };
}`;
const replaceReturnStr = `    volumeExpansionRatio: (candles[lastIdx].volume || 1) / (avgVolume || 1),
    operativeBOS
  };
}`;
content = content.replace(returnStr, replaceReturnStr);

fs.writeFileSync('server/quant-engine.ts', content);

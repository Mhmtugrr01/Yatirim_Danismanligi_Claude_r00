import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const typeTarget = `  operativeBOS?: { detected: boolean; direction?: 'LONG' | 'SHORT'; level: number; operativeLine?: any; maturityMultiplier: number };`;
const typeReplacement = `  operativeBOS?: { detected: boolean; direction?: 'LONG' | 'SHORT'; level: number; operativeLine?: any; maturityMultiplier: number };
  exhaustion?: { detected: boolean; direction?: 'BULLISH' | 'BEARISH'; scoreBonus: number };`;

content = content.replace(typeTarget, typeReplacement);

const evaluateTarget = `  const vwap = calculateVWAP(candles.slice(-24));`;
const evaluateReplacement = `  const vwap = calculateVWAP(candles.slice(-24));
  const exhaustion = evaluateExhaustion(candles, ema21Series);`;

content = content.replace(evaluateTarget, evaluateReplacement);

const returnTarget = `    vcpPattern
  };
}`;
const returnReplacement = `    vcpPattern,
    exhaustion
  };
}`;

content = content.replace(returnTarget, returnReplacement);

fs.writeFileSync('server/quant-engine.ts', content);

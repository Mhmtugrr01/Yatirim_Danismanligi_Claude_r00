import fs from 'fs';
let content = fs.readFileSync('server/types.ts', 'utf-8');

const target1 = `  operativeBOS?: {
    detected: boolean;
    direction?: 'LONG' | 'SHORT';
    level?: number;
    operativeLine?: any;
  };`;
const repl1 = `  operativeBOS?: {
    detected: boolean;
    direction?: 'LONG' | 'SHORT';
    level?: number;
    operativeLine?: any;
    maturityMultiplier?: number;
  };
  exhaustion?: {
    detected: boolean;
    direction?: 'BULLISH' | 'BEARISH';
    scoreBonus: number;
  };`;
content = content.replace(target1, repl1);

const target2 = `  liquiditySweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH' | 'NONE';
    sweepCandleTime?: number;
  };`;
const repl2 = `  liquiditySweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH' | 'NONE';
    sweepCandleTime?: number;
    scoreBonus?: number;
  };`;
content = content.replace(target2, repl2);

fs.writeFileSync('server/types.ts', content);

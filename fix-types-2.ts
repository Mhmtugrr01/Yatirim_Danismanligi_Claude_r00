import fs from 'fs';

let content = fs.readFileSync('server/types.ts', 'utf-8');

const target2 = `  liquiditySweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'NONE' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH';
    sweepCandleTime?: number;
  };`;
const repl2 = `  liquiditySweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'NONE' | 'CLEAN_HIGHER_LOW' | 'CLEAN_LOWER_HIGH';
    sweepCandleTime?: number;
    scoreBonus?: number;
  };`;
content = content.replace(target2, repl2);

fs.writeFileSync('server/types.ts', content);

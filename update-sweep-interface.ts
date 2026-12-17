import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

const target = `  liquiditySweep: { detected: boolean; sweptLevel: number; sweepWickPrice: number; type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'NONE'; sweepCandleTime?: number };`;
const replacement = `  liquiditySweep: { detected: boolean; sweptLevel: number; sweepWickPrice: number; type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP' | 'NONE'; sweepCandleTime?: number; scoreBonus?: number };`;

content = content.replace(target, replacement);
fs.writeFileSync('server/quant-engine.ts', content);

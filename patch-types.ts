import fs from 'fs';

let content = fs.readFileSync('server/types.ts', 'utf-8');

const target = `  isPartialCounterTrend?: boolean;
}`;
const replacement = `  isPartialCounterTrend?: boolean;
  matrixVolClass?: 'HIGH' | 'LOW';
  matrixTrendClass?: 'TREND' | 'RANGE';
}`;
content = content.replace(target, replacement);

fs.writeFileSync('server/types.ts', content);

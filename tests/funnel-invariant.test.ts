/**
 * Regression: a multi-timeframe asset must not inflate the asset-level funnel.
 * Reproduces the production failure:
 *   Stage "TF_ANALYZED" passed count (1174) exceeds entering count (298)
 */

import assert from 'node:assert';
import { executeCanonicalScanPipeline } from '../server/geometry/canonical-scan-pipeline';

function makeCandles(count: number, startPrice: number, stepMs: number) {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => {
    const base = startPrice + i * 0.1;
    return {
      time: now - (count - i) * stepMs,
      open: base,
      high: base + 0.6,
      low: base - 0.6,
      close: base + 0.2,
      volume: 1000 + i
    };
  });
}

async function main() {
  const bundle: any = {
    symbol: 'TESTUSDT',
    name: 'Test Asset',
    assetClass: 'CRYPTO',
    datasets: {
      '1h': makeCandles(1050, 100, 60 * 60 * 1000),
      '4h': makeCandles(800, 100, 4 * 60 * 60 * 1000),
      '1d': makeCandles(550, 100, 24 * 60 * 60 * 1000),
      '1w': makeCandles(300, 100, 7 * 24 * 60 * 60 * 1000)
    }
  };

  const res = await executeCanonicalScanPipeline([bundle], {
    environment: 'test',
    scanType: 'TEST'
  });

  const stages = res.stageSummaries as any;
  assert.ok(
    stages.TF_ANALYZED.passedCount <= stages.DATA_READY.passedCount,
    `TF_ANALYZED (${stages.TF_ANALYZED.passedCount}) must be <= DATA_READY (${stages.DATA_READY.passedCount})`
  );
  assert.ok(
    stages.VALID_LINES.passedCount <= stages.TF_ANALYZED.passedCount,
    `VALID_LINES (${stages.VALID_LINES.passedCount}) must be <= TF_ANALYZED (${stages.TF_ANALYZED.passedCount})`
  );
  assert.ok(
    stages.CONFIRMED.passedCount <= stages.TOUCH_ARMED.passedCount,
    `CONFIRMED (${stages.CONFIRMED.passedCount}) must be <= TOUCH_ARMED (${stages.TOUCH_ARMED.passedCount})`
  );

  console.log('✅ FUNNEL INVARIANT TEST PASSED');
  console.log(
    JSON.stringify(
      {
        DATA_READY: stages.DATA_READY.passedCount,
        TF_ANALYZED: stages.TF_ANALYZED.passedCount,
        VALID_LINES: stages.VALID_LINES.passedCount,
        TOUCH_ARMED: stages.TOUCH_ARMED.passedCount,
        CONFIRMED: stages.CONFIRMED.passedCount
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('❌ FUNNEL INVARIANT TEST FAILED');
  console.error(err);
  process.exit(1);
});

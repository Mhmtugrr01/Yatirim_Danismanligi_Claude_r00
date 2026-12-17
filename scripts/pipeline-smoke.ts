/**
 * Canonical pipeline smoke on a small real US-stock subset.
 * Bypasses the macro stage (which is unavailable in this sandbox due to TLS),
 * so we can see whether the funnel now reaches candidates.
 */

import { getAssetUniverse } from '../server/market-data';
import { buildAssetCandleBundle } from '../server/agents/orchestrator';
import { executeCanonicalScanPipeline } from '../server/geometry/canonical-scan-pipeline';

async function main() {
  const universe = await getAssetUniverse();
  const us = universe.filter((a) => a.assetType === 'us_stock').slice(0, 12);
  const bundles: any[] = [];

  for (const asset of us) {
    try {
      const bundle = await buildAssetCandleBundle(asset);
      if (bundle) bundles.push(bundle);
    } catch {
      // skip a single data failure
    }
  }

  const res = await executeCanonicalScanPipeline(bundles, {
    environment: 'test',
    scanType: 'TEST'
  });

  const stages: Record<string, any> = {};
  for (const [k, v] of Object.entries(res.stageSummaries as any)) {
    stages[k] = {
      entering: (v as any).enteringCount,
      passed: (v as any).passedCount,
      rejected: (v as any).rejectedCount
    };
  }

  console.log(
    'PIPELINE_RESULT ' +
      JSON.stringify({
        selectedAssets: us.length,
        bundles: bundles.length,
        eligible: res.eligibleCandidates.length,
        curated: res.curatedTop10.length,
        scanStatus: res.scanStatus,
        stages,
        candidates: res.eligibleCandidates.slice(0, 8).map((c) => ({
          symbol: c.symbol,
          tf: c.timeframe,
          dir: c.direction,
          score: c.overallScore,
          t2pot: c.t2RemainingPotentialPct,
          rr: c.t2RiskRewardRatio
        })),
        confirmedRejections: res.stageAuditTrail
          .filter((r) => r.stage === 'CONFIRMED' && r.status === 'REJECTED')
          .slice(0, 20)
          .map((r) => ({ symbol: r.symbol, tf: r.timeframe, reason: r.reason }))
      })
  );
}

main().catch((err) => {
  console.error('PIPELINE_FAILED', err);
  process.exit(1);
});

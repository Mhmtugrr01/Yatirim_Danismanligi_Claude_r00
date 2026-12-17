/**
 * Full-scan smoke test. Uses the test database.
 * Run: OLYMPUS_ENV=test npx tsx scripts/scan-smoke.ts
 */

import { executeFullScan } from '../server/scanner-service';

async function main() {
  const started = Date.now();
  const r: any = await executeFullScan(false, false);
  const payload = {
    success: r.success,
    message: r.message,
    durationMs: Date.now() - started,
    opportunities: r.opportunities?.length ?? 0,
    curated: r.curationResult?.curatedList?.length ?? 0,
    archived: r.curationResult?.archivedList?.length ?? 0,
    funnel: r.funnelStats
      ? {
          total: r.funnelStats.totalAssetsScreened,
          qualified: r.funnelStats.qualifiedOpportunitiesCount,
          volume: r.funnelStats.droppedAtVolumeThreshold,
          missingCriteria: r.funnelStats.droppedAtMissingMandatoryCriteria,
          mtf: r.funnelStats.droppedAtMtfMismatch,
          lowReturn: r.funnelStats.droppedAtLowPotentialReturn,
          veto: r.funnelStats.droppedAtFundamentalVeto
        }
      : null
  };
  console.log('SCAN_RESULT ' + JSON.stringify(payload));
}

main().catch((err) => {
  console.error('SCAN_FAILED', err);
  process.exit(1);
});

/**
 * End-to-end factory smoke test.
 * Run: npx tsx scripts/factory-smoke.ts
 * Set FACTORY_LLM=0 to avoid paid model calls.
 */

import { runFactory } from '../server/factory/orchestrator';

async function main() {
  const result = await runFactory('MANUAL', { force: true, independentAudit: false });
  const b = result.briefing;

  const summary = {
    briefingId: b.id,
    trigger: b.trigger,
    llmUsed: b.llmUsed,
    modelTier: b.modelTier,
    decision: b.decision,
    risk: {
      approved: b.risk.approved,
      killSwitch: b.risk.killSwitch,
      maxNewRiskPct: b.risk.maxNewRiskPct,
      drawdownR: b.risk.drawdownR
    },
    audit: {
      critical: b.audit.critical,
      high: b.audit.high,
      vetoed: b.audit.vetoed,
      topFindings: b.audit.findings.slice(0, 5).map((f) => ({
        severity: f.severity,
        category: f.category,
        claim: f.claim,
        file: f.file,
        line: f.line
      }))
    },
    dataQuality: {
      total: b.dataQuality.total,
      valid: b.dataQuality.valid,
      unavailable: b.dataQuality.unavailable,
      stale: b.dataQuality.stale,
      gaps: b.dataQuality.gaps.slice(0, 8)
    },
    scenarios: b.scenarios.map((s) => ({
      horizon: s.horizon,
      name: s.name,
      probability: s.probability,
      basis: s.basis
    })),
    analogs: b.analogs.map((a) => ({
      asset: a.asset,
      label: a.label,
      similarity: a.similarity,
      forward: a.forwardReturns
    })),
    agents: b.agentReports.map((a) => ({
      id: a.agentId,
      status: a.status,
      claims: a.claims.length,
      gaps: a.dataGaps.length
    })),
    confidence: b.confidence.level,
    calibration: b.confidence.calibration
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err);
  process.exit(1);
});

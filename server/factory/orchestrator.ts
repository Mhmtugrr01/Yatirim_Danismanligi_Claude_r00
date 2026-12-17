/**
 * FACTORY ORCHESTRATOR
 *
 * Event-driven, tiered and cost-aware:
 * - data snapshot
 * - deterministic + independent audit
 * - specialist agents
 * - real historical analogs
 * - analog-frequency scenarios
 * - risk veto
 * - CEO synthesis
 * - append-only memory
 */

import { buildDataset } from './data';
import { buildAnalogReport } from './analogs';
import { buildScenarios } from './scenarios';
import { auditDataset, runDeterministicAudit, runIndependentAudit } from './audit';
import { buildRiskAssessment } from './risk';
import { buildAgentReports, selectAgentIds, ALL_AGENT_IDS } from './agents';
import { synthesizeCeo } from './ceo';
import { buildCausalReport } from './causal';
import { computePaperPerformance } from './paper';
import {
  getCalibration,
  recordBriefing,
  recordScenarioPredictions,
  recordFinding,
  resolveDuePredictions
} from './memory';
import type {
  CeoBriefing,
  DataGate,
  Dataset,
  FactoryEvent,
  FactoryRunResult,
  FactoryStatus,
  EvidenceRef
} from './types';

let isRunning = false;
let lastBriefing: CeoBriefing | null = null;
let lastRunAt: number | null = null;
let lastTrigger: CeoBriefing['trigger'] | null = null;
let lastDurationMs: number | null = null;
let lastEvent: FactoryEvent | null = null;
let nextScheduledAt: number | null = null;
let hourlyTimer: NodeJS.Timeout | null = null;
let eventTimer: NodeJS.Timeout | null = null;

interface Fingerprint {
  at: number;
  dxy: number | null;
  vix: number | null;
  us10y: number | null;
  btc: number | null;
  usdtD: number | null;
}

let previousFingerprint: Fingerprint | null = null;

function buildDataGate(dataset: Dataset): DataGate[] {
  const point = (id: string) => dataset.market[id] || dataset.macro[id];
  const ready = (id: string) => point(id)?.status === 'VALID';
  const missing = (id: string) => {
    const p = point(id);
    return p?.status === 'VALID' ? [] : [`${p?.label || id}: ${p?.note || 'veri yok'}`];
  };

  return [
    { assetClass: 'CRYPTO', ready: ready('BTC'), missing: missing('BTC') },
    { assetClass: 'US_EQUITY', ready: ready('SPX'), missing: missing('SPX') },
    { assetClass: 'COMMODITY', ready: ready('GOLD'), missing: missing('GOLD') },
    { assetClass: 'BIST', ready: ready('USDTRY'), missing: missing('USDTRY') },
    {
      assetClass: 'MACRO',
      ready: ready('VIX') && ready('US10Y'),
      missing: [...missing('VIX'), ...missing('US10Y')]
    }
  ];
}

function valueOf(dataset: Dataset, id: string): number | null {
  const p = dataset.market[id] || dataset.macro[id];
  if (!p || p.status !== 'VALID' || typeof p.value !== 'number') return null;
  return p.value;
}

function fingerprint(dataset: Dataset): Fingerprint {
  return {
    at: Date.now(),
    dxy: valueOf(dataset, 'DXY_Q') ?? valueOf(dataset, 'DXY'),
    vix: valueOf(dataset, 'VIX_Q') ?? valueOf(dataset, 'VIX'),
    us10y: valueOf(dataset, 'US10Y_Q') ?? valueOf(dataset, 'US10Y'),
    btc: valueOf(dataset, 'BTC'),
    usdtD: valueOf(dataset, 'USDT_D')
  };
}

function pctDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function evidenceFor(dataset: Dataset, id: string): EvidenceRef {
  const p = dataset.market[id] || dataset.macro[id];
  return {
    sourceId: p?.id || id,
    label: p?.label || id,
    value: p?.value ?? null,
    asOf: p?.asOf || Date.now(),
    status: p?.status || 'UNAVAILABLE'
  };
}

export function detectEvent(dataset: Dataset): FactoryEvent | null {
  const current = fingerprint(dataset);
  const previous = previousFingerprint;
  previousFingerprint = current;
  if (!previous) return null;

  const dxy = pctDelta(current.dxy, previous.dxy);
  const vix = pctDelta(current.vix, previous.vix);
  const us10y = pctDelta(current.us10y, previous.us10y);
  const btc = pctDelta(current.btc, previous.btc);
  const usdtD =
    current.usdtD !== null && previous.usdtD !== null ? current.usdtD - previous.usdtD : null;

  const hits: { kind: FactoryEvent['kind']; title: string; detail: string; severity: FactoryEvent['severity']; evidence: EvidenceRef[] }[] = [];

  if (dxy !== null && Math.abs(dxy) >= 0.5) {
    hits.push({
      kind: 'MACRO_SHIFT',
      title: 'DXY hareketi',
      detail: `DXY ${dxy >= 0 ? '+' : ''}${dxy.toFixed(2)}% değişti.`,
      severity: Math.abs(dxy) >= 1 ? 'HIGH' : 'MEDIUM',
      evidence: [evidenceFor(dataset, 'DXY_Q'), evidenceFor(dataset, 'DXY')]
    });
  }
  if (vix !== null && Math.abs(vix) >= 10) {
    hits.push({
      kind: 'VOLATILITY_SHIFT',
      title: 'VIX sıçraması',
      detail: `VIX ${vix >= 0 ? '+' : ''}${vix.toFixed(1)}% değişti.`,
      severity: Math.abs(vix) >= 20 ? 'HIGH' : 'MEDIUM',
      evidence: [evidenceFor(dataset, 'VIX_Q'), evidenceFor(dataset, 'VIX')]
    });
  }
  if (us10y !== null && Math.abs(us10y) >= 3) {
    hits.push({
      kind: 'MACRO_SHIFT',
      title: 'US10Y hareketi',
      detail: `US10Y ${us10y >= 0 ? '+' : ''}${us10y.toFixed(2)}% değişti.`,
      severity: Math.abs(us10y) >= 5 ? 'HIGH' : 'MEDIUM',
      evidence: [evidenceFor(dataset, 'US10Y_Q'), evidenceFor(dataset, 'US10Y')]
    });
  }
  if (btc !== null && Math.abs(btc) >= 3) {
    hits.push({
      kind: 'PRICE_SHIFT',
      title: 'BTC hareketi',
      detail: `BTC ${btc >= 0 ? '+' : ''}${btc.toFixed(2)}% değişti.`,
      severity: Math.abs(btc) >= 6 ? 'HIGH' : 'MEDIUM',
      evidence: [evidenceFor(dataset, 'BTC')]
    });
  }
  if (usdtD !== null && Math.abs(usdtD) >= 0.3) {
    hits.push({
      kind: 'REGIME_SHIFT',
      title: 'USDT dominansı hareketi',
      detail: `USDT.D ${usdtD >= 0 ? '+' : ''}${usdtD.toFixed(2)} puan değişti.`,
      severity: Math.abs(usdtD) >= 0.6 ? 'HIGH' : 'MEDIUM',
      evidence: [evidenceFor(dataset, 'USDT_D')]
    });
  }

  if (hits.length === 0) return null;
  hits.sort((a, b) => {
    const rank = { HIGH: 3, MEDIUM: 2, LOW: 1 } as const;
    return rank[b.severity] - rank[a.severity];
  });
  const top = hits[0];
  return {
    id: `event-${Date.now()}`,
    detectedAt: Date.now(),
    severity: top.severity,
    kind: top.kind,
    title: top.title,
    detail: hits.map((h) => h.detail).join(' '),
    evidence: hits.flatMap((h) => h.evidence)
  };
}

export async function runFactory(
  trigger: CeoBriefing['trigger'] = 'MANUAL',
  options: { force?: boolean; independentAudit?: boolean } = {}
): Promise<FactoryRunResult> {
  if (isRunning) {
    if (lastBriefing) {
      return { briefing: lastBriefing, skipped: true, reason: 'Fabrika zaten çalışıyor.' };
    }
    throw new Error('Fabrika zaten çalışıyor ve önceki briefing yok.');
  }

  isRunning = true;
  const startedAt = Date.now();
  try {
    // Calibration must advance even when no new briefing is requested.
    try {
      await resolveDuePredictions();
    } catch (err: any) {
      console.warn('[Factory] Prediction resolver warning:', err?.message || err);
    }

    const dataset = await buildDataset(Boolean(options.force));
    const event = trigger === 'SCHEDULED' || trigger === 'STARTUP' ? detectEvent(dataset) : null;
    if (event) {
      lastEvent = event;
    }
    const effectiveTrigger: CeoBriefing['trigger'] =
      trigger === 'SCHEDULED' && event ? 'EVENT' : trigger;

    const dataQuality = auditDataset(dataset);
    const dataGate = buildDataGate(dataset);
    const analogReport = await buildAnalogReport();
    const scenarios = buildScenarios(analogReport.analogs, dataset);
    const causal = buildCausalReport(dataset);
    const paper = await computePaperPerformance(dataset);
    const deterministic = runDeterministicAudit(dataset);
    const allowLlmAudit = process.env.FACTORY_LLM === '1' || effectiveTrigger === 'MANUAL';
    const independent =
      options.independentAudit === false || !allowLlmAudit
        ? []
        : await runIndependentAudit(dataset, deterministic);
    const findings = [...deterministic, ...independent];
    const risk = buildRiskAssessment(dataset, findings);
    const calibration = getCalibration();

    const selectedAgents = selectAgentIds(event, effectiveTrigger);
    const reports = buildAgentReports(
      {
        dataset,
        analogs: analogReport.analogs,
        counterExamples: analogReport.counterExamples,
        scenarios,
        findings,
        risk,
        calibration,
        causal,
        paper,
        dataGate
      },
      selectedAgents
    );
    const skippedAgents = ALL_AGENT_IDS.filter(
      (id) => !reports.some((r) => r.agentId === id)
    );

    const briefing = await synthesizeCeo({
      dataset,
      dataQuality,
      analogs: analogReport.analogs,
      counterExamples: analogReport.counterExamples,
      scenarios,
      findings,
      risk,
      calibration,
      causal,
      paper,
      dataGate,
      skippedAgents,
      reports,
      trigger: effectiveTrigger,
      event
    });

    recordBriefing(briefing);
    recordScenarioPredictions(briefing);
    for (const f of findings.filter((x) => x.severity === 'CRITICAL').slice(0, 20)) {
      recordFinding({
        id: f.id,
        severity: f.severity,
        category: f.category,
        claim: f.claim,
        file: f.file,
        line: f.line
      });
    }

    lastBriefing = briefing;
    lastRunAt = Date.now();
    lastTrigger = effectiveTrigger;
    lastDurationMs = Date.now() - startedAt;
    console.log(
      `[Factory] ${effectiveTrigger} run completed in ${lastDurationMs}ms — ` +
        `${findings.length} findings, ${risk.killSwitch ? 'KILL SWITCH' : 'risk open'}, llm=${briefing.llmUsed}`
    );
    return { briefing, skipped: false };
  } finally {
    isRunning = false;
  }
}

export function getLastBriefing(): CeoBriefing | null {
  return lastBriefing;
}

export function getFactoryStatus(): FactoryStatus {
  return {
    running: isRunning,
    lastRunAt,
    lastTrigger,
    lastDurationMs,
    lastEvent,
    llmEnabled: process.env.FACTORY_LLM !== '0' && Boolean(process.env.GEMINI_API_KEY),
    nextScheduledAt
  };
}

export function initFactoryScheduler(): void {
  if (process.env.FACTORY_SCHEDULER === '0') {
    console.log('[Factory] Scheduler disabled by FACTORY_SCHEDULER=0');
    return;
  }

  nextScheduledAt = Date.now() + 60 * 60 * 1000;
  if (hourlyTimer) clearInterval(hourlyTimer);
  hourlyTimer = setInterval(async () => {
    nextScheduledAt = Date.now() + 60 * 60 * 1000;
    try {
      await runFactory('SCHEDULED');
    } catch (err: any) {
      console.error('[Factory] Scheduled run error:', err?.message || err);
    }
  }, 60 * 60 * 1000);

  // Every 15 minutes: cheap event detection; a full run only if a material shift is found.
  if (eventTimer) clearInterval(eventTimer);
  eventTimer = setInterval(async () => {
    try {
      const dataset = await buildDataset();
      const event = detectEvent(dataset);
      if (event) {
        lastEvent = event;
        await runFactory('SCHEDULED');
      }
    } catch (err: any) {
      console.error('[Factory] Event check error:', err?.message || err);
    }
  }, 15 * 60 * 1000);

  console.log('[Factory] AI Investment Intelligence Factory scheduler active (hourly + 15m event check).');
}

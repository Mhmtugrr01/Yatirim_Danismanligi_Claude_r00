/**
 * APPEND-ONLY FACTORY MEMORY
 *
 * Every briefing, prediction and outcome is appended with a hash chain.
 * A prediction can never be edited; only a later OUTCOME record can resolve it.
 * This is what makes calibration honest.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { CeoBriefing, Calibration } from './types';
import { getCandles, type Candle } from './data';

export type MemoryKind = 'BRIEFING' | 'PREDICTION' | 'OUTCOME' | 'FINDING' | 'DECISION';

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  createdAt: number;
  payload: any;
  prevHash: string;
  hash: string;
}

const DEFAULT_FILE = 'olympus_factory_memory.jsonl';

function memoryPath(): string {
  return process.env.OLYMPUS_FACTORY_MEMORY_PATH
    ? path.resolve(process.env.OLYMPUS_FACTORY_MEMORY_PATH)
    : path.join(process.cwd(), DEFAULT_FILE);
}

export function getMemoryPath(): string {
  return memoryPath();
}

function hashRecord(input: {
  kind: MemoryKind;
  createdAt: number;
  payload: any;
  prevHash: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex');
}

export function readRecords(): MemoryRecord[] {
  const file = memoryPath();
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  const out: MemoryRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (rec && typeof rec.id === 'string' && typeof rec.kind === 'string') out.push(rec);
    } catch {
      // A corrupt line is ignored for reads but never rewritten.
    }
  }
  return out;
}

export function appendRecord(kind: MemoryKind, payload: any): MemoryRecord {
  const records = readRecords();
  const prevHash = records.length > 0 ? records[records.length - 1].hash : 'GENESIS';
  const createdAt = Date.now();
  const base = { kind, createdAt, payload, prevHash };
  const record: MemoryRecord = {
    id: crypto.randomUUID(),
    ...base,
    hash: hashRecord(base)
  };
  fs.appendFileSync(memoryPath(), JSON.stringify(record) + '\n', 'utf8');
  return record;
}

export function recordBriefing(briefing: CeoBriefing): MemoryRecord {
  return appendRecord('BRIEFING', {
    briefingId: briefing.id,
    generatedAt: briefing.generatedAt,
    trigger: briefing.trigger,
    modelTier: briefing.modelTier,
    llmUsed: briefing.llmUsed,
    regime: briefing.regime,
    decision: briefing.decision,
    audit: {
      critical: briefing.audit.critical,
      high: briefing.audit.high,
      vetoed: briefing.audit.vetoed
    },
    dataQuality: {
      valid: briefing.dataQuality.valid,
      unavailable: briefing.dataQuality.unavailable,
      stale: briefing.dataQuality.stale
    },
    scenarios: briefing.scenarios.map((s) => ({
      id: s.id,
      name: s.name,
      horizon: s.horizon,
      probability: s.probability,
      basis: s.basis
    })),
    confidence: briefing.confidence
  });
}

const HORIZON_BARS: Record<string, number> = { SHORT: 20, MEDIUM: 60, LONG: 120 };

export function recordScenarioPredictions(briefing: CeoBriefing): MemoryRecord[] {
  const out: MemoryRecord[] = [];
  for (const s of briefing.scenarios) {
    if (s.probability === null) continue;
    if (s.basis !== 'ANALOG_FREQUENCY') continue;
    const horizonBars = HORIZON_BARS[s.horizon];
    if (!horizonBars) continue;
    out.push(
      appendRecord('PREDICTION', {
        briefingId: briefing.id,
        scenarioId: s.id,
        subject: 'S&P 500',
        scenario: s.name,
        horizon: s.horizon,
        horizonBars,
        probability: s.probability,
        entryPrice: briefing.marketAnchors?.SPX ?? null,
        entryTime: briefing.marketAnchors?.asOf ?? briefing.generatedAt,
        thesis: s.conditions.join('; '),
        invalidators: s.invalidators
      })
    );
  }
  return out;
}

export function recordFinding(finding: {
  id: string;
  severity: string;
  category: string;
  claim: string;
  file?: string;
  line?: number;
}): MemoryRecord {
  return appendRecord('FINDING', finding);
}

export function resolvePrediction(
  predictionId: string,
  returnPct: number,
  note?: string
): MemoryRecord {
  return appendRecord('OUTCOME', {
    predictionId,
    resolvedAt: Date.now(),
    returnPct: Number(returnPct.toFixed(4)),
    note: note || null
  });
}

/**
 * Resolve predictions whose horizon has elapsed, using the first daily close
 * at or after the due time. Append-only: the original prediction is untouched.
 */
export async function resolveDuePredictions(
  provider: (symbol: string) => Promise<Candle[]> = getCandles
): Promise<number> {
  const records = readRecords();
  const resolvedIds = new Set(
    records
      .filter((r) => r.kind === 'OUTCOME' && r.payload?.predictionId)
      .map((r) => String(r.payload.predictionId))
  );
  const pending = records.filter(
    (r) => r.kind === 'PREDICTION' && !resolvedIds.has(r.id)
  );

  const candleCache = new Map<string, Candle[]>();
  let resolved = 0;

  for (const p of pending) {
    const entryPrice = Number(p.payload?.entryPrice);
    const entryTime = Number(p.payload?.entryTime);
    const horizonBars = Number(p.payload?.horizonBars);
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) continue;
    if (!Number.isFinite(entryTime) || !Number.isFinite(horizonBars) || horizonBars <= 0) continue;

    const due = entryTime + horizonBars * 24 * 60 * 60 * 1000;
    if (Date.now() < due) continue;

    const subject = String(p.payload?.subject || 'S&P 500');
    const symbol = subject.includes('S&P') ? '^GSPC' : subject;
    try {
      let candles = candleCache.get(symbol);
      if (!candles) {
        candles = await provider(symbol);
        candleCache.set(symbol, candles);
      }
      const dueCandle = candles.find((c) => c.time >= due);
      if (!dueCandle) continue;
      const ret = ((dueCandle.close - entryPrice) / entryPrice) * 100;
      resolvePrediction(
        p.id,
        ret,
        'auto-resolved: first daily close at/after horizon'
      );
      resolved++;
    } catch {
      // A single data failure must not stop the resolver.
    }
  }

  return resolved;
}

function outcomeFor(scenario: string, returnPct: number): { expected: string; hit: boolean } {
  if (scenario === 'BULL') return { expected: 'UP', hit: returnPct > 5 };
  if (scenario === 'BEAR') return { expected: 'DOWN', hit: returnPct < -5 && returnPct >= -15 };
  if (scenario === 'TAIL') return { expected: 'TAIL', hit: returnPct < -15 };
  return { expected: 'RANGE', hit: returnPct >= -5 && returnPct <= 5 };
}

export function getCalibration(): Calibration {
  const records = readRecords();
  const predictions = records.filter((r) => r.kind === 'PREDICTION');
  const outcomes = records.filter((r) => r.kind === 'OUTCOME');
  const outcomeMap = new Map<string, MemoryRecord>();
  for (const o of outcomes) {
    if (o.payload?.predictionId) outcomeMap.set(o.payload.predictionId, o);
  }

  const paired = predictions
    .map((p) => ({ p, o: outcomeMap.get(p.id) }))
    .filter((x): x is { p: MemoryRecord; o: MemoryRecord } => Boolean(x.o));

  const resolved = paired.length;
  const pending = predictions.length - resolved;

  if (resolved === 0) {
    return {
      sampleSize: predictions.length,
      resolved: 0,
      pending,
      directionalAccuracy: null,
      brierScore: null,
      avgReturnPct: null,
      maxDrawdownPct: null,
      note: predictions.length === 0
        ? 'Henüz kaydedilmiş tahmin yok.'
        : `Henüz çözülmüş tahmin yok (${pending} bekliyor).`
    };
  }

  let hits = 0;
  let brierSum = 0;
  let returnSum = 0;
  const curve: number[] = [0];

  for (const { p, o } of paired) {
    const ret = Number(o.payload?.returnPct);
    if (!Number.isFinite(ret)) continue;
    const probability = Number(p.payload?.probability);
    const scenario = String(p.payload?.scenario || 'BASE');
    const { hit } = outcomeFor(scenario, ret);
    if (hit) hits++;
    if (Number.isFinite(probability)) {
      brierSum += Math.pow(probability - (hit ? 1 : 0), 2);
    }
    returnSum += ret;
    curve.push(curve[curve.length - 1] + ret);
  }

  let peak = -Infinity;
  let maxDd = 0;
  for (const v of curve) {
    if (v > peak) peak = v;
    maxDd = Math.min(maxDd, v - peak);
  }

  return {
    sampleSize: predictions.length,
    resolved,
    pending,
    directionalAccuracy: Number(((hits / resolved) * 100).toFixed(2)),
    brierScore: Number((brierSum / resolved).toFixed(4)),
    avgReturnPct: Number((returnSum / resolved).toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    note:
      resolved < 30
        ? `Örneklem küçük (${resolved}/30). Bu metrikler kesin başarı iddiası değildir.`
        : 'Kalibrasyon örneklemi yeterli; yine de kesinlik iddiası değildir.'
  };
}

export function getRecentRecords(limit = 50): MemoryRecord[] {
  const records = readRecords();
  return records.slice(Math.max(0, records.length - limit)).reverse();
}

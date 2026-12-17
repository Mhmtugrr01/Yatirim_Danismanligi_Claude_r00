/**
 * SCENARIO ENGINE
 *
 * Probabilities are conditional frequencies from real analog forward outcomes.
 * When the analog sample is smaller than 5, probability is null (INSUFFICIENT_DATA).
 * No model is allowed to invent a probability without a stated basis.
 */

import type { Scenario, ScenarioName, ScenarioHorizon, Dataset, HistoricalAnalog, AssetClass } from './types';
import { analogForwardReturns } from './analogs';
import { pointEvidence } from './data';

const MIN_SAMPLE = 5;
const HORIZON_BARS: Record<ScenarioHorizon, number> = {
  SHORT: 20,
  MEDIUM: 60,
  LONG: 120
};

interface BucketResult {
  base: number;
  bull: number;
  bear: number;
  tail: number;
  sample: number;
}

export function bucketize(returns: number[]): BucketResult | null {
  if (returns.length < MIN_SAMPLE) return null;
  let base = 0;
  let bull = 0;
  let bear = 0;
  let tail = 0;
  for (const r of returns) {
    if (r > 5) bull++;
    else if (r >= -5) base++;
    else if (r >= -15) bear++;
    else tail++;
  }
  const n = returns.length;
  return {
    base: base / n,
    bull: bull / n,
    bear: bear / n,
    tail: tail / n,
    sample: n
  };
}

function wilsonInterval(successes: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

function normalizeProbabilities(b: BucketResult): Record<ScenarioName, number> {
  const raw: Record<ScenarioName, number> = {
    BASE: b.base,
    BULL: b.bull,
    BEAR: b.bear,
    TAIL: b.tail
  };
  const keys: ScenarioName[] = ['BASE', 'BULL', 'BEAR', 'TAIL'];
  let sum = keys.reduce((s, k) => s + raw[k], 0);
  if (sum <= 0) return { BASE: 0.25, BULL: 0.25, BEAR: 0.25, TAIL: 0.25 };
  const rounded: Record<ScenarioName, number> = {
    BASE: Number(raw.BASE.toFixed(4)),
    BULL: Number(raw.BULL.toFixed(4)),
    BEAR: Number(raw.BEAR.toFixed(4)),
    TAIL: Number(raw.TAIL.toFixed(4))
  };
  sum = keys.reduce((s, k) => s + rounded[k], 0);
  const diff = Number((1 - sum).toFixed(4));
  const largest = keys.reduce((a, b) => (rounded[a] >= rounded[b] ? a : b), 'BASE' as ScenarioName);
  rounded[largest] = Number((rounded[largest] + diff).toFixed(4));
  return rounded;
}

function pct(p: Dataset['market'][string] | undefined): number | null {
  if (!p || p.status !== 'VALID' || typeof p.value !== 'number') return null;
  return p.value;
}

function macroContext(dataset: Dataset): {
  vix: number | null;
  dxy: number | null;
  us10y: number | null;
  real10y: number | null;
  usdtD: number | null;
} {
  return {
    vix: pct(dataset.market['VIX_Q']) ?? pct(dataset.macro['VIX']),
    dxy: pct(dataset.market['DXY_Q']) ?? pct(dataset.macro['DXY']),
    us10y: pct(dataset.market['US10Y_Q']) ?? pct(dataset.macro['US10Y']),
    real10y: pct(dataset.macro['REAL_10Y']),
    usdtD: pct(dataset.macro['USDT_D'])
  };
}

function conditionsFor(name: ScenarioName, ctx: ReturnType<typeof macroContext>): {
  conditions: string[];
  invalidators: string[];
  earlyWarnings: string[];
} {
  const vixText = ctx.vix !== null ? `VIX ${ctx.vix.toFixed(2)}` : 'VIX N/A';
  const dxyText = ctx.dxy !== null ? `DXY ${ctx.dxy.toFixed(2)}` : 'DXY N/A';
  const realText = ctx.real10y !== null ? `reel 10Y ${ctx.real10y.toFixed(2)}%` : 'reel 10Y N/A';

  if (name === 'BULL') {
    return {
      conditions: [
        `Enflasyon baskısı hafiflerken ${dxyText} geriler`,
        `${vixText} < 20 ve kredi spreadleri daralır`,
        `${realText} düşer veya yatay kalır`
      ],
      invalidators: ['VIX > 30', 'DXY günlük +1% üzeri', 'Reel 10Y +15bp üzeri sıçrar'],
      earlyWarnings: ['VIX -10%', 'HYG +1%', 'US10Y -5bp', 'USDT.D -0.3pp']
    };
  }
  if (name === 'BEAR') {
    return {
      conditions: [
        `Enflasyon/faiz beklentisi yukarı, ${realText} yükseliyor`,
        `${vixText} 20-30 bandında yükseliyor`,
        `${dxyText} güçleniyor`
      ],
      invalidators: ['VIX < 15', 'DXY günlük -1% altı', 'Reel 10Y -15bp altı'],
      earlyWarnings: ['VIX +10%', 'HYG -1%', 'US10Y +5bp', 'DXY +0.5%']
    };
  }
  if (name === 'TAIL') {
    return {
      conditions: [
        'Jeopolitik/kredi/likidite şoku',
        'VIX > 35 veya CDS spreadlerinde ani genişleme',
        'Korelasyonların kriz rejimine kayması'
      ],
      invalidators: ['VIX < 20 ve kredi spreadleri daralıyor', 'Risk iştahı geniş tabanlı toparlanıyor'],
      earlyWarnings: ['VIX +25%', 'CDS +20bp', 'HYG -2%', 'BTC -5%']
    };
  }
  return {
    conditions: [
      'Mevcut veri akışı yön değiştirmiyor',
      `${vixText} 15-25 bandında`,
      `${dxyText} ve ${realText} yatay`
    ],
    invalidators: ['VIX > 30', 'DXY +1%', 'Reel 10Y +15bp', 'Kredi spreadlerinde sert genişleme'],
    earlyWarnings: ['VIX +10%', 'DXY +0.5%', 'US10Y +5bp']
  };
}

function assetImpactsFor(
  name: ScenarioName,
  dataset: Dataset
): Scenario['assetImpacts'] {
  const corrMap = new Map(dataset.correlations.map((c) => [c.pair, c.value]));
  const dir = name === 'BULL' ? 1 : name === 'BEAR' || name === 'TAIL' ? -1 : 0;
  const magnitude = name === 'TAIL' ? 'HIGH' : name === 'BASE' ? 'LOW' : 'MEDIUM';

  const impact = (assetClass: AssetClass, pair: string, note: string): Scenario['assetImpacts'][number] => {
    const c = corrMap.get(pair);
    if (name === 'BASE' || c === null || c === undefined) {
      return { assetClass, direction: 'MIXED', magnitude, note: `${note} (korelasyon N/A veya baz senaryo)` };
    }
    const positive = (c >= 0 && dir > 0) || (c < 0 && dir < 0);
    return {
      assetClass,
      direction: positive ? 'POSITIVE' : 'NEGATIVE',
      magnitude,
      note: `${note} (SPX korelasyonu ${c.toFixed(2)})`
    };
  };

  return [
    impact('US_EQUITY', 'SPX/SPX', 'ABD hisseleri'),
    impact('CRYPTO', 'SPX/BTC', 'Kripto'),
    impact('COMMODITY', 'SPX/GOLD', 'Altın'),
    impact('COMMODITY', 'SPX/BRENT', 'Petrol'),
    impact('BIST', 'SPX/TLT', 'BIST (gelişen piyasa duyarlılığı)')
  ];
}

function buildHorizon(
  horizon: ScenarioHorizon,
  analogs: HistoricalAnalog[],
  dataset: Dataset
): Scenario[] {
  const bars = HORIZON_BARS[horizon];
  const returns = analogForwardReturns(analogs, bars);
  const bucket = bucketize(returns);
  const ctx = macroContext(dataset);

  const returnsFor = (name: ScenarioName): number[] =>
    returns.filter((r) => {
      if (name === 'BULL') return r > 5;
      if (name === 'BASE') return r >= -5 && r <= 5;
      if (name === 'BEAR') return r >= -15 && r < -5;
      return r < -15;
    });

  if (!bucket) {
    return (['BASE', 'BULL', 'BEAR', 'TAIL'] as ScenarioName[]).map((name) => {
      const c = conditionsFor(name, ctx);
      return {
        id: `scenario-${horizon}-${name}`,
        name,
        horizon,
        probability: null,
        probabilityRange: null,
        expectedReturnPct: null,
        returnRange: null,
        conditions: c.conditions,
        invalidators: c.invalidators,
        earlyWarnings: c.earlyWarnings,
        assetImpacts: assetImpactsFor(name, dataset),
        evidence: dataset.points.filter((p) => p.status === 'VALID').slice(0, 5).map(pointEvidence),
        basis: 'INSUFFICIENT_DATA' as const
      };
    });
  }

  const probs = normalizeProbabilities(bucket);
  return (['BASE', 'BULL', 'BEAR', 'TAIL'] as ScenarioName[]).map((name) => {
    const c = conditionsFor(name, ctx);
    const rs = returnsFor(name);
    const mean = rs.length > 0 ? rs.reduce((s, v) => s + v, 0) / rs.length : null;
    const range: [number, number] | null = rs.length > 0 ? [Math.min(...rs), Math.max(...rs)] : null;
    return {
      id: `scenario-${horizon}-${name}`,
      name,
      horizon,
      probability: probs[name],
      probabilityRange: wilsonInterval(rs.length, bucket.sample),
      expectedReturnPct: mean === null ? null : Number(mean.toFixed(2)),
      returnRange: range ? [Number(range[0].toFixed(2)), Number(range[1].toFixed(2))] : null,
      conditions: c.conditions,
      invalidators: c.invalidators,
      earlyWarnings: c.earlyWarnings,
      assetImpacts: assetImpactsFor(name, dataset),
      evidence: dataset.points.filter((p) => p.status === 'VALID').slice(0, 5).map(pointEvidence),
      basis: 'ANALOG_FREQUENCY' as const
    };
  });
}

export function buildScenarios(analogs: HistoricalAnalog[], dataset: Dataset): Scenario[] {
  return [
    ...buildHorizon('SHORT', analogs, dataset),
    ...buildHorizon('MEDIUM', analogs, dataset),
    ...buildHorizon('LONG', analogs, dataset)
  ];
}

export function scenarioSampleSize(analogs: HistoricalAnalog[], horizon: ScenarioHorizon): number {
  return analogForwardReturns(analogs, HORIZON_BARS[horizon]).length;
}

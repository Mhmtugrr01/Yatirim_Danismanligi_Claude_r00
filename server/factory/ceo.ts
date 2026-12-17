/**
 * GROUP CEO — SYNTHESIS LAYER
 *
 * The CEO narrates. It does not compute prices, scores or probabilities.
 * It cannot override the risk engine or a critical audit finding.
 * If no LLM is available, a deterministic briefing is produced (never a fake "AI" claim).
 */

import crypto from 'crypto';
import { z } from 'zod';
import { CANONICAL_ELIGIBILITY_THRESHOLD } from '../geometry/canonical-score';
import { getGenAI, generateWithRetry } from '../utils/zod-helper';
import { getCandles, pointEvidence, type Candle } from './data';
import type {
  AgentReport,
  AssetClass,
  AuditFinding,
  Calibration,
  CausalReport,
  CeoBriefing,
  DataGate,
  Dataset,
  DatasetAudit,
  FactoryEvent,
  HistoricalAnalog,
  PaperPerformance,
  RiskAssessment,
  Scenario,
  AgentTier
} from './types';

export interface CeoSynthesisContext {
  dataset: Dataset;
  dataQuality: DatasetAudit;
  analogs: HistoricalAnalog[];
  counterExamples: HistoricalAnalog[];
  scenarios: Scenario[];
  findings: AuditFinding[];
  risk: RiskAssessment;
  calibration: Calibration;
  causal: CausalReport;
  paper: PaperPerformance;
  dataGate: DataGate[];
  skippedAgents: string[];
  reports: AgentReport[];
  trigger: CeoBriefing['trigger'];
  event: FactoryEvent | null;
}

function sma(values: number[], n: number): number | null {
  if (values.length < n) return null;
  const slice = values.slice(-n);
  return slice.reduce((s, v) => s + v, 0) / n;
}

function trendLabel(candles: Candle[]): string {
  if (candles.length < 60) return 'Yetersiz veri';
  const closes = candles.map((c) => c.close);
  const last = closes[closes.length - 1];
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  if (s50 === null) return 'Yetersiz veri';
  if (s200 === null) return last > s50 ? 'Kısa vadeli yükseliş' : 'Kısa vadeli düşüş';
  if (last > s50 && s50 > s200) return 'Yükseliş trendi';
  if (last < s50 && s50 < s200) return 'Düşüş trendi';
  return 'Yatay / geçiş';
}

function parseChange(note?: string): number | null {
  if (!note) return null;
  const m = note.match(/24s değişim:\s*([-+]?\d+(?:\.\d+)?)%/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

async function buildRegime(dataset: Dataset): Promise<Record<AssetClass, string>> {
  const [spx, btc, gold] = await Promise.all([
    getCandles('^GSPC', 2),
    getCandles('BTC-USD', 2),
    getCandles('GC=F', 2)
  ]);

  const us = trendLabel(spx);
  const crypto = trendLabel(btc);
  const commodity = trendLabel(gold);
  const usdtD = dataset.macro['USDT_D'];
  const usdtText = usdtD?.status === 'VALID' ? `USDT.D ${usdtD.value}%` : 'USDT.D N/A';
  const real = dataset.macro['REAL_10Y'];
  const realText = real?.status === 'VALID' ? `reel 10Y ${real.value}%` : 'reel 10Y N/A';
  const vix = dataset.macro['VIX'];
  const vixVal = vix?.status === 'VALID' ? Number(vix.value) : null;

  let macro = 'Veri sınırlı';
  if (vixVal !== null) {
    if (vixVal > 30) macro = 'Panik / yüksek volatilite';
    else if (vixVal >= 20) macro = 'Geçiş / temkinli';
    else macro = 'Sakin / risk iştahı açık';
  }

  const bistActive = dataset.signals.active.filter((s) => s.assetType === 'bist').length;
  const usdtry = dataset.market['USDTRY'];
  const bist = usdtry?.status === 'VALID'
    ? `USD/TRY ${usdtry.value} — BIST aktif sinyal ${bistActive}`
    : `BIST aktif sinyal ${bistActive}`;

  return {
    US_EQUITY: `${us} | ${macro}`,
    CRYPTO: `${crypto} | ${usdtText}`,
    COMMODITY: `${commodity} | ${realText}`,
    BIST: bist,
    MACRO: `${macro} | ${realText}`
  };
}

function buildDrivers(dataset: Dataset): {
  primary: string[];
  secondary: string[];
  alternatives: string[];
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
} {
  const changed = Object.values(dataset.market)
    .map((p) => ({ p, ch: parseChange(p.note) }))
    .filter((x) => x.ch !== null)
    .sort((a, b) => Math.abs(Number(b.ch)) - Math.abs(Number(a.ch)));

  const toText = (x: { p: typeof dataset.market[string]; ch: number | null }) =>
    `${x.p.label}: ${x.p.value}${x.p.unit === '%' ? '%' : ''} (${Number(x.ch) >= 0 ? '+' : ''}${Number(x.ch).toFixed(2)}%)`;

  const primary = changed.slice(0, 3).map(toText);
  const secondary = changed.slice(3, 6).map(toText);

  if (primary.length === 0) {
    primary.push(
      ...['DXY', 'VIX', 'US10Y']
        .map((id) => dataset.macro[id])
        .filter((p) => p && p.status === 'VALID')
        .map((p) => `${p!.label}: ${p!.value}${p!.unit === '%' ? '%' : ''}`)
    );
  }

  const validRatio = dataset.points.length
    ? dataset.points.filter((p) => p.status === 'VALID').length / dataset.points.length
    : 0;
  const confidence = validRatio >= 0.8 && primary.length >= 3 ? 'HIGH' : validRatio >= 0.5 ? 'MEDIUM' : 'LOW';

  return {
    primary,
    secondary,
    alternatives: [
      'Fiyat hareketi tek başına nedensellik kanıtı değildir; haber/akış verisi olmadan alternatif açıklamalar sınırlıdır.',
      ...dataset.gaps.slice(0, 3).map((g) => `Veri boşluğu: ${g}`)
    ],
    confidence
  };
}

function bestScenario(scenarios: Scenario[]): Scenario | null {
  const withProb = scenarios
    .filter((s) => s.probability !== null && s.horizon === 'MEDIUM')
    .sort((a, b) => Number(b.probability) - Number(a.probability));
  return withProb[0] || null;
}

function buildDecision(
  scenarios: Scenario[],
  dataset: Dataset,
  risk: RiskAssessment,
  findings: AuditFinding[],
  dataGate: DataGate[]
): CeoBriefing['decision'] {
  const critical = findings.filter((f) => f.severity === 'CRITICAL');
  if (risk.killSwitch || critical.length > 0) {
    return {
      action: 'NO_ACTION',
      approvedSymbols: [],
      blockedReasons: [
        ...risk.killSwitchReasons,
        ...critical.slice(0, 3).map((f) => f.claim)
      ],
      maxNewRiskPct: 0,
      riskVeto: true
    };
  }

  const best = bestScenario(scenarios);
  const gateByClass = new Map(dataGate.map((g) => [g.assetClass, g.ready]));
  const typeToClass: Record<string, string> = {
    crypto: 'CRYPTO',
    us_stock: 'US_EQUITY',
    bist: 'BIST',
    commodity: 'COMMODITY'
  };
  const isReady = (assetType: string) => {
    const cls = typeToClass[assetType] || 'MACRO';
    return gateByClass.get(cls as any) !== false;
  };
  const blockedClasses = dataGate.filter((g) => !g.ready).map((g) => g.assetClass);

  const curated = dataset.signals.active
    .filter((s) => s.isCuratedTop10 === true)
    .sort((a, b) => (a.curatorRank || 99) - (b.curatorRank || 99));
  const approvedSymbols = curated
    .filter((s) => isReady(String(s.assetType)))
    .filter(
      (s) => Number.isFinite(s.overallScore) && s.overallScore >= CANONICAL_ELIGIBILITY_THRESHOLD
    )
    .slice(0, 10)
    .map((s) => s.symbol);

  const gateNote = blockedClasses.length > 0
    ? [`Kritik veri eksik olan sınıflar: ${blockedClasses.join(', ')}. Bu sınıflarda yeni risk önerilmez.`]
    : [];

  if (!best || best.probability === null) {
    return {
      action: 'SELECTIVE',
      approvedSymbols,
      blockedReasons: [
        'Orta vade senaryo olasılıkları için yeterli analog yok.',
        ...gateNote
      ],
      maxNewRiskPct: risk.maxNewRiskPct,
      riskVeto: false
    };
  }

  const action: CeoBriefing['decision']['action'] =
    best.name === 'BULL'
      ? risk.approved
        ? 'RISK_ON'
        : 'NO_ACTION'
      : best.name === 'BEAR' || best.name === 'TAIL'
        ? 'RISK_OFF'
        : 'SELECTIVE';

  return {
    action,
    approvedSymbols: action === 'RISK_ON' || action === 'SELECTIVE' ? approvedSymbols : [],
    blockedReasons: risk.approved ? gateNote : [...risk.reasons, ...gateNote],
    maxNewRiskPct: risk.approved ? risk.maxNewRiskPct : 0,
    riskVeto: !risk.approved
  };
}

function deterministicNarrative(ctx: CeoSynthesisContext): string {
  const { dataset, analogs, scenarios, risk, findings } = ctx;
  const dxy = dataset.macro['DXY'];
  const vix = dataset.macro['VIX'];
  const us10 = dataset.macro['US10Y'];
  const cpi = dataset.macro['CPI_YOY'];
  const best = bestScenario(scenarios);

  const lines: string[] = [];
  lines.push(
    `Makro tablo: DXY ${dxy?.status === 'VALID' ? dxy.value : 'N/A'}, VIX ${vix?.status === 'VALID' ? vix.value : 'N/A'}, US10Y ${us10?.status === 'VALID' ? us10.value + '%' : 'N/A'}, TÜFE ${cpi?.status === 'VALID' ? cpi.value + '%' : 'N/A'}.`
  );
  if (analogs.length > 0) {
    const top = analogs.slice(0, 3).map((a) => `${a.asset} ${a.label} (benzerlik ${a.similarity})`);
    lines.push(`En yakın tarihsel analoglar: ${top.join('; ')}. Bunlar nedensellik değil, koşullu benzerliktir.`);
  } else {
    lines.push('Tarihsel analog bulunamadı; bu bir veri boşluğudur.');
  }
  if (best) {
    lines.push(
      `Orta vade en yüksek frekanslı senaryo ${best.name} (${(Number(best.probability) * 100).toFixed(0)}%). Koşullar: ${best.conditions.join(' | ')}.`
    );
  } else {
    lines.push('Orta vade senaryo olasılıkları için yeterli analog yok.');
  }
  lines.push(
    `Risk motoru: ${risk.approved ? 'yeni risk onaylı' : 'yeni risk bloklu'}; tavan %${risk.maxNewRiskPct}. ${risk.killSwitch ? 'Kill switch aktif.' : 'Kill switch kapalı.'}`
  );
  lines.push(
    `Nedensellik tutarlılığı: ${ctx.causal.consistencyScore ?? 'N/A'}%; kırık linkler: ${ctx.causal.brokenLinks.join(', ') || 'yok'}.`
  );
  lines.push(
    `Sanal portföy: ${ctx.paper.equityReturnPct ?? 'N/A'}% / SPX ${ctx.paper.benchmarkReturnPct ?? 'N/A'}% (alpha ${ctx.paper.alphaPct ?? 'N/A'}%).`
  );
  lines.push(`Denetim: ${findings.filter((f) => f.severity === 'CRITICAL').length} kritik, ${findings.filter((f) => f.severity === 'HIGH').length} yüksek bulgu.`);
  lines.push('Bu metin kesinlik iddiası taşımaz; olasılıklar kalibre edilene kadar tahmindir.');
  return lines.join('\n');
}

const NarrativeSchema = z.object({
  narrative: z.string().max(4000),
  alternatives: z.array(z.string().max(300)).max(5),
  dissent: z.array(z.string().max(300)).max(5)
});

async function maybeLlmNarrative(
  ctx: CeoSynthesisContext,
  deterministic: string,
  tier: AgentTier
): Promise<{ narrative: string; alternatives: string[]; dissent: string[]; used: boolean }> {
  const llmSetting = process.env.FACTORY_LLM;
  // Cost control: scheduled/event runs stay deterministic unless explicitly enabled.
  // Manual runs may use the LLM when a key exists. FACTORY_LLM=1 forces it everywhere.
  const allowLlm = llmSetting === '1' || (llmSetting !== '0' && ctx.trigger === 'MANUAL');
  if (!allowLlm) {
    return { narrative: deterministic, alternatives: [], dissent: [], used: false };
  }
  const ai = getGenAI();
  if (!ai) {
    return { narrative: deterministic, alternatives: [], dissent: [], used: false };
  }

  const model =
    tier === 'PREMIUM'
      ? process.env.FACTORY_CEO_MODEL_PREMIUM || 'gemini-3.7-pro'
      : process.env.FACTORY_CEO_MODEL || 'gemini-3.7-flash';

  const compact = {
    regime: await buildRegime(ctx.dataset),
    macro: Object.fromEntries(
      Object.entries(ctx.dataset.macro).map(([k, v]) => [k, { value: v.value, status: v.status }])
    ),
    market: Object.fromEntries(
      Object.entries(ctx.dataset.market).map(([k, v]) => [k, { value: v.value, status: v.status, note: v.note }])
    ),
    scenarios: ctx.scenarios.map((s) => ({
      name: s.name,
      horizon: s.horizon,
      probability: s.probability,
      basis: s.basis,
      conditions: s.conditions,
      invalidators: s.invalidators
    })),
    analogs: ctx.analogs.slice(0, 3).map((a) => ({
      asset: a.asset,
      label: a.label,
      similarity: a.similarity,
      differences: a.differences,
      forwardReturns: a.forwardReturns
    })),
    risk: {
      approved: ctx.risk.approved,
      maxNewRiskPct: ctx.risk.maxNewRiskPct,
      reasons: ctx.risk.reasons,
      killSwitch: ctx.risk.killSwitch
    },
    audit: ctx.findings.slice(0, 6).map((f) => ({ severity: f.severity, claim: f.claim })),
    gaps: ctx.dataset.gaps.slice(0, 8)
  };

  const prompt = `Sen OLYMPUS AI Investment Intelligence Factory'nin GROUP CEO modelisin.
Görev: aşağıdaki kanıt JSON'una dayanarak Türkçe, net, abartısız bir yönetici özeti yaz.
Kurallar:
- Yalnızca verilen JSON'daki bilgileri kullan. Sayısal değer UYDURMA; sayıları zaten rapor gösteriyor, sen niteliksel yorum yaz.
- Veri yoksa "veri yok" de. Kesinlik veya %90 doğruluk iddiası yasak.
- "Belki/olabilir" gibi kaçamak ifadeler yerine koşullu ve net konuş.
- Risk motorunun sınırlarını aşma; kill switch varsa yeni risk önerme.
- Alternatif açıklamalar ve karşı görüş üret.
JSON:
${JSON.stringify(compact).slice(0, 12000)}`;

  try {
    const res = await generateWithRetry(ai, prompt, NarrativeSchema, model, 2);
    return {
      narrative: res.narrative,
      alternatives: res.alternatives,
      dissent: res.dissent,
      used: true
    };
  } catch (err: any) {
    console.warn('[FactoryCEO] LLM narrative skipped:', err?.message || err);
    return { narrative: deterministic, alternatives: [], dissent: [], used: false };
  }
}

function confidenceOf(ctx: CeoSynthesisContext): CeoBriefing['confidence'] {
  const validRatio = ctx.dataset.points.length
    ? ctx.dataset.points.filter((p) => p.status === 'VALID').length / ctx.dataset.points.length
    : 0;
  const analogSample = ctx.analogs.reduce(
    (max, a) => Math.max(max, a.forwardReturns.length),
    0
  );
  const critical = ctx.findings.filter((f) => f.severity === 'CRITICAL').length;
  const level: CeoBriefing['confidence']['level'] =
    validRatio >= 0.8 && analogSample >= 5 && critical === 0
      ? 'HIGH'
      : validRatio >= 0.5 && critical === 0
        ? 'MEDIUM'
        : 'LOW';

  return {
    level,
    basis: `Geçerli veri oranı ${(validRatio * 100).toFixed(0)}%, analog örneklemi ${analogSample}, kritik bulgu ${critical}.`,
    sampleSize: analogSample,
    calibration: ctx.calibration
  };
}

export async function synthesizeCeo(ctx: CeoSynthesisContext): Promise<CeoBriefing> {
  const regime = await buildRegime(ctx.dataset);
  const drivers = buildDrivers(ctx.dataset);
  const decision = buildDecision(ctx.scenarios, ctx.dataset, ctx.risk, ctx.findings, ctx.dataGate);
  const deterministic = deterministicNarrative(ctx);

  const requestedTier: AgentTier =
    ctx.event?.severity === 'HIGH' || process.env.FACTORY_PREMIUM === '1'
      ? 'PREMIUM'
      : 'SPECIALIST';

  const llm = await maybeLlmNarrative(ctx, deterministic, requestedTier);
  const critical = ctx.findings.filter((f) => f.severity === 'CRITICAL').length;
  const high = ctx.findings.filter((f) => f.severity === 'HIGH').length;

  const invalidators = Array.from(
    new Set([
      ...ctx.scenarios.filter((s) => s.name === 'BEAR' || s.name === 'TAIL').flatMap((s) => s.invalidators),
      ...ctx.causal.brokenLinks.map((b) => `Nedensellik kırıldı: ${b}`),
      'VIX > 35 ve kredi spreadlerinde sert genişleme',
      'Reel faizde hızlı yukarı sıçrama',
      'Kritik denetim bulgusu oluşması'
    ])
  ).slice(0, 12);

  const dissent = Array.from(
    new Set([
      ...ctx.reports.flatMap((r) => r.risks).slice(0, 5),
      ...ctx.causal.alternativeExplanations,
      ...llm.dissent
    ])
  ).slice(0, 10);

  return {
    id: crypto.randomUUID(),
    generatedAt: Date.now(),
    trigger: ctx.trigger,
    modelTier: requestedTier,
    llmUsed: llm.used,
    regime,
    marketDrivers: {
      ...drivers,
      alternatives: Array.from(new Set([...drivers.alternatives, ...llm.alternatives])).slice(0, 8)
    },
    pricedIn:
      'Kesin piyasa fiyatlaması, Fed beklentisi ve pozisyonlanma verisi bağlı olmadan ölçülemez. ' +
      'VIX ve DXY seviyeleri yalnızca risk iştahı için bağlam sağlar.',
    narrative: llm.narrative,
    scenarios: ctx.scenarios,
    analogs: ctx.analogs,
    counterExamples: ctx.counterExamples,
    causal: ctx.causal,
    paper: ctx.paper,
    dataGate: ctx.dataGate,
    marketAnchors: {
      SPX: typeof ctx.dataset.market['SPX']?.value === 'number' ? ctx.dataset.market['SPX'].value : null,
      BTC: typeof ctx.dataset.market['BTC']?.value === 'number' ? ctx.dataset.market['BTC'].value : null,
      GOLD: typeof ctx.dataset.market['GOLD']?.value === 'number' ? ctx.dataset.market['GOLD'].value : null,
      asOf: ctx.dataset.generatedAt
    },
    skippedAgents: ctx.skippedAgents,
    agentReports: ctx.reports,
    decision,
    risk: ctx.risk,
    audit: {
      findings: ctx.findings,
      critical,
      high,
      vetoed: ctx.risk.vetoed || critical > 0
    },
    dataQuality: ctx.dataQuality,
    invalidators,
    dissent,
    confidence: confidenceOf(ctx),
    disclaimer:
      'Bu çıktı yatırım tavsiyesi değildir. Olasılıklar kalibre edilene kadar tahmindir; ' +
      'kesinlik veya %90 doğruluk iddiası taşımaz. Sistem otonom emir göndermez.'
  };
}

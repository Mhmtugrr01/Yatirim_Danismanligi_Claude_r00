/**
 * INDEPENDENT RISK & AUDIT ENGINE
 *
 * Deterministic checks run first. They can veto.
 * An optional independent LLM review runs after and may only ADD findings with evidence.
 * The auditor is deliberately not the CEO: it cannot be talked out of a deterministic finding.
 */

import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { AuditFinding, Dataset, DatasetAudit } from './types';
import type { SignalOpportunity } from '../types';
import { getGenAI, generateWithRetry } from '../utils/zod-helper';

let seq = 0;
function fid(prefix: string): string {
  seq = (seq + 1) % 1000000;
  return `audit-${prefix}-${Date.now()}-${seq}`;
}

function finding(
  severity: AuditFinding['severity'],
  category: AuditFinding['category'],
  module: string,
  claim: string,
  evidence: string,
  expected: string,
  actual: string,
  fix: string,
  file?: string,
  line?: number
): AuditFinding {
  return {
    id: fid(category.toLowerCase()),
    severity,
    category,
    module,
    file,
    line,
    claim,
    evidence,
    expected,
    actual,
    fix,
    detectedAt: Date.now()
  };
}

export function auditDataset(dataset: Dataset): DatasetAudit {
  let valid = 0;
  let estimated = 0;
  let unavailable = 0;
  let stale = 0;
  const now = Date.now();

  for (const p of dataset.points) {
    if (p.status === 'VALID') valid++;
    else if (p.status === 'ESTIMATED') estimated++;
    else unavailable++;
    if (p.status !== 'UNAVAILABLE' && now - p.asOf > p.staleAfterMs) stale++;
  }

  const total = dataset.points.length || 1;
  return {
    total: dataset.points.length,
    valid,
    estimated,
    unavailable,
    stale,
    unavailableRatio: Number((unavailable / total).toFixed(3)),
    points: dataset.points,
    gaps: dataset.gaps
  };
}

function t2Potential(s: SignalOpportunity): number | null {
  const current = s.currentPrice ?? s.entryZone?.currentPrice;
  const t2 = s.targets?.t2?.price;
  if (typeof current !== 'number' || typeof t2 !== 'number' || current <= 0) return null;
  return s.direction === 'LONG' ? ((t2 - current) / current) * 100 : ((current - t2) / current) * 100;
}

function t2RiskReward(s: SignalOpportunity): number | null {
  const entry = s.initialPrice ?? s.entryZone?.currentPrice;
  const stop = s.invalidationLevel;
  const t2 = s.targets?.t2?.price;
  if (typeof entry !== 'number' || typeof stop !== 'number' || typeof t2 !== 'number') return null;
  const risk = Math.abs(entry - stop);
  if (risk <= 0) return null;
  const reward = s.direction === 'LONG' ? t2 - entry : entry - t2;
  if (reward <= 0) return null;
  return reward / risk;
}

export function auditSignals(dataset: Dataset): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const active = dataset.signals.all.filter((s) => s.status === 'ACTIVE' || s.status === 'PENDING');
  const curated = active.filter((s) => s.isCuratedTop10 === true);

  if (curated.length > 10) {
    findings.push(
      finding(
        'CRITICAL',
        'KURAL_IHLALI',
        'curator-engine',
        'Top-10 kapasitesi aşıldı',
        `${curated.length} küratörlü sinyal`,
        '<= 10',
        String(curated.length),
        'Küratör sıralamasını ve oto-ikameyi düzelt'
      )
    );
  }

  for (const s of dataset.signals.all) {
    const stop = s.invalidationLevel;
    const entry = s.initialPrice ?? s.entryZone?.currentPrice;

    if (!Number.isFinite(stop) || stop <= 0) {
      findings.push(
        finding('CRITICAL', 'HESAP_UYUMSUZ', 'signal', `${s.symbol}: geçersiz stop`, `invalidationLevel=${stop}`, '> 0', String(stop), 'Yapısal stop yoksa sinyali reddet', undefined, undefined)
      );
    } else if (typeof entry === 'number' && Number.isFinite(entry)) {
      if (s.direction === 'LONG' && !(stop < entry)) {
        findings.push(
          finding('CRITICAL', 'HESAP_UYUMSUZ', 'signal', `${s.symbol}: LONG stop girişin üzerinde`, `entry=${entry}, stop=${stop}`, 'stop < entry', `stop=${stop}`, 'Stop yönünü düzelt', undefined, undefined)
        );
      }
      if (s.direction === 'SHORT' && !(stop > entry)) {
        findings.push(
          finding('CRITICAL', 'HESAP_UYUMSUZ', 'signal', `${s.symbol}: SHORT stop girişin altında`, `entry=${entry}, stop=${stop}`, 'stop > entry', `stop=${stop}`, 'Stop yönünü düzelt', undefined, undefined)
        );
      }
    }

    if (s.status === 'ACTIVE' || s.status === 'PENDING') {
      if (!Number.isFinite(s.overallScore) || s.overallScore < 0 || s.overallScore > 135) {
        findings.push(
          finding('CRITICAL', 'HESAP_UYUMSUZ', 'score', `${s.symbol}: skor aralık dışı`, `overallScore=${s.overallScore}`, '0-135', String(s.overallScore), 'Skoru tek kaynaktan yeniden hesapla')
        );
      }

      const pot = t2Potential(s);
      if (pot !== null && pot < 10) {
        findings.push(
          finding('HIGH', 'KURAL_IHLALI', 'eligibility', `${s.symbol}: T2 kalan potansiyel < %10`, `T2 potansiyel=${pot.toFixed(2)}%`, '>= 10%', `${pot.toFixed(2)}%`, 'Adayı ele veya hedefleri yapısal olarak güncelle')
        );
      }

      const rr = t2RiskReward(s);
      if (rr !== null && rr < 1.5) {
        findings.push(
          finding('HIGH', 'KURAL_IHLALI', 'eligibility', `${s.symbol}: T2 R:R < 1.5`, `R:R=${rr.toFixed(2)}`, '>= 1.5', rr.toFixed(2), 'Adayı ele veya stop/hedefi düzelt')
        );
      }

      if (!s.visual_data) {
        findings.push(
          finding('MEDIUM', 'UI_YANLIS', 'chart', `${s.symbol}: grafik kanıtı (visual_data) yok`, 'visual_data undefined', 'Grafikte kırılım/sweep/FVG kanıtı', 'yok', 'Sinyal kaydına gerçek visual_data ekle')
        );
      }
      if (!s.canonicalEvidence) {
        findings.push(
          finding('MEDIUM', 'VERI_KALITESI', 'signal', `${s.symbol}: kanonik kanıt zinciri yok`, 'canonicalEvidence undefined', 'eventId + lineId + skor bileşenleri', 'yok', 'Kanonik pipeline çıktısını sinyale bağla')
        );
      }
    }

    if (s.status === 'INVALIDATED' && !s.invalidationReason) {
      findings.push(
        finding('MEDIUM', 'VERI_KALITESI', 'signal', `${s.symbol}: iptal nedeni boş`, 'invalidationReason undefined', 'Somut iptal gerekçesi', 'yok', 'İptal nedenini ledger olayından doldur')
      );
    }
  }

  return findings;
}

const CRITICAL_FILES = [
  'server/geometry/breakout-engine.ts',
  'server/agents/orchestrator.ts',
  'server/agents/portfolio-manager.ts',
  'server/signal-tracker.ts',
  'server/market-data.ts',
  'server/signal-db.ts'
];

const FALLBACK_PATTERNS: Array<{
  re: RegExp;
  label: string;
  fix: string;
  require?: RegExp;
  exclude?: RegExp;
}> = [
  {
    re: /\|\|\s*0\.[1-9]\d*/,
    label: 'Numeric || fallback',
    fix: 'Değer yoksa UNAVAILABLE/N/A döndür; sayı uydurma',
    require: /price|stop|entry|target|rsi|volume|dxy|vix|usdt|btc|close|open|high|low|score|risk|correlation|breadth/i,
    exclude: /config|tolerance|pct|default|threshold|limit/i
  },
  {
    re: /\|\|\s*\d{1,4}\.\d+/,
    label: 'Hardcoded numeric || fallback',
    fix: 'Kaynak değer yoksa N/A döndür',
    require: /rsi|price|stop|target|sweep|pivot|level/i,
    exclude: /config|tolerance|pct|default|threshold|limit/i
  },
  {
    re: /(anchor|stop|invalidation|sl)\w*\s*\*\s*0\.[89]\b/i,
    label: 'Synthetic stop multiplier',
    fix: 'Yapısal stop hesaplanamıyorsa adayı reddet'
  },
  {
    re: /getSeedHistoricalSignals|mockSignals|seedHistorical/i,
    label: 'Seeded fake history',
    fix: 'Sahte geçmiş kayıtlarını kaldır'
  }
];

export function auditCodeFallbacks(): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const root = process.cwd();

  for (const rel of CRITICAL_FILES) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    let text = '';
    try {
      text = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      for (const p of FALLBACK_PATTERNS) {
        if (p.require && !p.require.test(line)) continue;
        if (p.exclude && p.exclude.test(line)) continue;
        if (p.re.test(line)) {
          findings.push(
            finding(
              'CRITICAL',
              'SAHTE_VERI',
              'code-audit',
              `${rel}: ${p.label}`,
              trimmed.slice(0, 220),
              'Yalnızca gerçek hesaplanmış değer veya N/A',
              trimmed.slice(0, 220),
              p.fix,
              rel,
              idx + 1
            )
          );
        }
      }
    });
  }

  return findings;
}

export function runDeterministicAudit(dataset: Dataset): AuditFinding[] {
  return [...auditSignals(dataset), ...auditCodeFallbacks()];
}

const IndependentAuditSchema = z.object({
  findings: z
    .array(
      z.object({
        severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
        category: z.enum(['SAHTE_VERI', 'HESAP_UYUMSUZ', 'KURAL_IHLALI', 'VERI_KALITESI', 'UI_YANLIS']),
        claim: z.string().max(500),
        evidence: z.string().max(800),
        expected: z.string().max(300),
        actual: z.string().max(300),
        fix: z.string().max(500)
      })
    )
    .max(8)
});

export async function runIndependentAudit(
  dataset: Dataset,
  deterministic: AuditFinding[]
): Promise<AuditFinding[]> {
  if (process.env.FACTORY_LLM === '0') return [];
  const ai = getGenAI();
  if (!ai) return [];

  const compact = {
    generatedAt: dataset.generatedAt,
    macro: Object.fromEntries(
      Object.entries(dataset.macro).map(([k, v]) => [k, { value: v.value, status: v.status, source: v.source }])
    ),
    market: Object.fromEntries(
      Object.entries(dataset.market).map(([k, v]) => [k, { value: v.value, status: v.status }])
    ),
    counts: dataset.counts,
    activeSignals: dataset.signals.active.map((s) => ({
      symbol: s.symbol,
      direction: s.direction,
      score: s.overallScore,
      status: s.status,
      t2PotentialPct: s.t2RemainingPotentialPct ?? null,
      t2RiskReward: s.t2RiskRewardRatio ?? null,
      hasVisualData: Boolean(s.visual_data),
      hasCanonicalEvidence: Boolean(s.canonicalEvidence)
    })),
    deterministicFindings: deterministic.map((f) => ({
      severity: f.severity,
      category: f.category,
      claim: f.claim,
      evidence: f.evidence
    }))
  };

  const prompt = `Sen OLYMPUS yatırım sisteminin BAĞIMSIZ RİSK VE DENETİM modelisin. CEO'dan ayrı çalışırsın ve onun tezini onaylamak zorunda değilsin.
Aşağıdaki JSON yalnızca kanıt verisidir. Sayı uydurma, kaynakta olmayan değer üretme.
Eksik veri varsa bunu "veri yok" olarak değerlendir. Deterministik bulguları tekrar etme; yalnızca EK bulgu üret.
Her bulgu somut kanıt içermeli. En fazla 8 bulgu döndür.
Veri:
${JSON.stringify(compact).slice(0, 12000)}`;

  try {
    const res = await generateWithRetry(
      ai,
      prompt,
      IndependentAuditSchema,
      process.env.FACTORY_AUDIT_MODEL || 'gemini-3.7-flash',
      2
    );
    return res.findings.map((f, idx) =>
      finding(
        f.severity,
        f.category,
        'independent-audit',
        f.claim,
        f.evidence,
        f.expected,
        f.actual,
        f.fix,
        undefined,
        undefined
      )
    );
  } catch (err: any) {
    console.warn('[FactoryAudit] Independent LLM audit skipped:', err?.message || err);
    return [];
  }
}

export function auditVeto(findings: AuditFinding[]): { vetoed: boolean; critical: number; high: number } {
  const critical = findings.filter((f) => f.severity === 'CRITICAL').length;
  const high = findings.filter((f) => f.severity === 'HIGH').length;
  return { vetoed: critical > 0, critical, high };
}

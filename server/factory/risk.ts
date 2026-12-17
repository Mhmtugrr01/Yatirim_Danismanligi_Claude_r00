/**
 * PORTFOLIO & RISK ENGINE
 *
 * The CEO cannot override this module. A critical audit finding or a broken data gate
 * reduces the new-risk budget to zero.
 */

import type { AuditFinding, Dataset, RiskAssessment } from './types';
import { auditVeto } from './audit';
import { optionalFinite } from '../utils/integrity';

function cumulativeDrawdownR(dataset: Dataset): number | null {
  const closed = [...dataset.signals.closed].sort(
    (a, b) => (a.closedAt || a.createdAt) - (b.closedAt || b.createdAt)
  );
  if (closed.length === 0) return null;
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  for (const s of closed) {
    let r = 0;
    if (typeof s.realizedRR === 'number' && Number.isFinite(s.realizedRR)) r = s.realizedRR;
    else if (s.status === 'INVALIDATED') r = -1;
    else if (s.status === 'HIT_T3') {
      const rr = optionalFinite(s.targets?.t3?.rr);
      if (rr === null) continue;
      r = rr;
    } else if (s.status === 'HIT_T2') {
      const rr = optionalFinite(s.targets?.t2?.rr);
      if (rr === null) continue;
      r = rr;
    } else if (s.status === 'HIT_T1') {
      const rr = optionalFinite(s.targets?.t1?.rr);
      if (rr === null) continue;
      r = rr;
    }
    equity += r;
    if (equity > peak) peak = equity;
    maxDd = Math.min(maxDd, equity - peak);
  }
  return Number(maxDd.toFixed(2));
}

export function buildRiskAssessment(dataset: Dataset, findings: AuditFinding[]): RiskAssessment {
  const veto = auditVeto(findings);
  const reasons: string[] = [];
  const killSwitchReasons: string[] = [];

  const active = dataset.signals.active;
  const curated = active.filter((s) => s.isCuratedTop10 === true);
  const drawdownR = cumulativeDrawdownR(dataset);

  const concentrationMap = new Map<string, number>();
  for (const s of active) {
    const key = s.clusterThemeId || String(s.assetType);
    concentrationMap.set(key, (concentrationMap.get(key) || 0) + 1);
  }
  const concentration = Array.from(concentrationMap.entries()).map(([key, count]) => ({
    key,
    count,
    note: count > 5 ? 'Yoğunlaşma yüksek' : 'Normal'
  }));

  const validRatio = dataset.points.length > 0
    ? dataset.points.filter((p) => p.status === 'VALID').length / dataset.points.length
    : 0;
  const staleRatio = dataset.points.length > 0
    ? dataset.points.filter((p) => p.status !== 'UNAVAILABLE' && Date.now() - p.asOf > p.staleAfterMs).length /
      dataset.points.length
    : 0;

  if (veto.critical > 0) {
    killSwitchReasons.push(`${veto.critical} kritik denetim bulgusu`);
  }
  if (validRatio < 0.5) {
    killSwitchReasons.push(`Geçerli veri oranı düşük: ${(validRatio * 100).toFixed(0)}%`);
  }
  if (staleRatio > 0.4) {
    killSwitchReasons.push(`Bayat veri oranı yüksek: ${(staleRatio * 100).toFixed(0)}%`);
  }
  if (drawdownR !== null && drawdownR <= -15) {
    killSwitchReasons.push(`Portföy drawdown ${drawdownR}R (<= -15R)`);
  }
  if (curated.length > 10) {
    killSwitchReasons.push(`Top-10 kapasitesi aşıldı: ${curated.length}`);
  }

  const killSwitch = killSwitchReasons.length > 0;

  let maxNewRiskPct = 1.0;
  if (killSwitch) maxNewRiskPct = 0;
  else if (veto.high > 0) maxNewRiskPct = 0.5;

  if (veto.critical > 0) reasons.push('Kritik denetim bulgusu: yeni risk açılmaz.');
  if (veto.high > 0) reasons.push(`${veto.high} yüksek bulgu: risk bütçesi yarıya indirildi.`);
  if (drawdownR !== null) reasons.push(`Kapanmış sinyallerden kümülatif drawdown: ${drawdownR}R.`);
  if (concentration.some((c) => c.count > 5)) {
    reasons.push('Aynı küme/varlık sınıfında yoğunlaşma > 5 pozisyon.');
  }
  if (dataset.gaps.length > 0) {
    reasons.push(`${dataset.gaps.length} veri boşluğu risk değerlendirmesini sınırlıyor.`);
  }
  if (reasons.length === 0) {
    reasons.push('Belirgin risk bloğu yok; standart risk bütçesi uygulanabilir.');
  }

  return {
    approved: !killSwitch,
    vetoed: veto.vetoed,
    reasons,
    portfolioHeatPct: null,
    maxNewRiskPct,
    concentration,
    correlations: dataset.correlations,
    drawdownR,
    killSwitch,
    killSwitchReasons
  };
}

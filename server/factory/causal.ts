/**
 * CAUSAL INTELLIGENCE (mechanism consistency, not causal inference)
 *
 * The system does not claim causality from correlation. It checks whether the
 * expected transmission direction is currently working. If the sign flips,
 * the link is reported as BROKEN and alternative explanations are listed.
 */

import type { CausalLink, CausalReport, Dataset } from './types';

interface LinkSpec {
  from: string;
  to: string;
  pair: string;
  expectedSign: 'POSITIVE' | 'NEGATIVE';
  note: string;
}

const SPECS: LinkSpec[] = [
  {
    from: 'DXY',
    to: 'SPX',
    pair: 'SPX/DXY',
    expectedSign: 'NEGATIVE',
    note: 'Dolar güçlenince ABD riskli varlıkları baskılanır.'
  },
  {
    from: 'US10Y',
    to: 'SPX',
    pair: 'SPX/US10Y',
    expectedSign: 'NEGATIVE',
    note: 'Uzun vadeli faiz yükselince değerlemeler baskılanır.'
  },
  {
    from: 'VIX',
    to: 'SPX',
    pair: 'SPX/VIX',
    expectedSign: 'NEGATIVE',
    note: 'Volatilite yükselince risk iştahı düşer.'
  },
  {
    from: 'DXY',
    to: 'GOLD',
    pair: 'GOLD/DXY',
    expectedSign: 'NEGATIVE',
    note: 'Dolar güçlenince altın dolar cinsinden baskılanır.'
  },
  {
    from: 'DXY',
    to: 'BTC',
    pair: 'BTC/DXY',
    expectedSign: 'NEGATIVE',
    note: 'Dolar likiditesi sıkılaşınca kripto risk iştahı düşer.'
  }
];

export function buildCausalReport(dataset: Dataset): CausalReport {
  const corrMap = new Map(dataset.correlations.map((c) => [c.pair, c.value]));

  const links: CausalLink[] = SPECS.map((spec) => {
    const observed = corrMap.get(spec.pair) ?? null;
    let status: CausalLink['status'] = 'INSUFFICIENT';
    if (observed !== null) {
      const consistent =
        spec.expectedSign === 'NEGATIVE' ? observed < 0 : observed > 0;
      status = consistent ? 'CONSISTENT' : 'BROKEN';
    }
    return {
      from: spec.from,
      to: spec.to,
      expectedSign: spec.expectedSign,
      observedCorrelation: observed,
      status,
      note: spec.note
    };
  });

  const evaluated = links.filter((l) => l.status !== 'INSUFFICIENT');
  const consistent = evaluated.filter((l) => l.status === 'CONSISTENT').length;
  const broken = links.filter((l) => l.status === 'BROKEN');

  return {
    generatedAt: Date.now(),
    links,
    consistencyScore: evaluated.length > 0
      ? Number(((consistent / evaluated.length) * 100).toFixed(1))
      : null,
    brokenLinks: broken.map((l) => `${l.from} → ${l.to}`),
    alternativeExplanations: broken.map(
      (l) =>
        `${l.from} → ${l.to} beklenen yönde çalışmıyor. Büyüme korkusu, güvenli liman akışı, pozisyon kapanması veya veri gürültüsü baskın olabilir; tek başına nedensellik iddiası kurulamaz.`
    )
  };
}

/**
 * SPECIALIST AGENT REPORTS
 *
 * These reports are deterministic. They read real data points and existing canonical signals.
 * They never invent a number. Optional LLM enrichment belongs to the CEO layer, not here.
 */

import type {
  AgentReport,
  AgentClaim,
  AuditFinding,
  Calibration,
  CausalReport,
  Dataset,
  DataGate,
  DataPoint,
  EvidenceRef,
  FactoryEvent,
  HistoricalAnalog,
  PaperPerformance,
  RiskAssessment,
  Scenario
} from './types';
import { pointEvidence } from './data';

function ev(p?: DataPoint): EvidenceRef {
  if (!p) {
    return { sourceId: 'missing', label: 'N/A', value: null, asOf: Date.now(), status: 'UNAVAILABLE' };
  }
  return pointEvidence(p);
}

function fmt(p?: DataPoint): string {
  if (!p || p.status !== 'VALID') return 'N/A';
  return `${p.value}${p.unit === 'index' ? '' : p.unit === '%' ? '%' : ' ' + p.unit}`;
}

function derived(id: string, label: string, value: number | string | null): EvidenceRef {
  return {
    sourceId: id,
    label,
    value,
    asOf: Date.now(),
    status: value === null ? 'UNAVAILABLE' : 'VALID'
  };
}

function claim(text: string, evidence: EvidenceRef[], confidence = 0.7): AgentClaim {
  // Source-traceability rule: every claim must carry at least one evidence ref.
  // Counts and engine-derived metrics are labeled AGENT_DERIVED, never presented as market data.
  const evidenceRefs = evidence.length > 0
    ? evidence
    : [derived('AGENT_DERIVED', 'Ajan tarafından hesaplanan metrik', text)];
  return { text, evidence: evidenceRefs, confidence };
}

function report(
  agentId: string,
  agentName: string,
  tier: AgentReport['tier'],
  summary: string,
  claims: AgentClaim[],
  risks: string[],
  dataGaps: string[]
): AgentReport {
  const status: AgentReport['status'] =
    claims.length === 0 ? 'BLOCKED' : dataGaps.length > 3 ? 'PARTIAL' : 'OK';
  return {
    agentId,
    agentName,
    tier,
    status,
    summary,
    claims,
    risks,
    dataGaps,
    generatedAt: Date.now()
  };
}

function signalsOf(dataset: Dataset, type: string) {
  return dataset.signals.active.filter((s) => s.assetType === type);
}

export interface AgentContext {
  dataset: Dataset;
  analogs: HistoricalAnalog[];
  counterExamples: HistoricalAnalog[];
  scenarios: Scenario[];
  findings: AuditFinding[];
  risk: RiskAssessment;
  calibration: Calibration;
  causal: CausalReport;
  paper: PaperPerformance;
  dataGate: DataGate[];
}

export const ALL_AGENT_IDS = [
  'global-macro',
  'us-markets',
  'crypto-intelligence',
  'commodities',
  'turkey-intelligence',
  'cross-asset',
  'quant-structure',
  'historical-analogues',
  'scenario-forecast',
  'causal-intelligence',
  'red-team',
  'portfolio-risk',
  'independent-audit',
  'investment-committee',
  'chief-strategist',
  'execution-monitoring',
  'learning-performance',
  'paper-performance',
  'data-gate'
] as const;

export function selectAgentIds(
  event: FactoryEvent | null,
  trigger: string
): Set<string> | null {
  if (trigger === 'MANUAL' || !event) return null;

  const core = [
    'global-macro',
    'cross-asset',
    'quant-structure',
    'historical-analogues',
    'scenario-forecast',
    'causal-intelligence',
    'red-team',
    'portfolio-risk',
    'independent-audit',
    'investment-committee',
    'chief-strategist',
    'learning-performance',
    'paper-performance',
    'data-gate'
  ];
  const ids = new Set<string>(core);

  if (event.kind === 'PRICE_SHIFT') {
    ids.add('crypto-intelligence');
    ids.add('us-markets');
  }
  if (event.kind === 'VOLATILITY_SHIFT') {
    ids.add('global-macro');
    ids.add('us-markets');
    ids.add('crypto-intelligence');
    ids.add('commodities');
  }
  if (event.kind === 'MACRO_SHIFT') {
    ids.add('global-macro');
    ids.add('us-markets');
    ids.add('commodities');
    ids.add('turkey-intelligence');
  }
  return ids;
}

export function buildAgentReports(
  ctx: AgentContext,
  activeIds?: Set<string> | null
): AgentReport[] {
  const { dataset, analogs, scenarios, findings, risk, calibration, causal, paper, dataGate } = ctx;
  const reports: AgentReport[] = [];

  // 1. Global Macro
  {
    const dxy = dataset.macro['DXY'];
    const vix = dataset.macro['VIX'];
    const us10 = dataset.macro['US10Y'];
    const real = dataset.macro['REAL_10Y'];
    const cpi = dataset.macro['CPI_YOY'];
    const dff = dataset.macro['FED_FUNDS'];
    const unrate = dataset.macro['UNRATE'];
    const gaps = [
      cpi?.status !== 'VALID' ? `ABD TÜFE: ${cpi?.note || 'veri yok'}` : '',
      dff?.status !== 'VALID' ? `Fed fonları: ${dff?.note || 'veri yok'}` : '',
      unrate?.status !== 'VALID' ? `İşsizlik: ${unrate?.note || 'veri yok'}` : '',
      dataset.macro['FED_EXPECTATION']?.status !== 'VALID' ? 'Fed faiz beklentisi: yetkili kaynak yok' : ''
    ].filter(Boolean);

    reports.push(
      report(
        'global-macro',
        'Global Macro Intelligence',
        'SPECIALIST',
        `DXY ${fmt(dxy)}, VIX ${fmt(vix)}, US10Y ${fmt(us10)}, reel 10Y ${fmt(real)}.`,
        [
          claim(`Dolar endeksi ${fmt(dxy)}; ${dxy?.note || 'değişim verisi yok'}.`, [ev(dxy)], 0.75),
          claim(`Volatilite ${fmt(vix)}; risk iştahı ${vix?.status === 'VALID' && Number(vix.value) > 25 ? 'baskı altında' : 'görece sakin'}.`, [ev(vix)], 0.7),
          claim(`ABD 10Y ${fmt(us10)}; reel faiz ${fmt(real)}.`, [ev(us10), ev(real)], real?.status === 'VALID' ? 0.75 : 0.4),
          claim(`Enflasyon ${fmt(cpi)}, Fed fonları ${fmt(dff)}, işsizlik ${fmt(unrate)}.`, [ev(cpi), ev(dff), ev(unrate)], cpi?.status === 'VALID' ? 0.7 : 0.25)
        ],
        [
          'Fed beklentisi ve enflasyon sürprizi olmadan faiz patikası kesinleştirilemez.',
          'Türkiye verileri ayrı sağlayıcı gerektirir.'
        ],
        gaps
      )
    );
  }

  // 2. US Markets
  {
    const spx = dataset.market['SPX'];
    const ndx = dataset.market['NDX'];
    const tlt = dataset.market['TLT'];
    const hyg = dataset.market['HYG'];
    const sigs = signalsOf(dataset, 'us_stock');
    const gaps = [
      spx?.status !== 'VALID' ? 'S&P 500 fiyatı yok' : '',
      hyg?.status !== 'VALID' ? 'HYG (kredi iştahı) yok' : ''
    ].filter(Boolean);

    reports.push(
      report(
        'us-markets',
        'US Markets Intelligence',
        'SPECIALIST',
        `S&P ${fmt(spx)}, Nasdaq ${fmt(ndx)}, TLT ${fmt(tlt)}, HYG ${fmt(hyg)}. ${sigs.length} aktif ABD sinyali.`,
        [
          claim(`ABD endeksleri: S&P ${fmt(spx)}, Nasdaq ${fmt(ndx)}.`, [ev(spx), ev(ndx)], 0.75),
          claim(`Tahvil/kredi: TLT ${fmt(tlt)}, HYG ${fmt(hyg)}.`, [ev(tlt), ev(hyg)], 0.6),
          claim(`Aktif ABD sinyali: ${sigs.length} adet; küratörlü: ${sigs.filter((s) => s.isCuratedTop10).length}.`, [], 0.8)
        ],
        ['Sektör rotasyonu ve şirket bazlı bilanço verisi bağlı değil.'],
        gaps
      )
    );
  }

  // 3. Crypto Intelligence
  {
    const btc = dataset.market['BTC'];
    const eth = dataset.market['ETH'];
    const usdtD = dataset.macro['USDT_D'];
    const btcD = dataset.macro['BTCD'];
    const sigs = signalsOf(dataset, 'crypto');
    const gaps = [
      'ETF akışları: yetkili kaynak bağlı değil',
      'Fonlama oranı / açık pozisyon: yetkili kaynak bağlı değil',
      'Zincir üstü akışlar: yetkili kaynak bağlı değil'
    ];

    reports.push(
      report(
        'crypto-intelligence',
        'Crypto Intelligence',
        'SPECIALIST',
        `BTC ${fmt(btc)}, ETH ${fmt(eth)}, USDT.D ${fmt(usdtD)}, BTC.D ${fmt(btcD)}. ${sigs.length} aktif kripto sinyali.`,
        [
          claim(`Bitcoin ${fmt(btc)}, Ethereum ${fmt(eth)}.`, [ev(btc), ev(eth)], 0.75),
          claim(`USDT dominansı ${fmt(usdtD)}, BTC dominansı ${fmt(btcD)}.`, [ev(usdtD), ev(btcD)], 0.7),
          claim(`Aktif kripto sinyali: ${sigs.length}; küratörlü: ${sigs.filter((s) => s.isCuratedTop10).length}.`, [], 0.8)
        ],
        ['Fonlama/OI ve ETF akışı olmadan kaldıraç ve likidite riski ölçülemez.'],
        gaps
      )
    );
  }

  // 4. Commodities
  {
    const gold = dataset.market['GOLD'];
    const silver = dataset.market['SILVER'];
    const brent = dataset.market['BRENT'];
    const sigs = signalsOf(dataset, 'commodity');
    const gaps = [gold?.status !== 'VALID' ? 'Altın fiyatı yok' : '', brent?.status !== 'VALID' ? 'Brent fiyatı yok' : ''].filter(Boolean);

    reports.push(
      report(
        'commodities',
        'Commodities Intelligence',
        'SPECIALIST',
        `Altın ${fmt(gold)}, gümüş ${fmt(silver)}, Brent ${fmt(brent)}. ${sigs.length} aktif emtia sinyali.`,
        [
          claim(`Altın ${fmt(gold)}, gümüş ${fmt(silver)}; reel faiz ${fmt(dataset.macro['REAL_10Y'])}.`, [ev(gold), ev(silver), ev(dataset.macro['REAL_10Y'])], 0.65),
          claim(`Brent ${fmt(brent)}.`, [ev(brent)], 0.65),
          claim(`Aktif emtia sinyali: ${sigs.length}.`, [], 0.8)
        ],
        ['Stok/arz-talep ve jeopolitik veri bağlı değil; emtia tezi sınırlı.'],
        gaps
      )
    );
  }

  // 5. Turkey Intelligence
  {
    const usdtry = dataset.market['USDTRY'];
    const sigs = signalsOf(dataset, 'bist');
    const gaps = [
      'TCMB politika faizi: EVDS anahtarı yok',
      'TÜİK enflasyon: kaynak bağlı değil',
      'CDS: kaynak bağlı değil'
    ];

    reports.push(
      report(
        'turkey-intelligence',
        'Turkey Intelligence',
        'SPECIALIST',
        `USD/TRY ${fmt(usdtry)}. BIST aktif sinyali: ${sigs.length}.`,
        [
          claim(`USD/TRY ${fmt(usdtry)}; BIST sinyali ${sigs.length}.`, [ev(usdtry)], usdtry?.status === 'VALID' ? 0.7 : 0.3),
          claim(`BIST küratörlü sinyal: ${sigs.filter((s) => s.isCuratedTop10).length}.`, [], 0.7)
        ],
        ['TCMB/enflasyon/CDS olmadan Türkiye rejimi tam okunamaz.'],
        gaps
      )
    );
  }

  // 6. Cross-Asset
  {
    const valid = dataset.correlations.filter((c) => c.value !== null);
    reports.push(
      report(
        'cross-asset',
        'Cross-Asset Intelligence',
        'SPECIALIST',
        `Geçerli korelasyon: ${valid.length}/${dataset.correlations.length}.`,
        valid.map((c) => claim(`${c.pair} korelasyonu ${c.value}.`, [], 0.65)),
        ['Korelasyonlar kriz rejiminde bozulabilir; tek başına pozisyon gerekçesi değildir.'],
        valid.length === 0 ? ['Korelasyon için yeterli günlük veri yok'] : []
      )
    );
  }

  // 7. Quant & Market Structure
  {
    const active = dataset.signals.active;
    const curated = dataset.signals.curatedTop10;
    const scores = active.map((s) => s.overallScore).filter((n) => Number.isFinite(n));
    const avgScore = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    const top = [...active].sort((a, b) => b.overallScore - a.overallScore).slice(0, 3);

    reports.push(
      report(
        'quant-structure',
        'Quant & Market Structure',
        'SPECIALIST',
        `Aktif ${active.length}, küratörlü ${curated.length}, ortalama skor ${avgScore === null ? 'N/A' : avgScore.toFixed(1)}.`,
        [
          claim(`Aktif sinyal ${active.length}; küratörlü ${curated.length}.`, [], 0.85),
          claim(
            `En yüksek skorlu: ${top.map((s) => `${s.symbol}(${s.overallScore})`).join(', ') || 'yok'}.`,
            [],
            0.8
          )
        ],
        ['Skorlar kanonik motordan gelmeli; legacy yol kullanılmamalı.'],
        active.length === 0 ? ['Aktif sinyal yok; kantitatif yapı örneklemi boş'] : []
      )
    );
  }

  // 8. Historical Analogues
  {
    const top = analogs.slice(0, 3);
    reports.push(
      report(
        'historical-analogues',
        'Historical Analogues',
        'PREMIUM',
        top.length
          ? `En yakın ${top.length} analog: ${top.map((a) => `${a.asset} ${a.label} (${a.similarity})`).join('; ')}.`
          : 'Yeterli analog bulunamadı.',
        top.map((a) =>
          claim(
            `${a.asset} ${a.label}: benzerlik ${a.similarity}. ${a.forwardReturns.map((f) => `${f.horizonBars} bar ${f.returnPct}%`).join(', ') || 'ileri getiri yok'}.`,
            [],
            0.6
          )
        ),
        ['Benzerlik nedensellik değildir; farklı sonuçlanan dönemler de listelenmeli.'],
        top.length === 0 ? ['Analog veri seti yetersiz'] : []
      )
    );
  }

  // 9. Scenario & Forecast
  {
    const medium = scenarios.filter((s) => s.horizon === 'MEDIUM');
    const withProb = medium.filter((s) => s.probability !== null);
    reports.push(
      report(
        'scenario-forecast',
        'Scenario & Forecast Lab',
        'PREMIUM',
        withProb.length
          ? `Orta vade: ${withProb.map((s) => `${s.name} ${(Number(s.probability) * 100).toFixed(0)}%`).join(', ')}.`
          : 'Orta vade olasılıkları için yeterli analog yok.',
        withProb.map((s) =>
          claim(`${s.name}: ${(Number(s.probability) * 100).toFixed(1)}%; koşullar: ${s.conditions.join(' | ')}.`, s.evidence, 0.55)
        ),
        ['Olasılıklar analog frekansıdır; gelecek garantisi değildir.'],
        withProb.length === 0 ? ['Senaryo olasılıkları için örneklem < 5'] : []
      )
    );
  }

  // 10. Red Team
  {
    const top = [...dataset.signals.active].sort((a, b) => b.overallScore - a.overallScore).slice(0, 3);
    const vix = dataset.macro['VIX'];
    const dxy = dataset.macro['DXY'];
    const claims: AgentClaim[] = [];
    const risks: string[] = [];

    for (const s of top) {
      if (s.direction === 'LONG' && vix?.status === 'VALID' && Number(vix.value) > 25) {
        claims.push(claim(`${s.symbol} LONG, VIX ${fmt(vix)} iken risk-off rüzgârına açık.`, [ev(vix)], 0.6));
      }
      if (s.direction === 'LONG' && dxy?.note?.includes('+') && dxy.note.includes('%')) {
        claims.push(claim(`${s.symbol} LONG, DXY güçlenirken dolar baskısına açık.`, [ev(dxy)], 0.55));
      }
      if (s.isCounterTrend) {
        claims.push(claim(`${s.symbol}: üst zaman dilimiyle çelişki (counter-trend).`, [], 0.7));
      }
      if (!s.visual_data) {
        claims.push(claim(`${s.symbol}: grafik kanıtı eksik; tez doğrulanamıyor.`, [], 0.8));
      }
      if (s.t2RemainingPotentialPct !== undefined && s.t2RemainingPotentialPct < 10) {
        claims.push(claim(`${s.symbol}: T2 kalan potansiyel %${s.t2RemainingPotentialPct.toFixed(1)} (<10).`, [], 0.85));
      }
    }

    if (claims.length === 0) {
      claims.push(claim('Aktif tezlerde belirgin bir karşı-kanıt bulunamadı; yine de veri boşlukları izlenmeli.', [], 0.5));
    }
    if (top.length === 0) risks.push('Karşı tez üretmek için aktif sinyal yok.');
    risks.push('Red Team yalnızca mevcut veriyle konuşur; haber/jeopolitik bağlı değil.');

    reports.push(
      report('red-team', 'Red Team & Counter-Thesis', 'PREMIUM', `${claims.length} karşı-kanıt üretildi.`, claims, risks, [])
    );
  }

  // 11. Portfolio & Risk
  {
    reports.push(
      report(
        'portfolio-risk',
        'Portfolio & Risk Engine',
        'SPECIALIST',
        `Onay: ${risk.approved ? 'EVET' : 'HAYIR'}; kill switch: ${risk.killSwitch ? 'AKTİF' : 'kapalı'}.`,
        [
          claim(`Yeni risk bütçesi: %${risk.maxNewRiskPct}.`, [], 0.8),
          claim(`Portföy ısısı: ${risk.portfolioHeatPct === null ? 'N/A' : `%${risk.portfolioHeatPct}`}; drawdown: ${risk.drawdownR === null ? 'N/A' : `${risk.drawdownR.toFixed(2)}R`}.`, [], 0.7),
          ...risk.reasons.map((r) => claim(r, [], 0.75))
        ],
        risk.killSwitchReasons,
        risk.correlations.filter((c) => c.value === null).map((c) => `${c.pair} korelasyonu N/A`)
      )
    );
  }

  // 12. Independent Audit
  {
    const critical = findings.filter((f) => f.severity === 'CRITICAL');
    const high = findings.filter((f) => f.severity === 'HIGH');
    reports.push(
      report(
        'independent-audit',
        'Independent Risk & Audit',
        'PREMIUM',
        `${critical.length} kritik, ${high.length} yüksek bulgu.`,
        [
          claim(`Kritik bulgu: ${critical.length}; yüksek: ${high.length}.`, [], 0.9),
          ...critical.slice(0, 3).map((f) => claim(`${f.claim} (${f.file || f.module}${f.line ? ':' + f.line : ''}).`, [], 0.95))
        ],
        critical.map((f) => f.claim),
        []
      )
    );
  }

  // 13. Investment Committee
  {
    const okReports = reports.filter((r) => r.status !== 'BLOCKED');
    const dissent = okReports.flatMap((r) => r.risks).slice(0, 6);
    reports.push(
      report(
        'investment-committee',
        'Investment Decision Committee',
        'PREMIUM',
        `${okReports.length} rapor değerlendirildi; ${dissent.length} ayrışma noktası.`,
        [
          claim(`Komiteye giren rapor: ${okReports.length}; bloke: ${reports.filter((r) => r.status === 'BLOCKED').length}.`, [], 0.8),
          claim(`Ayrışma: ${dissent.join(' | ') || 'belirgin ayrışma yok'}.`, [], 0.6)
        ],
        dissent,
        []
      )
    );
  }

  // 14. Chief Investment Strategist
  {
    const bestScenario = [...scenarios]
      .filter((s) => s.probability !== null && s.horizon === 'MEDIUM')
      .sort((a, b) => Number(b.probability) - Number(a.probability))[0];
    const bestSignal = [...dataset.signals.active].sort((a, b) => b.overallScore - a.overallScore)[0];
    reports.push(
      report(
        'chief-strategist',
        'Chief Investment Strategist',
        'PREMIUM',
        bestScenario
          ? `Orta vadede en yüksek olasılık: ${bestScenario.name} (${(Number(bestScenario.probability) * 100).toFixed(0)}%).`
          : 'Orta vade tezi için yeterli veri yok.',
        [
          claim(
            bestSignal
              ? `En güçlü sinyal ${bestSignal.symbol} ${bestSignal.direction}, skor ${bestSignal.overallScore}.`
              : 'Aktif sinyal yok; yeni risk önerilmez.',
            [],
            0.7
          ),
          claim(`Önerilen yeni risk tavanı: %${risk.maxNewRiskPct}.`, [], 0.8)
        ],
        ['Stratejist tezi CEO ve Risk motoru tarafından ayrıca sınanmalıdır.'],
        bestScenario ? [] : ['Senaryo örneklemi yetersiz']
      )
    );
  }

  // 15. Execution & Monitoring
  {
    const top = [...dataset.signals.active]
      .filter((s) => s.isCuratedTop10 === true)
      .sort((a, b) => (a.curatorRank || 99) - (b.curatorRank || 99));
    reports.push(
      report(
        'execution-monitoring',
        'Execution & Monitoring',
        'ECONOMY',
        `İzlenen küratörlü sinyal: ${top.length}. Otonom emir yok.`,
        [
          claim(`İzleme listesi: ${top.map((s) => s.symbol).join(', ') || 'boş'}.`, [], 0.8),
          claim('Emir gönderimi yok; yalnızca öneri ve alarm üretilir.', [], 0.95)
        ],
        ['Uygulama katmanı komisyon/kayma modeli bağlı değil.'],
        []
      )
    );
  }

  // 16. Learning & Performance
  {
    reports.push(
      report(
        'learning-performance',
        'Learning & Performance',
        'ECONOMY',
        calibration.note,
        [
          claim(
            `Çözülmüş tahmin: ${calibration.resolved}/${calibration.sampleSize}; yön isabeti: ${calibration.directionalAccuracy === null ? 'N/A' : `%${calibration.directionalAccuracy}`}; Brier: ${calibration.brierScore === null ? 'N/A' : calibration.brierScore}.`,
            [],
            calibration.resolved >= 30 ? 0.8 : 0.4
          )
        ],
        ['30 çözülmüş tahmin altında başarı oranı iddia edilemez.'],
        calibration.resolved < 30 ? [`Örneklem küçük: ${calibration.resolved}/30`] : []
      )
    );
  }

  // 17. Causal Intelligence (mechanism consistency)
  {
    const evaluated = causal.links.filter((l) => l.status !== 'INSUFFICIENT');
    reports.push(
      report(
        'causal-intelligence',
        'Causal Intelligence',
        'PREMIUM',
        causal.consistencyScore === null
          ? 'Nedensellik kontrolü için yeterli korelasyon yok.'
          : `Mekanizma tutarlılığı %${causal.consistencyScore} (${evaluated.length}/${causal.links.length} link değerlendirildi).`,
        causal.links.map((l) =>
          claim(
            `${l.from} → ${l.to}: ${l.status}; gözlenen korelasyon ${l.observedCorrelation ?? 'N/A'} (beklenen ${l.expectedSign}).`,
            l.observedCorrelation === null
              ? []
              : [derived(`CAUSAL:${l.from}:${l.to}`, 'Günlük getiri korelasyonu', l.observedCorrelation)],
            l.status === 'CONSISTENT' ? 0.75 : l.status === 'BROKEN' ? 0.6 : 0.3
          )
        ),
        causal.brokenLinks.map((b) => `${b} beklenen yönde çalışmıyor.`),
        causal.links.filter((l) => l.status === 'INSUFFICIENT').map((l) => `${l.from}→${l.to}: korelasyon yok`)
      )
    );
  }

  // 18. Paper Portfolio & Benchmark
  {
    reports.push(
      report(
        'paper-performance',
        'Paper Portfolio & Benchmark',
        'ECONOMY',
        paper.sampleSize > 0
          ? `Sanal portföy ${paper.equityReturnPct}% · SPX ${paper.benchmarkReturnPct ?? 'N/A'}% · alpha ${paper.alphaPct ?? 'N/A'}%.`
          : paper.note,
        [
          claim(
            `Açık küratörlü pozisyon: ${paper.sampleSize}; sanal getiri: ${paper.equityReturnPct ?? 'N/A'}%; benchmark: ${paper.benchmarkReturnPct ?? 'N/A'}%; alpha: ${paper.alphaPct ?? 'N/A'}%.`,
            [derived('PAPER:EQUITY', 'Sanal portföy getirisi', paper.equityReturnPct)],
            0.7
          ),
          claim(
            `Maks. açık pozisyon düşüşü (yaklaşık): ${paper.maxDrawdownPct ?? 'N/A'}%.`,
            [derived('PAPER:DD', 'Açık pozisyon en kötü getirisi', paper.maxDrawdownPct)],
            0.6
          )
        ],
        paper.sampleSize === 0 ? ['Açık küratörlü pozisyon yok.'] : [],
        []
      )
    );
  }

  // 19. Data Gate
  {
    const missing = dataGate.filter((g) => !g.ready);
    reports.push(
      report(
        'data-gate',
        'Data Gate',
        'SPECIALIST',
        missing.length === 0
          ? 'Tüm varlık sınıfları için kritik veri hazır.'
          : `${missing.length} varlık sınıfında kritik veri eksik: ${missing.map((m) => m.assetClass).join(', ')}.`,
        dataGate.map((g) =>
          claim(
            `${g.assetClass}: ${g.ready ? 'HAZIR' : 'EKSİK'}${g.missing.length ? ` (${g.missing.join(', ')})` : ''}.`,
            [derived(`GATE:${g.assetClass}`, 'Veri kapısı', g.ready ? 1 : 0)],
            g.ready ? 0.9 : 0.5
          )
        ),
        missing.map((m) => `${m.assetClass}: ${m.missing.join(', ')}`),
        []
      )
    );
  }

  return activeIds ? reports.filter((r) => activeIds.has(r.agentId)) : reports;
}

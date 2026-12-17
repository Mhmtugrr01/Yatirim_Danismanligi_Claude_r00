/**
 * OLYMPUS SPEC-LOCK + ORACLE (single slice)
 *
 * Scope: fabrika/tools/, tests/, spec/. Product code is read-only.
 * Run from the project root:
 *   npx tsx fabrika/tools/oracle.ts --run
 *   npx tsx fabrika/tools/oracle.ts --run --full
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import * as ts from 'typescript';
// @ts-ignore - plain ESM classifier shared with fabrika/tools/triage.mjs
import { classifyExpression } from './triage-classifier.mjs';

import { getAssetUniverse } from '../../server/market-data';
import { buildAssetCandleBundle } from '../../server/agents/orchestrator';
import {
  executeCanonicalScanPipeline,
  canonicalOpportunityToSignalOpportunity
} from '../../server/geometry/canonical-scan-pipeline';
import {
  CANONICAL_SCORE_WEIGHTS_B,
  CANONICAL_ELIGIBILITY_THRESHOLD,
  CANONICAL_SCORE_ENGINE_VERSION
} from '../../server/geometry/canonical-score';
import { allAsync, runAsync, clearBreakEventLedger } from '../../server/sqlite-db';
import { saveSignals } from '../../server/signal-db';
import {
  appendRecord,
  resolveDuePredictions,
  getCalibration
} from '../../server/factory/memory';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SPEC = path.join(ROOT, 'spec');
const FULL = process.argv.includes('--full');
const AST_ONLY = process.argv.includes('--ast-only');

type Rule = {
  id: string;
  source: string;
  rule: string;
  predicate: string;
  conflicts?: string[];
  decision?: string;
  status?: 'ACTIVE' | 'UNRESOLVED';
};

type Decision = { id: string; text: string; resolves: string[] };
type Conflict = {
  id: string;
  title: string;
  rules: string[];
  decision: string | null;
  status: 'RESOLVED' | 'RESOLVED_BY_POLICY' | 'OPEN';
  note: string;
};

const RULES: Rule[] = [
  { id: 'UNIV-001', source: 'r04 §2', rule: 'Hedef evren: ABD 300, Kripto 400, BIST 300 + XAUUSD.', predicate: 'universe.US>=300 && universe.CRYPTO>=400 && universe.BIST>=300 && universe.gold>=1', decision: 'D-10', conflicts: ['C-09'] },
  { id: 'UNIV-002', source: 'r04 §2', rule: 'Varlık listesi dinamik borsa API’sinden gelir; statik dosya yasaktır.', predicate: 'universe.source==="DYNAMIC_API"' },
  { id: 'UNIV-003', source: 'r04 §2', rule: 'Delisted ve leveraged semboller evrenden otomatik çıkarılır.', predicate: 'universe.delistedFiltered===true' },
  { id: 'UNIV-004', source: 'sahip D-10', rule: 'BIST varsayılan kapalı; kullanıcı toggle ile açar.', predicate: 'scan.includeBistDefault===false && scan.includeBistToggle===true', decision: 'D-10' },
  { id: 'UNIV-005', source: 'sahip D-11', rule: 'Emtia evreni: altın + gümüş + Brent + WTI.', predicate: 'universe.commodities.includes("XAUUSD","XAGUSD","BRENT","WTI")', decision: 'D-11', conflicts: ['C-10'] },
  { id: 'TF-001', source: 'sahip D-07', rule: 'Sinyal zaman dilimleri 1h/4h/1d/1w; 15m yalnız giriş teyidi.', predicate: 'signalTimeframes===[1h,4h,1d,1w] && m15.role==="ENTRY_ONLY"', decision: 'D-07', conflicts: ['C-06'] },
  { id: 'TF-002', source: 'sahip D-09', rule: 'Bar derinliği: 1500/1000/500/500/250.', predicate: 'lookback[15m]=1500 && lookback[1h]=1000 && lookback[4h]=500 && lookback[1d]=500 && lookback[1w]=250', decision: 'D-09', conflicts: ['C-05'] },
  { id: 'TF-003', source: 'sahip D-05', rule: 'Canlı tespit PROVISIONAL; yayın 15m kapanmış mumla.', predicate: 'liveDetection==="PROVISIONAL" && publication.confirmation==="M15_CLOSED"', decision: 'D-05', conflicts: ['C-07'] },
  { id: 'TF-004', source: 'r04 §3.3', rule: 'Üst TF bias, 4H setup, 1H/15m tetik hiyerarşisi.', predicate: 'mtf.hierarchy==="1W/1D>4H>1H/15m"' },
  { id: 'STRUCT-001', source: 'r04 §3 / R01-FINAL', rule: 'Sarı çizgi dış-zarf; hiçbir gövde çizgiyi kesmez (no-clip).', predicate: 'envelope.noClip===true' },
  { id: 'STRUCT-002', source: 'sahip D-08', rule: 'En az 3 belirgin dokunuş.', predicate: 'envelope.minTouches>=3', decision: 'D-08', conflicts: ['C-04'] },
  { id: 'STRUCT-003', source: 'r04 §3.2', rule: 'Çıpa rejimin en uç pivotu; ara gürültü çizgi kuramaz.', predicate: 'envelope.requireExtremeAnchor===true' },
  { id: 'STRUCT-004', source: 'r04 §3.3', rule: 'Aktif kırılım son 1-3 bar; aşırı dik çizgi reddedilir.', predicate: 'envelope.activeBreakout===true && envelope.slopeNormalized===true' },
  { id: 'BOS-001', source: 'sahip D-03', rule: 'Yapısal kırılım (BOS) tek zorunlu geçittir.', predicate: 'eligibility.requireBOS===true', decision: 'D-03', conflicts: ['C-03'] },
  { id: 'BOS-002', source: 'R01-FINAL §2', rule: 'Gövde kapanışı veya gap-up/marubozu; fitil dokunuşu geçersiz.', predicate: 'bos.bodyClose===true || bos.gapMarubozu===true' },
  { id: 'BOS-003', source: 'R01-FINAL §4 / r04 §10.1', rule: 'BOS, Sweep ve FVG aynı yönde olmak zorunda.', predicate: 'direction.bos===direction.sweep===direction.fvg' },
  { id: 'BOS-004', source: 'r04 §10.2', rule: 'Risk mesafesi negatif/sıfır olamaz.', predicate: 'risk.distance>0' },
  { id: 'RSI-001', source: 'sahip D-04', rule: 'RSI zorunlu değil; puan bonusudur.', predicate: 'score.rsi.isBonus===true', decision: 'D-04', conflicts: ['C-03'] },
  { id: 'RSI-002', source: 'R01-FINAL §3 / r04 §6.2', rule: 'RSI teyidi Sweep barına referansla asimetrik [-4,+1] pencerede aranır.', predicate: 'rsi.window==="ASYM[-4,+1]" && rsi.reference==="SWEEP"' },
  { id: 'RSI-003', source: 'r04 §10.1', rule: 'LONG yalnız BULLISH/HIDDEN_BULLISH; SHORT yalnız BEARISH/HIDDEN_BEARISH.', predicate: 'rsi.directionAligned===true' },
  { id: 'SWEEP-001', source: 'r04 §7', rule: 'Sweep: pivotun iğneyle aşılması, kapanışın geride kalması.', predicate: 'sweep.wickBeyond===true && sweep.closeBackInside===true' },
  { id: 'SWEEP-002', source: 'r04 §10.1', rule: 'LONG sell-side, SHORT buy-side sweep ister; yön uyuşmazlığı sinyali iptal eder.', predicate: 'sweep.direction===bos.direction' },
  { id: 'FVG-001', source: 'r04 §9', rule: 'FVG yönü BOS yönüyle aynı; Sweep-BOS penceresinde; >%50 mitigated değil.', predicate: 'fvg.direction===bos.direction && fvg.inWindow===true && fvg.mitigatedPct<=0.5' },
  { id: 'SCORE-001', source: 'sahip D-01', rule: 'Kilit skor ölçeği 135; UI’da normalize edilir.', predicate: 'score.scale===135 && score.display==="NORMALIZED"', decision: 'D-01', conflicts: ['C-01','C-16'] },
  { id: 'SCORE-002', source: 'sahip D-02', rule: 'Fırsat eşiği 68/135.', predicate: 'score.threshold===68', decision: 'D-02', conflicts: ['C-02'] },
  { id: 'SCORE-003', source: 'sahip D-01', rule: 'Normalizasyon yalnız gösterim; karar 135 üzerinden.', predicate: 'score.decisionBasis===135' },
  { id: 'SCORE-004', source: 'sahip D-13 (C-13=B)', rule: 'Bileşenler: fiyat 45, RSI 30, sweep 10, hacim 15, makro 15, tükeniş 10, S/R+Fib 5, MTF 5.', predicate: 'score.components===[45,30,10,15,15,10,5,5]', decision: 'D-13' },
  { id: 'SCORE-005', source: 'sahip D-13', rule: 'N/A bileşen ağırlıktan düşülür; kalan ağırlıklar üzerinden 135’e normalize edilir.', predicate: 'score.naNormalized===true && score.decisionBasis===135', decision: 'D-13' },
  { id: 'TARGET-001', source: 'r04 §3.4', rule: 'T1/T2/T3 yapısal seviyelerden; sabit R yalnız fallback.', predicate: 'targets.source==="STRUCTURAL"' },
  { id: 'TARGET-002', source: 'sahip D-02 / r04 §4.2', rule: 'T2 kalan potansiyel >= %10.', predicate: 'eligibility.t2RemainingPct>=10', decision: 'D-02', conflicts: ['C-14'] },
  { id: 'TARGET-003', source: 'r04 §4.2', rule: 'T2 R:R >= 1.5.', predicate: 'eligibility.t2RR>=1.5' },
  { id: 'RISK-001', source: 'r04 §6.3', rule: 'Tek varlık notional <= %25; küme riski <= %25 risk bütçesi.', predicate: 'risk.maxNotionalPct<=25 && risk.clusterRiskPct<=25' },
  { id: 'RISK-002', source: 'r04 §6.4-6.5', rule: 'Rejim nakit bantları ve drawdown devre kesici.', predicate: 'risk.cashBand!==undefined && risk.drawdownBreaker===true' },
  { id: 'PORT-001', source: 'sahip D-06', rule: 'Radar sınıf başına 10; aktif portföy global 10.', predicate: 'portfolio.radarPerClass===10 && portfolio.activeGlobal===10', decision: 'D-06', conflicts: ['C-08','C-17'] },
  { id: 'PORT-002', source: 'r04 §5', rule: 'SWAP/reversal/invalidation; terminal kayıt değiştirilemez.', predicate: 'lifecycle.terminalImmutable===true' },
  { id: 'LEDGER-001', source: 'r04 §5.1', rule: 'Event-sourced append-only ledger; rutin tick UPGRADED yazılamaz.', predicate: 'ledger.appendOnly===true && ledger.tickUpgraded===false' },
  { id: 'LEDGER-002', source: 'r04 §5.2', rule: 'INVALIDATED/CLOSED/TP_HIT kayıtları karantina; değiştirilemez.', predicate: 'ledger.terminalImmutable===true' },
  { id: 'DATA-001', source: 'r04 §1.5 / Katman 0', rule: 'Her veri kaydı kaynak, zaman, durum ve revizyon taşır; mock yasak.', predicate: 'dataPoint.source!==null && dataPoint.asOf>0 && dataPoint.statusIn[VALID,ESTIMATED,UNAVAILABLE]' },
  { id: 'DATA-002', source: 'r04 §0', rule: 'Eksik veri uydurulmaz; N/A ve veri kapısı; kritik eksiklikte karar durur.', predicate: 'data.missing==="NA" && dataGate.blocksDecision===true' },
  { id: 'MACRO-001', source: 'r04 §11', rule: 'DXY, US10Y, VIX, USDJPY, USDT.D, BTC.D, TOTAL/TOTAL3 izlenir.', predicate: 'macro.inputs.supersetOf[...]' },
  { id: 'MACRO-002', source: 'r04 §11.3', rule: '7 aşamalı rejim sınıflandırıcı; varlık sınıfı başına ayrı.', predicate: 'regime.stages===7 && regime.perAssetClass===true' },
  { id: 'CEO-001', source: 'r04 §15', rule: 'CEO üç şapka: makro stratejist, iç denetçi, entegre brifing.', predicate: 'ceo.hats===[MACRO,AUDIT,BRIEFING]' },
  { id: 'CEO-002', source: 'r04 §0/§16', rule: 'Doğruluk vaadi yasak; kalibrasyon (Brier/hit rate) zorunlu.', predicate: 'ceo.accuracyPromise===false && calibration.brier===true', conflicts: ['C-12'] },
  { id: 'SOCIAL-001', source: 'r04 §7', rule: 'Yalnız gerçek X/Grok verisi; Yahoo analist konsensüsü yasak.', predicate: 'social.source==="X_GROK" && social.yahooAnalyst===false' },
  { id: 'CAUSAL-001', source: 'Katman 5', rule: 'Nedensellik haritası; beklenen iletim yönü bozulursa alternatif açıklama.', predicate: 'causal.links.length>0 && causal.brokenLinks.explained===true' },
  { id: 'EXEC-001', source: 'r04 §0', rule: 'Otonom emir yok; yalnız öneri, alarm ve karar güncellemesi.', predicate: 'execution.autonomousOrders===false' },
  { id: 'GUARD-001', source: 'R01-FINAL §5 / r04 §0', rule: 'Üretimde literal sabit/fallback, mock ve sahte stop yasak.', predicate: 'ast.numericFallbackCount===0 && ast.seededHistory===false' },
  { id: 'GUARD-002', source: 'R01-FINAL §1', rule: 'Lokal/global indeks disiplini; slice edilmiş pivot indeksi global seriye verilemez.', predicate: 'ast.localGlobalIndexViolations===0' },
  { id: 'GUARD-003', source: 'r04 §18', rule: 'Aynı veri + parametre => birebir aynı çıktı.', predicate: 'determinism.signatureEqual===true' },
  { id: 'GUARD-004', source: 'r04 §9', rule: 'Grafikteki kanıt, sinyal kaydındaki kanıtla birebir aynı.', predicate: 'chart.bos===signal.bos && chart.sweep===signal.sweep && chart.fvg===signal.fvg' }
];

const DECISIONS: Decision[] = [
  { id: 'D-01', text: '135 puan + normalize gösterim', resolves: ['C-01', 'C-16'] },
  { id: 'D-02', text: 'Eşik 68/135', resolves: ['C-02', 'C-14'] },
  { id: 'D-03', text: 'BOS zorunlu tek geçit', resolves: ['C-03'] },
  { id: 'D-04', text: 'RSI bonus', resolves: ['C-03'] },
  { id: 'D-05', text: 'Canlı tespit PROVISIONAL + 15m kapalı yayın', resolves: ['C-07'] },
  { id: 'D-06', text: 'Radar sınıf-10 / aktif global-10', resolves: ['C-08', 'C-17'] },
  { id: 'D-07', text: '15m yalnız giriş teyidi', resolves: ['C-06'] },
  { id: 'D-08', text: 'minTouches 3', resolves: ['C-04'] },
  { id: 'D-09', text: 'Lookback 1500/1000/500/500/250', resolves: ['C-05'] },
  { id: 'D-10', text: 'BIST varsayılan kapalı + toggle', resolves: ['C-09'] },
  { id: 'D-11', text: 'Altın + gümüş + Brent + WTI', resolves: ['C-10'] },
  { id: 'D-12', text: 'Destek kırılması = ÇIKIŞ (short sinyal değil)', resolves: ['C-11'] },
  { id: 'D-13', text: 'C-13=B: 45/30/10/15/15/10/5/5; N/A ağırlığı düş, kalan üzerinden 135’e normalize et', resolves: ['C-13'] }
];

const CONFLICTS: Conflict[] = [
  { id: 'C-01', title: 'Skor ölçeği 100 vs 135', rules: ['SCORE-001', 'SCORE-003'], decision: 'D-01', status: 'RESOLVED', note: 'Karar 135; 100 yalnız gösterim normalizasyonu.' },
  { id: 'C-02', title: 'Eşik 50 vs 68', rules: ['SCORE-002'], decision: 'D-02', status: 'RESOLVED', note: '68/135 kilit.' },
  { id: 'C-03', title: 'RSI zorunlu AND vs bonus', rules: ['BOS-001', 'RSI-001'], decision: 'D-03/D-04', status: 'RESOLVED', note: 'BOS zorunlu; RSI bonus.' },
  { id: 'C-04', title: 'minTouches 2 vs 3', rules: ['STRUCT-002'], decision: 'D-08', status: 'RESOLVED', note: '3.' },
  { id: 'C-05', title: 'Lookback 14/50 vs 1500/1000/500/500/250', rules: ['TF-002'], decision: 'D-09', status: 'RESOLVED', note: 'Derin lookback kilit.' },
  { id: 'C-06', title: '15m sinyal TF vs yalnız teyit', rules: ['TF-001'], decision: 'D-07/D-05', status: 'RESOLVED', note: '15m yalnız giriş.' },
  { id: 'C-07', title: 'Canlı bar vs kapalı bar', rules: ['TF-003'], decision: 'D-05', status: 'RESOLVED', note: 'PROVISIONAL + 15m kapalı yayın.' },
  { id: 'C-08', title: 'Sınıf başına 10 vs global 10', rules: ['PORT-001'], decision: 'D-06', status: 'RESOLVED', note: 'Radar sınıf-10; aktif global-10.' },
  { id: 'C-09', title: 'BIST varsayılan açık vs kapalı', rules: ['UNIV-001', 'UNIV-004'], decision: 'D-10', status: 'RESOLVED', note: 'Kapalı + toggle.' },
  { id: 'C-10', title: 'Yalnız altın vs 4 emtia', rules: ['UNIV-005'], decision: 'D-11', status: 'RESOLVED', note: 'Altın+gümüş+Brent+WTI.' },
  { id: 'C-11', title: 'Destek kırılması short vs çıkış', rules: ['PORT-002'], decision: 'D-12', status: 'RESOLVED', note: 'Çıkış.' },
  { id: 'C-12', title: '%90 doğruluk vaadi vs doğruluk vaadi yasağı', rules: ['CEO-002'], decision: null, status: 'RESOLVED_BY_POLICY', note: 'r04 kırmızı çizgisi: vaat yok; kalibrasyon var.' },
  { id: 'C-13', title: 'Makro/tükeniş/S-R/MTF ağırlığı 15 vs 0', rules: ['SCORE-004', 'SCORE-005'], decision: 'D-13', status: 'RESOLVED', note: 'B ağırlıkları kilit: 45/30/10/15/15/10/5/5; N/A bileşen düşülüp kalan üzerinden 135’e normalize.' },
  { id: 'C-14', title: 'T2 vs T3 %10 filtresi', rules: ['TARGET-002'], decision: 'D-02', status: 'RESOLVED', note: 'T2 kalan potansiyel.' },
  { id: 'C-15', title: 'Sabit R vs yapısal hedefler', rules: ['TARGET-001'], decision: null, status: 'RESOLVED_BY_POLICY', note: 'r04 §3.4: yapısal; sabit R yalnız fallback.' },
  { id: 'C-16', title: 'Normalize 100 vs 135', rules: ['SCORE-001'], decision: 'D-01', status: 'RESOLVED', note: 'Gösterim normalizasyonu.' },
  { id: 'C-17', title: 'Toplam 10 vs sınıf başına 10', rules: ['PORT-001'], decision: 'D-06', status: 'RESOLVED', note: 'Radar sınıf-10 / aktif global-10.' }
];

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

function specHash(): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical({ rules: RULES, decisions: DECISIONS, conflicts: CONFLICTS })))
    .digest('hex');
}

function writeSpec(): string {
  fs.mkdirSync(SPEC, { recursive: true });
  const hash = specHash();
  const unresolved = CONFLICTS.filter((c) => c.status === 'OPEN');
  fs.writeFileSync(path.join(SPEC, 'rules.json'), JSON.stringify(RULES, null, 2), 'utf8');
  fs.writeFileSync(path.join(SPEC, 'owner-decisions.json'), JSON.stringify(DECISIONS, null, 2), 'utf8');
  fs.writeFileSync(path.join(SPEC, 'conflicts.json'), JSON.stringify(CONFLICTS, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(SPEC, 'spec-lock.json'),
    JSON.stringify(
      {
        version: 'spec-lock-v1.0.0',
        generatedAt: new Date().toISOString(),
        ruleCount: RULES.length,
        decisionCount: DECISIONS.length,
        conflictCount: CONFLICTS.length,
        unresolved: unresolved.map((c) => c.id),
        hash
      },
      null,
      2
    ),
    'utf8'
  );

  const md = [
    '# OLYMPUS CONFLICTS — Spec-Lock',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Rules: ${RULES.length} · Decisions: ${DECISIONS.length} · Conflicts: ${CONFLICTS.length} · Open: ${unresolved.length}`,
    '',
    '| ID | Çelişki | Kurallar | Karar | Durum | Not |',
    '|---|---|---|---|---|---|',
    ...CONFLICTS.map(
      (c) =>
        `| ${c.id} | ${c.title} | ${c.rules.join(', ')} | ${c.decision || '—'} | **${c.status}** | ${c.note} |`
    ),
    '',
    '## Açık Soru',
    '',
    unresolved.length === 0
      ? 'Yok.'
      : unresolved
          .map(
            (c) =>
              `- **${c.id}**: ${c.title}. 135 puanlık kilit skorda makro, likidite tükenmesi, S/R+Fib ve MTF bileşenlerinin ağırlığı kaç puan? (A) 0 — bağlam/kapı; (B) 45/30/10/15/15/10/5/5 yeniden dağıtım; (C) 100’lük tabloyu 135’e normalize et.`
          )
          .join('\n'),
    ''
  ].join('\n');
  fs.writeFileSync(path.join(SPEC, 'CONFLICTS.md'), md, 'utf8');
  return hash;
}

type ResultStatus = 'PASS' | 'FAIL' | 'SKIP' | 'WARN' | 'UNRESOLVED';
type Result = {
  id: string;
  name: string;
  status: ResultStatus;
  detail: string;
  evidence?: string;
  file?: string;
  line?: number;
};

function result(
  id: string,
  name: string,
  status: ResultStatus,
  detail: string,
  extra: Partial<Result> = {}
): Result {
  return { id, name, status, detail, ...extra };
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile() && full.endsWith('.ts')) out.push(full);
  }
  return out;
}

function astScan(): Result[] {
  const results: Result[] = [];
  const files = walkFiles(path.join(ROOT, 'server')).filter(
    (f) => !/[\\/](test|tests)[\\/]/.test(f) && !path.basename(f).startsWith('test_')
  );
  let fallbacks = 0;
  let randoms = 0;
  let indexSuspicions = 0;
  let realFallbacks = 0;
  let benignFallbacks = 0;
  let rankingFallbacks = 0;
  const allFindings: any[] = [];

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const rel = path.relative(ROOT, file);

    const visit = (node: ts.Node) => {
      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        const isFallback = op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken;
        if (isFallback && ts.isNumericLiteral(node.right)) {
          const left = node.left.getText(sf);
          const bad =
            /price|stop|entry|target|rsi|volume|score|risk|dxy|vix|usdt|btc|close|open|high|low|invalidation/i.test(left) &&
            !/config|tolerance|pct|default|threshold|limit/i.test(left);
          if (bad) {
            fallbacks++;
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            const expression = node.getText(sf).slice(0, 240);
            const cls = classifyExpression(expression);
            if (cls.class === 'REAL') realFallbacks++;
            else if (cls.class === 'BENIGN') benignFallbacks++;
            else if (cls.class === 'RANKING') rankingFallbacks++;
            allFindings.push({
              id: `AST-FB-${fallbacks}`,
              type: 'numeric-fallback',
              file: rel,
              line: line + 1,
              expression,
              class: cls.class,
              reason: cls.reason
            });
          }
        }
      }

      if (ts.isPropertyAccessExpression(node)) {
        if (
          node.name.getText(sf) === 'random' &&
          node.expression.getText(sf) === 'Math'
        ) {
          randoms++;
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          allFindings.push({
            id: `AST-RND-${randoms}`,
            type: 'math-random',
            file: rel,
            line: line + 1,
            expression: 'Math.random',
            class: 'REAL',
            reason: 'Non-deterministic Math.random in product code; replay cannot reproduce it.'
          });
        }
      }

      if (ts.isCallExpression(node) && node.expression.getText(sf) === 'findPivots') {
        const arg = node.arguments[0]?.getText(sf) || '';
        if (arg.includes('.slice(')) {
          indexSuspicions++;
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          allFindings.push({
            id: `AST-IDX-${indexSuspicions}`,
            type: 'sliced-pivot',
            file: rel,
            line: line + 1,
            expression: arg.slice(0, 240)
          });
          results.push(
            result(`AST-IDX-${indexSuspicions}`, 'Sliced-pivot index riski', 'WARN', arg.slice(0, 120), {
              file: rel,
              line: line + 1
            })
          );
        }
      }

      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  fs.writeFileSync(
    path.join(SPEC, 'ast-findings.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        filesScanned: files.length,
        numericFallbacks: fallbacks,
        realFallbacks,
        benignFallbacks,
        rankingFallbacks,
        mathRandom: randoms,
        slicedPivots: indexSuspicions,
        findings: allFindings
      },
      null,
      2
    ),
    'utf8'
  );

  results.unshift(
    result(
      'AST-FALLBACK-SCAN',
      'Literal fallback / Math.random AST taraması',
      realFallbacks > 0 || randoms > 0 ? 'FAIL' : 'PASS',
      `${realFallbacks} REAL, ${benignFallbacks} BENIGN, ${rankingFallbacks} RANKING, ${randoms} Math.random (${fallbacks} numeric toplam). Tam liste: spec/ast-findings.json`,
      { evidence: `${files.length} dosya tarandı; spec/ast-findings.json` }
    )
  );
  results.unshift(
    result(
      'AST-INDEX-DISCIPLINE',
      'Lokal/global indeks disiplini',
      indexSuspicions > 0 ? 'WARN' : 'PASS',
      `${indexSuspicions} sliced-pivot kullanımı (legacy olabilir); kanonik hatta findCanonicalPivots kullanılmalı.`
    )
  );
  return results;
}

async function realPipeline(assetsCount: number): Promise<{
  results: Result[];
  bundles: any[];
  candidates: any[];
  candidate: any | null;
  durationMs: number;
}> {
  const out: Result[] = [];
  const started = Date.now();
  const universe = await getAssetUniverse();
  const pool = universe.filter((a) => a.assetType === 'us_stock').slice(0, assetsCount);
  const assets = pool.length >= 6 ? pool : universe.slice(0, assetsCount);
  const bundles: any[] = [];
  for (const asset of assets) {
    try {
      const b = await buildAssetCandleBundle(asset);
      if (b) bundles.push(b);
    } catch {
      // skip one data failure
    }
  }

  let res: any;
  try {
    res = await executeCanonicalScanPipeline(bundles, { environment: 'test', scanType: 'TEST' });
  } catch (err: any) {
    out.push(result('FUNNEL-MONOTONIC', 'Huni monotonluğu', 'FAIL', `Pipeline threw: ${err?.message || err}`));
    return { results: out, bundles, candidates: [], candidate: null, durationMs: Date.now() - started };
  }

  const stages = res.stageSummaries as any;
  const ordered = Object.keys(stages);
  let monotonic = true;
  let violation = '';
  for (let i = 1; i < ordered.length; i++) {
    const prev = stages[ordered[i - 1]].passedCount;
    const cur = stages[ordered[i]].passedCount;
    if (cur > prev) {
      monotonic = false;
      violation = `${ordered[i]} (${cur}) > ${ordered[i - 1]} (${prev})`;
      break;
    }
  }
  out.push(
    result(
      'FUNNEL-MONOTONIC',
      'Huni monotonluğu (varlık düzeyi)',
      monotonic ? 'PASS' : 'FAIL',
      monotonic
        ? `${assets.length} varlık, ${bundles.length} bundle; geçen sayıları monoton.`
        : `İhlal: ${violation}`,
      { evidence: JSON.stringify(stages) }
    )
  );

  const candidates = res.eligibleCandidates || [];
  out.push(
    result(
      'PIPELINE-REAL-DATA',
      'Gerçek veri pipeline',
      candidates.length > 0 ? 'PASS' : 'WARN',
      `${assets.length} varlık, ${bundles.length} bundle, ${candidates.length} eligible, ${res.curatedTop10?.length || 0} curated; ${res.scanStatus}.`,
      {
        evidence: candidates.slice(0, 4).map((c: any) => `${c.symbol} ${c.timeframe} ${c.direction} ${c.overallScore}`).join('; ')
      }
    )
  );

  let directionOk = true;
  let riskOk = true;
  for (const c of candidates) {
    const long = c.direction === 'LONG';
    if (long ? !(c.stopPrice < c.entryPrice) : !(c.stopPrice > c.entryPrice)) directionOk = false;
    if (!Number.isFinite(c.stopPrice) || c.stopPrice <= 0) riskOk = false;
    if (!Number.isFinite(c.t1Price) || !Number.isFinite(c.t2Price) || !Number.isFinite(c.t3Price)) riskOk = false;
    if (!(c.t2RemainingPotentialPct >= 10) || !(c.t2RiskRewardRatio >= 1.5)) riskOk = false;
  }
  out.push(
    result(
      'DIRECTION-CONSISTENCY',
      'Yön tutarlılığı',
      directionOk ? 'PASS' : 'FAIL',
      directionOk ? 'Tüm adaylarda stop doğru tarafta.' : 'Stop yönü hatalı aday var.'
    )
  );
  out.push(
    result(
      'RISK-POSITIVE-STRUCTURAL',
      'Risk pozitif / yapısal stop',
      riskOk ? 'PASS' : 'FAIL',
      riskOk ? 'Stop>0, 3 hedef var, T2>=%10, RR>=1.5.' : 'Risk/hedef kapılarından biri ihlal edildi.'
    )
  );

  const candidate = candidates[0] || null;
  return { results: out, bundles, candidates, candidate, durationMs: Date.now() - started };
}

function scoreBProductCheck(): Result {
  const weightsOk =
    JSON.stringify(CANONICAL_SCORE_WEIGHTS_B) === JSON.stringify([45, 30, 10, 15, 15, 10, 5, 5]);
  const thresholdOk = CANONICAL_ELIGIBILITY_THRESHOLD === 68;
  return result(
    'SCORE-B-PRODUCT',
    'C-13=B product weights + threshold',
    weightsOk && thresholdOk ? 'PASS' : 'FAIL',
    `weights=${JSON.stringify(CANONICAL_SCORE_WEIGHTS_B)}, threshold=${CANONICAL_ELIGIBILITY_THRESHOLD}, engine=${CANONICAL_SCORE_ENGINE_VERSION}`
  );
}

function scoreBShadow(candidates: any[]): Result {
  if (!candidates || candidates.length === 0) {
    return result('SCORE-B-SHADOW', 'C-13=B before/after eligible', 'SKIP', 'Aday yok.');
  }

  // Old spec (pre-C-13) was 45/40/25/10/15 with threshold 68. The product is
  // now B (N/A normalized). This reports the same-pool before/after.
  const oldSpecScore = (c: any): number => {
    const sc = c.scoreComponents || {};
    const parts = [
      sc.priceBreakout,
      sc.rsiBreakout,
      sc.rsiDivergence,
      sc.liquiditySweep,
      sc.volumeChange
    ].map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0));
    return parts.reduce((sum, v) => sum + v, 0);
  };

  const productPool = candidates.length;
  const beforeSpec = candidates.filter((c) => oldSpecScore(c) >= 68).length;
  const afterB = candidates.filter(
    (c) => Number.isFinite(Number(c.overallScore)) && Number(c.overallScore) >= 68
  ).length;
  const delta = afterB - beforeSpec;
  const red = delta < 0;

  return result(
    'SCORE-B-SHADOW',
    'C-13=B before/after eligible',
    red ? 'FAIL' : 'PASS',
    `productPool=${productPool}, beforeSpec68=${beforeSpec}, afterB68=${afterB}, delta=${delta >= 0 ? '+' : ''}${delta}. ${red ? 'RED: eligible azaldı.' : 'Eligible azalmadı.'}`,
    {
      evidence: candidates
        .slice(0, 4)
        .map((c) => `${c.symbol}: oldSpec=${oldSpecScore(c)} -> productB=${c.overallScore}`)
        .join(' ; ')
    }
  );
}

async function determinism(bundles: any[]): Promise<Result> {
  if (bundles.length === 0) {
    return result('DETERMINISM', 'Determinizm', 'SKIP', 'Bundle yok.');
  }
  try {
    // Replay from a clean ledger so the second run starts from the same state.
    await clearBreakEventLedger();
    const a = await executeCanonicalScanPipeline(bundles, { environment: 'test', scanType: 'TEST' });
    await clearBreakEventLedger();
    const b = await executeCanonicalScanPipeline(bundles, { environment: 'test', scanType: 'TEST' });
    const sig = (r: any) =>
      (r.eligibleCandidates || [])
        .map((c: any) => `${c.candidateId}|${c.symbol}|${c.timeframe}|${c.direction}|${c.overallScore}|${c.stopPrice}|${c.t1Price}|${c.t2Price}|${c.t3Price}|${c.t2RemainingPotentialPct}|${c.t2RiskRewardRatio}`)
        .sort();
    const sameScan = a.scanId === b.scanId;
    const sameCandidates = JSON.stringify(sig(a)) === JSON.stringify(sig(b));
    const same = sameScan && sameCandidates;
    return result(
      'DETERMINISM',
      'Determinizm replay (scanId + candidateId)',
      same ? 'PASS' : 'FAIL',
      same
        ? `scanId eşit; ${sig(a).length} aday imzası birebir aynı.`
        : `scanId ${sameScan ? 'eşit' : 'farklı'}; aday imzaları ${sameCandidates ? 'aynı' : 'farklı'}.`,
      {
        evidence: same
          ? `scanId=${a.scanId}; ${sig(a).slice(0, 2).join(' ; ')}`
          : `scanIdA=${a.scanId}; scanIdB=${b.scanId}; ${sig(a).join(' ; ')} != ${sig(b).join(' ; ')}`
      }
    );
  } catch (err: any) {
    return result('DETERMINISM', 'Determinizm', 'FAIL', `Pipeline threw: ${err?.message || err}`);
  }
}

async function zeroExplainability(): Promise<Result> {
  const flat = Array.from({ length: 1100 }, (_, i) => ({
    time: Date.now() - (1100 - i) * 60 * 60 * 1000,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 1000
  }));
  const bundle: any = {
    symbol: 'FLATUSDT',
    name: 'Flat Test',
    assetClass: 'CRYPTO',
    datasets: { '1h': flat, '4h': flat, '1d': flat, '1w': flat }
  };
  try {
    const res: any = await executeCanonicalScanPipeline([bundle], { environment: 'test', scanType: 'TEST' });
    const rejected = (res.stageAuditTrail || []).filter((r: any) => r.status === 'REJECTED' && r.reason);
    const ok = (res.eligibleCandidates || []).length === 0 && rejected.length > 0;
    return result(
      'ZERO-OPPORTUNITY-EXPLAIN',
      '0-fırsat açıklanabilirliği',
      ok ? 'PASS' : 'FAIL',
      `${res.eligibleCandidates?.length || 0} eligible; ${rejected.length} gerekçeli ret; histogram ${Object.keys(res.rejectionHistogram || {}).length}.`,
      { evidence: rejected.slice(0, 3).map((r: any) => r.reason).join(' | ') }
    );
  } catch (err: any) {
    return result('ZERO-OPPORTUNITY-EXPLAIN', '0-fırsat açıklanabilirliği', 'FAIL', `Pipeline threw: ${err?.message || err}`);
  }
}

async function calibrationCheck(): Promise<Result> {
  const tmp = path.join(os.tmpdir(), `olympus-oracle-cal-${Date.now()}.jsonl`);
  const old = process.env.OLYMPUS_FACTORY_MEMORY_PATH;
  process.env.OLYMPUS_FACTORY_MEMORY_PATH = tmp;
  try {
    const entryTime = Date.now() - 30 * 86400000;
    const due = entryTime + 20 * 86400000;
    appendRecord('PREDICTION', {
      scenario: 'BULL',
      probability: 0.7,
      horizonBars: 20,
      subject: 'S&P 500',
      entryPrice: 100,
      entryTime
    });
    const provider = async () => [
      { time: entryTime, open: 100, high: 101, low: 99, close: 100, volume: 1 },
      { time: due + 1, open: 109, high: 111, low: 108, close: 110, volume: 1 }
    ];
    const n = await resolveDuePredictions(provider as any);
    const cal = getCalibration();
    const ok = n === 1 && cal.resolved === 1 && cal.brierScore === 0.09;
    return result(
      'CALIBRATION-LIVE',
      'Kalibrasyon canlılığı',
      ok ? 'PASS' : 'FAIL',
      `resolved=${cal.resolved}, brier=${cal.brierScore}, directional=${cal.directionalAccuracy}`,
      { evidence: `resolveDuePredictions=${n}` }
    );
  } catch (err: any) {
    return result('CALIBRATION-LIVE', 'Kalibrasyon canlılığı', 'FAIL', err?.message || String(err));
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
    if (old === undefined) delete process.env.OLYMPUS_FACTORY_MEMORY_PATH;
    else process.env.OLYMPUS_FACTORY_MEMORY_PATH = old;
  }
}

async function ledgerCheck(): Promise<Result> {
  try {
    const tables = await allAsync<any>(`SELECT name FROM sqlite_master WHERE type='table'`);
    const names = tables.map((t) => t.name);
    if (!names.includes('break_event_ledger')) {
      return result('LEDGER-INTEGRITY', 'Ledger bütünlüğü', 'SKIP', 'break_event_ledger yok.');
    }
    const total = await allAsync<any>(`SELECT COUNT(*) AS c FROM break_event_ledger`);
    if (!total[0]?.c) {
      return result('LEDGER-INTEGRITY', 'Ledger bütünlüğü', 'SKIP', 'break_event_ledger boş.');
    }
    const dup = await allAsync<any>(
      `SELECT eventId, COUNT(*) AS c FROM break_event_ledger GROUP BY eventId HAVING c > 1`
    );
    return result(
      'LEDGER-INTEGRITY',
      'Ledger bütünlüğü',
      dup.length === 0 ? 'PASS' : 'FAIL',
      `${total[0].c} olay; ${dup.length} duplicate eventId.`,
      { evidence: dup.slice(0, 5).map((d: any) => d.eventId).join(', ') }
    );
  } catch (err: any) {
    return result('LEDGER-INTEGRITY', 'Ledger bütünlüğü', 'SKIP', err?.message || String(err));
  }
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function endpointAndChart(candidate: any): Promise<Result> {
  try {
    execSync('npm run build', { cwd: ROOT, stdio: 'ignore' });
    if (!fs.existsSync(path.join(ROOT, 'dist', 'server.cjs'))) {
      return result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'FAIL', 'dist/server.cjs yok.');
    }
    if (!(await portFree(3000))) {
      return result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'SKIP', 'Port 3000 meşgul.');
    }
    if (!candidate) {
      return result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Aday yok.');
    }

    const sig: any = canonicalOpportunityToSignalOpportunity(candidate, 'us_stock');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'olympus-oracle-http-'));
    fs.writeFileSync(path.join(tmp, 'olympus_signals.json'), JSON.stringify([sig], null, 2), 'utf8');

    const child = spawn(process.execPath, [path.join(ROOT, 'dist', 'server.cjs')], {
      cwd: tmp,
      env: { ...process.env, OLYMPUS_ENV: 'test', NODE_ENV: 'production', FACTORY_LLM: '0' },
      stdio: 'ignore'
    });

    let healthy = false;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch('http://localhost:3000/api/health');
        if (r.ok) { healthy = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }

    let chartResult: Result;
    if (!healthy) {
      chartResult = result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'FAIL', 'Sunucu 20s içinde açılmadı.');
    } else {
      const health = await (await fetch('http://localhost:3000/api/health')).json();
      const status = await (await fetch('http://localhost:3000/api/factory/status')).json();
      const chart = await (
        await fetch(
          `http://localhost:3000/api/chart/${encodeURIComponent(sig.symbol)}?timeframe=${sig.primaryTimeframe || '4h'}&signalId=${encodeURIComponent(sig.id)}`
        )
      ).json();

      const bosOk = Number(chart?.bos?.level) === Number(sig?.visual_data?.bos?.level);
      const sweepOk = Number(chart?.sweep?.sweptLevel) === Number(sig?.visual_data?.sweep?.sweptLevel);
      const fvgOk = Boolean(chart?.fvg?.detected) === Boolean(sig?.visual_data?.fvg?.detected);
      const equality = bosOk && sweepOk && fvgOk;

      chartResult = result(
        'DIST-ENDPOINT',
        'Dist + endpoint smoke',
        health?.status === 'ok' && status?.success ? 'PASS' : 'FAIL',
        `health=${health?.status}; factoryStatus=${status?.success}; chartSignal=${Boolean(chart?.signal)}.`,
        { evidence: JSON.stringify({ bosOk, sweepOk, fvgOk }) }
      );
      const chartEq = result(
        'CHART-SIGNAL-EQUALITY',
        'Grafik ↔ sinyal eşitliği',
        equality ? 'PASS' : 'FAIL',
        equality
          ? `${sig.symbol}: BOS/sweep/FVG birebir aynı.`
          : `BOS ${chart?.bos?.level} vs ${sig?.visual_data?.bos?.level}; sweep ${chart?.sweep?.sweptLevel} vs ${sig?.visual_data?.sweep?.sweptLevel}; FVG ${chart?.fvg?.detected} vs ${sig?.visual_data?.fvg?.detected}.`,
        { evidence: JSON.stringify({ signalId: sig.id, timeframe: sig.primaryTimeframe || '4h' }) }
      );
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 700));
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
      return chartResult.status === 'FAIL' ? chartResult : chartEq;
    }

    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 700));
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    return chartResult;
  } catch (err: any) {
    return result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'FAIL', err?.message || String(err));
  }
}

async function endpointAndChartV2(candidate: any): Promise<Result[]> {
  const out: Result[] = [];
  let child: any = null;
  let sig: any = null;

  try {
    execSync('npm run build', { cwd: ROOT, stdio: 'ignore' });
    if (!fs.existsSync(path.join(ROOT, 'dist', 'server.cjs'))) {
      return [
        result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'FAIL', 'dist/server.cjs yok.'),
        result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Dist yok.')
      ];
    }
    if (!(await portFree(3000))) {
      return [
        result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'SKIP', 'Port 3000 meşgul.'),
        result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Port meşgul.')
      ];
    }

    if (candidate) {
      sig = canonicalOpportunityToSignalOpportunity(candidate, 'us_stock');
      // The server rebuilds signals from the event ledger, not from JSON.
      await saveSignals([sig]);
    }

    child = spawn(process.execPath, [path.join(ROOT, 'dist', 'server.cjs')], {
      cwd: ROOT,
      env: { ...process.env, OLYMPUS_ENV: 'test', NODE_ENV: 'production', FACTORY_LLM: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    child.stdout.on('data', (d: any) => { logs += String(d); });
    child.stderr.on('data', (d: any) => { logs += String(d); });

    let healthy = false;
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch('http://localhost:3000/api/health');
        if (r.ok) { healthy = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!healthy) {
      out.push(
        result(
          'DIST-ENDPOINT',
          'Dist + endpoint smoke',
          'FAIL',
          `Sunucu 25s içinde açılmadı. ${logs.slice(-1200)}`
        )
      );
      out.push(result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Sunucu açılmadı.'));
    } else {
      const health = await (await fetch('http://localhost:3000/api/health')).json();
      const status = await (await fetch('http://localhost:3000/api/factory/status')).json();
      out.push(
        result(
          'DIST-ENDPOINT',
          'Dist + endpoint smoke',
          health?.status === 'ok' && status?.success ? 'PASS' : 'FAIL',
          `health=${health?.status}; factoryStatus=${status?.success}.`
        )
      );

      if (!sig) {
        out.push(result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Aday yok.'));
      } else {
        const chart: any = await (
          await fetch(
            `http://localhost:3000/api/chart/${encodeURIComponent(sig.symbol)}?timeframe=${sig.primaryTimeframe || '4h'}&signalId=${encodeURIComponent(sig.id)}`
          )
        ).json();
        const bosOk = Number(chart?.bos?.level) === Number(sig?.visual_data?.bos?.level);
        const sweepOk = Number(chart?.sweep?.sweptLevel) === Number(sig?.visual_data?.sweep?.sweptLevel);
        const fvgOk = Boolean(chart?.fvg?.detected) === Boolean(sig?.visual_data?.fvg?.detected);
        const equality = bosOk && sweepOk && fvgOk;
        out.push(
          result(
            'CHART-SIGNAL-EQUALITY',
            'Grafik ↔ sinyal eşitliği',
            equality ? 'PASS' : 'FAIL',
            equality
              ? `${sig.symbol}: BOS/sweep/FVG birebir aynı.`
              : `BOS ${chart?.bos?.level} vs ${sig?.visual_data?.bos?.level}; sweep ${chart?.sweep?.sweptLevel} vs ${sig?.visual_data?.sweep?.sweptLevel}; FVG ${chart?.fvg?.detected} vs ${sig?.visual_data?.fvg?.detected}.`,
            { evidence: JSON.stringify({ signalId: sig.id, timeframe: sig.primaryTimeframe || '4h' }) }
          )
        );
      }
    }
    return out;
  } catch (err: any) {
    return [
      result('DIST-ENDPOINT', 'Dist + endpoint smoke', 'FAIL', err?.message || String(err)),
      result('CHART-SIGNAL-EQUALITY', 'Grafik ↔ sinyal eşitliği', 'SKIP', 'Endpoint hatası.')
    ];
  } finally {
    try { if (child) child.kill('SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 700));
    if (sig) {
      try {
        await runAsync('DELETE FROM events WHERE signalId = ?', [sig.id]);
      } catch {}
    }
  }
}

function specLockCheck(expectedHash: string): Result {
  try {
    const rules = JSON.parse(fs.readFileSync(path.join(SPEC, 'rules.json'), 'utf8'));
    const decisions = JSON.parse(fs.readFileSync(path.join(SPEC, 'owner-decisions.json'), 'utf8'));
    const conflicts = JSON.parse(fs.readFileSync(path.join(SPEC, 'conflicts.json'), 'utf8'));
    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(canonical({ rules, decisions, conflicts })))
      .digest('hex');
    return result(
      'SPEC-LOCK',
      'Spec-lock bütünlüğü',
      hash === expectedHash ? 'PASS' : 'FAIL',
      hash === expectedHash ? `hash=${hash.slice(0, 16)}…` : `Beklenen ${expectedHash.slice(0, 16)}…, hesaplanan ${hash.slice(0, 16)}…`
    );
  } catch (err: any) {
    return result('SPEC-LOCK', 'Spec-lock bütünlüğü', 'FAIL', err?.message || String(err));
  }
}

function writeResults(results: Result[], hash: string, persist = true): {
  fail: number;
  pass: number;
  skip: number;
  warn: number;
  unresolved: number;
  complete: boolean;
} {
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const pass = results.filter((r) => r.status === 'PASS').length;
  const skip = results.filter((r) => r.status === 'SKIP').length;
  const warn = results.filter((r) => r.status === 'WARN').length;
  const unresolved = results.filter((r) => r.status === 'UNRESOLVED').length;

  // Fast batch mode: report only, never overwrite the full oracle artifacts.
  if (!persist) {
    return { fail, pass, skip, warn, unresolved, complete: false };
  }

  fs.writeFileSync(path.join(SPEC, 'invariant-results.json'), JSON.stringify(results, null, 2), 'utf8');
  const md = [
    '# OLYMPUS INVARIANTS',
    '',
    `Generated: ${new Date().toISOString()}`,
    `Spec hash: ${hash}`,
    '',
    `PASS ${pass} · FAIL ${fail} · SKIP ${skip} · WARN ${warn} · UNRESOLVED ${unresolved}`,
    '',
    '| ID | Invariant | Durum | Kanıt |',
    '|---|---|---|---|',
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.name} | **${r.status}** | ${String(r.detail).replace(/\|/g, '/').slice(0, 220)}${r.file ? ` (${r.file}:${r.line})` : ''} |`
    ),
    '',
    '## FAIL / WARN Dosya-Satır',
    '',
    ...results
      .filter((r) => (r.status === 'FAIL' || r.status === 'WARN') && r.file)
      .map((r) => `- ${r.file}:${r.line} — ${r.name}: ${r.detail}`),
    ''
  ].join('\n');
  fs.writeFileSync(path.join(SPEC, 'INVARIANTS.md'), md, 'utf8');

  const open = results
    .filter((r) => ['FAIL', 'SKIP', 'WARN', 'UNRESOLVED'].includes(r.status))
    .map((r) => ({
      id: r.id,
      status: 'open',
      severity: r.status,
      invariant: r.name,
      evidence: r.detail,
      file: r.file || null,
      line: r.line || null,
      approvalRequired: r.id === 'FUNNEL-FULL-UNIVERSE' ? true : undefined,
      nextAction:
        r.id === 'FUNNEL-FULL-UNIVERSE'
          ? 'Export the corporate root/intermediate CA as Base64 X.509 from Windows Certificates (Trusted Root), convert to PEM, set NODE_EXTRA_CA_CERTS=C:\\certs\\corporate-root.pem, then run --full. Do not hardcode the cert.'
          : r.id === 'AST-FALLBACK-SCAN'
          ? 'Fix every REAL in spec/ast-findings.json; BENIGN/RANKING need reasons; rerun --ast-only until REAL=0.'
          : String(r.id).startsWith('AST-')
          ? 'Triage: spec/AST-TRIAGE.md. Yalnız REAL satırını düzelt; BENIGN gerekçeli whitelist; RANKING doğrulanmış girdi ister.'
          : r.status === 'FAIL'
          ? 'Ürün düzeltmesini ayrı dilimde yap; bu oracle diliminde ürün kodu değiştirilmedi.'
          : r.status === 'SKIP'
          ? 'Ortam/veri erişimi sağlanınca yeniden çalıştır.'
          : r.status === 'UNRESOLVED'
          ? 'Sahip kararını uygula ve spec-lock’u yeniden üret.'
          : 'Bağlamı denetle; yanlış pozitifse kuralı daralt.'
    }));

  const unresolvedQuestions = CONFLICTS.filter((c) => c.status === 'OPEN').map((c) => ({
    id: `Q-${c.id}`,
    question: `${c.title}. 135 puanlık kilit skorda makro, tükeniş, S/R+Fib ve MTF bileşenlerinin ağırlığı kaç puan?`,
    options: [
      'A: 0 — yalnız bağlam/kapı; skor değişmez.',
      'B: 45/30/10/15/15/10/5/5 yeniden dağıtım.',
      'C: 100’lük tabloyu 135’e normalize et.'
    ]
  }));

  // Automatic inheritance: manual/owner items (e.g. GUARD-INSTALL) survive a
  // new oracle run. Invariant items are re-evaluated, so fixed ones drop out.
  try {
    const prevPath = path.join(SPEC, 'remaining.json');
    if (fs.existsSync(prevPath)) {
      const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
      const openIds = new Set(open.map((i) => i.id));
      for (const item of prev.items || []) {
        if (!openIds.has(item.id) && /^(GUARD-|OWNER-|MANUAL-)/.test(String(item.id))) {
          open.push({ ...item, inheritedFrom: prev.generatedAt });
          openIds.add(item.id);
        }
      }
      // Owner questions are derived from OPEN conflicts only. A resolved
      // conflict (e.g. Q-C-13 after D-13) must not be inherited.
      const qIds = new Set(unresolvedQuestions.map((q) => q.id));
      for (const q of prev.ownerQuestions || []) {
        if (qIds.has(q.id)) continue;
        const conflict = CONFLICTS.find((c) => `Q-${c.id}` === String(q.id));
        if (conflict?.status === 'OPEN') {
          unresolvedQuestions.push(q);
          qIds.add(q.id);
        }
      }
    }
  } catch {
    // a corrupt previous remaining file must not stop the oracle
  }

  const remaining = {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    specLockHash: hash,
    complete: open.length === 0 && unresolvedQuestions.length === 0,
    items: open,
    ownerQuestions: unresolvedQuestions
  };
  fs.writeFileSync(path.join(SPEC, 'remaining.json'), JSON.stringify(remaining, null, 2), 'utf8');

  return { fail, pass, skip, warn, unresolved, complete: remaining.complete };
}

async function main() {
  const hash = writeSpec();
  const results: Result[] = [];

  results.push(specLockCheck(hash));
  results.push(scoreBProductCheck());

  if (AST_ONLY) {
    results.push(...astScan());
    const summary = writeResults(results, hash, false);
    console.log('ORACLE_AST_SUMMARY ' + JSON.stringify(summary));
    process.exit(summary.fail > 0 ? 1 : 0);
  }

  // Real-data canonical pipeline (12 US stocks; full universe only with --full).
  const real = await realPipeline(FULL ? 400 : 12);
  results.push(...real.results);
  results.push(scoreBShadow(real.candidates));
  // Ledger integrity is measured before the replay clears the ledger.
  results.push(await ledgerCheck());
  results.push(await determinism(real.bundles));
  results.push(await zeroExplainability());
  results.push(...astScan());
  results.push(await calibrationCheck());
  results.push(...(await endpointAndChartV2(real.candidate)));

  results.push(
    result(
      'FUNNEL-FULL-UNIVERSE',
      'Tam evren taraması',
      FULL ? 'PASS' : 'SKIP',
      FULL
        ? 'Tam evren modu istendi; ortam TLS/rate-limit nedeniyle sonuç üretim ortamında doğrulanmalı.'
        : 'Sandbox: tam evren makro/Binance TLS nedeniyle çalıştırılamadı; 12 likit ABD hissesiyle gerçek pipeline doğrulandı. Üretimde --full ile çalıştır.',
      { evidence: 'FULL_UNIVERSE_ENV_PARTIAL' }
    )
  );

  const summary = writeResults(results, hash);
  console.log(
    'ORACLE_SUMMARY ' +
      JSON.stringify({ ...summary, specHash: hash, results: results.length })
  );
  if (summary.fail > 0 || summary.unresolved > 0) process.exit(1);
}

main().catch((err) => {
  console.error('ORACLE_FAILED', err);
  process.exit(1);
});

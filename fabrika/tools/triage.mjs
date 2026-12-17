#!/usr/bin/env node
/**
 * AST TRIAGE — REAL / BENIGN / RANKING / REVIEW
 *
 * REAL    = fallback fabricating a market/analysis value, or ambiguous (fail-closed)
 * BENIGN  = config/tolerance/retry/timeout/ID/fixture
 * RANKING = ranking/score default; only valid when missing input is excluded
 * REVIEW  = never emitted; ambiguous input is REAL
 *
 * Usage: node fabrika/tools/triage.mjs [findings.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { classifyExpression } from './triage-classifier.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SPEC = path.join(ROOT, 'spec');
const input =
  process.argv[2] ||
  (fs.existsSync(path.join(SPEC, 'ast-findings-baseline.json'))
    ? path.join(SPEC, 'ast-findings-baseline.json')
    : path.join(SPEC, 'ast-findings.json'));

const data = JSON.parse(fs.readFileSync(input, 'utf8'));
const fixed = new Set([
  'server/agents/market-regime-agent.ts:129',
  'server/agents/curator-engine.ts:112',
  'server/agents/cluster-engine.ts:82'
]);

const numeric = (data.findings || []).filter((f) => f.type === 'numeric-fallback');
const rows = numeric.map((f) => {
  const c = classifyExpression(f.expression);
  const key = `${String(f.file).replace(/\\/g, '/')}:${f.line}`;
  return {
    id: f.id,
    file: f.file,
    line: f.line,
    expression: f.expression,
    class: c.class,
    reason: c.reason,
    fixed: fixed.has(key)
  };
});
const counts = { REAL: 0, BENIGN: 0, RANKING: 0, REVIEW: 0 };
for (const r of rows) counts[r.class]++;
const fixedRows = rows.filter((r) => r.fixed);
const mathRandom = (data.findings || []).filter((f) => f.type === 'math-random');

fs.writeFileSync(
  path.join(SPEC, 'ast-triage.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), input, counts, fixed: fixedRows, mathRandom, rows }, null, 2),
  'utf8'
);

const md = [
  '# AST TRIAGE — REAL / BENIGN / RANKING / REVIEW',
  '',
  `Generated: ${new Date().toISOString()}`,
  `Input: ${path.basename(input)}`,
  '',
  `REAL **${counts.REAL}** · BENIGN **${counts.BENIGN}** · RANKING **${counts.RANKING}** · REVIEW **${counts.REVIEW}** · Math.random **${mathRandom.length}**`,
  '',
  '> Fail-closed: belirsiz fallback REVIEW değil REAL sayılır. `curatorScore || 0` RANKING; eksik girdi sıralamaya giremez. `m15VolumeRatio`, `initialPrice` gibi camelCase piyasa alanları REAL.',
  '',
  '## Düzeltilen REAL (3)',
  '',
  ...fixedRows.map((r) => `- \`${r.file}:${r.line}\` — ${r.expression}`),
  '',
  '## Triage Tablosu',
  '',
  '| Sınıf | Dosya:Satır | İfade | Gerekçe |',
  '|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| ${r.class}${r.fixed ? ' (FIXED)' : ''} | \`${r.file}:${r.line}\` | ${String(r.expression).replace(/\|/g, '/').slice(0, 140)} | ${r.reason} |`
  ),
  '',
  '## Math.random (3 — içerik-hash ile değiştirildi)',
  '',
  ...mathRandom.map((r) => `- \`${r.file}:${r.line}\``),
  ''
].join('\n');
fs.writeFileSync(path.join(SPEC, 'AST-TRIAGE.md'), md, 'utf8');

console.log(JSON.stringify({ counts, fixed: fixedRows.map((r) => `${r.file}:${r.line}`), mathRandom: mathRandom.length }));

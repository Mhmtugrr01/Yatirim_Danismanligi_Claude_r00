// The build box cannot load TypeScript, so this test checks the wiring in the source text.
// The behavioural check (tsc --noEmit and the project's own unit, integration and regression
// suites) runs outside the box before delivery.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const pipe = src('server/geometry/canonical-scan-pipeline.ts')
const score = src('server/geometry/canonical-score.ts')
const at = (re) => { const m = pipe.search(re); assert.ok(m >= 0, `missing ${re}`); return m }

test('legacy threshold stays on the legacy 0-135 scale (curator/CEO/backtest compare overallScore with it)', () => {
  assert.match(score, /export const CANONICAL_ELIGIBILITY_THRESHOLD = 68;/)
})

test('SCORE_GTE_50 is decided once, by the spec TP (threshold 50 from the kernel), never by the rescaled score', () => {
  assert.match(pipe, /from\s*['"]\.\.\/spec\/legacy-extract\.mjs['"]/)
  assert.match(pipe, /from\s*['"]\.\.\/spec\/canonical-bridge\.mjs['"]/)
  assert.match(pipe, /SPEC_ELIGIBILITY_THRESHOLD[^;]*from\s*['"]\.\.\/spec\/opportunity-ranking\.mjs['"]/)
  assert.doesNotMatch(pipe, /if\s*\(\s*!scoreResult\.isEligible\s*\)/)
  assert.match(pipe, /!specTech\.eligible/)
  const passes = [...pipe.matchAll(/recordStage\("SCORE_GTE_50"[^;]*"PASSED"[^;]*;/g)]
  assert.equal(passes.length, 1)
  assert.match(passes[0][0], /specTech\.score,\s*SPEC_ELIGIBILITY_THRESHOLD/)
  assert.equal([...pipe.matchAll(/"SCORE_GTE_50"/g)].length, 2, 'one REJECTED and one PASSED record, nothing later')
})

test('R/R gate is the spec 2.0 and the remaining spec gates run before T2_RR_GTE_1_5 is recorded as passed', () => {
  assert.match(pipe, /rrEval\.t2RiskRewardRatio < 2\)/)
  assert.doesNotMatch(pipe, /rrEval\.t2RiskRewardRatio < 1\.5/)
  assert.ok(at(/specRankItem\(/) < at(/recordStage\("T2_RR_GTE_1_5"[^;]*"PASSED"/))
  assert.ok(at(/recordStage\("T2_RR_GTE_1_5"[^;]*"PASSED"/) < at(/"MTF_APPROVED"/))
  assert.match(pipe, /specRemainingMin = tf === "1w" \|\| tf === "1d" \? 15 : tf === "4h" \? 10 : tf === "1h" \? 6 : 3/)
})

test('ranking is FOP-first through the spec comparator', () => {
  const body = pipe.slice(pipe.indexOf('export function compareAsymmetricOpportunities'))
  const fn = body.slice(0, body.indexOf('\n}\n') + 3)
  assert.match(fn, /compareSpecOpportunities\(/)
  assert.doesNotMatch(fn, /t2RiskRewardRatio\s*-\s*a\.t2RiskRewardRatio/)
})

test('RSI evidence is direction-aligned, structure is the conservative class, nested TFs are counted', () => {
  assert.doesNotMatch(pipe, /scoreResult\.components\.rsiBreakout > 0/, 'legacy break score is not direction-safe')
  assert.match(pipe, /trendlineBreakDetected: brkDetected && \(tradeIsLong \? \/BULL\|UP\/ : \/BEAR\|DOWN\/\)\.test\(brkType\)/)
  assert.match(pipe, /brkDetected && brkType === ""\s*\?\s*\{ \.\.\.brk, status: "UNAVAILABLE" \}/)
  assert.match(pipe, /dvType\.includes\(tradeIsLong \? "BULL" : "BEAR"\)/, 'regular and hidden divergences, direction-matched')
  assert.match(pipe, /evidences: alignedEvidences/)
  assert.doesNotMatch(pipe, /chochConfirmed|bosConfirmed/, 'no checks of fields the ledger does not have')
  assert.match(pipe, /structure: "LINE_BREAK_ONLY"/)
  assert.match(pipe, /nestedTfCount: 1 \+ mtfForScore\.alignedHigherTfCount/)
})

test('the RSI engine gets the 1h/4h candles it reads (no silent UNAVAILABLE RSI)', () => {
  assert.match(pipe, /candles1h: \(asset\.datasets\["1h"\] as any\) \|\| undefined/)
  assert.match(pipe, /candles4h: \(asset\.datasets\["4h"\] as any\) \|\| undefined/)
})

test('the RSI engine puts the break direction into its evidence (producer side of the contract)', () => {
  const rsi = src('server/geometry/rsi-engine.ts')
  assert.match(rsi, /trendlineBreakType: tlBreakType/)
})

test('spec values reach the signal adapter and the persisted Top-10 evidence', () => {
  assert.match(pipe, /specFop: canonical\.specFop/)
  assert.match(pipe, /specEligible: canonical\.specEligible/)
  assert.match(pipe, /specFop: c\.specFop/)
})

test('the opportunity carries the spec values for the radar and Telegram', () => {
  const types = src('server/geometry/types.ts')
  const iface = types.slice(types.indexOf('export interface CanonicalCandidateOpportunity'))
  const block = iface.slice(0, iface.indexOf('\n}') + 2)
  for (const f of ['specTp', 'specFop', 'specEligible', 'specReasons']) assert.match(block, new RegExp(`readonly ${f}`), f)
  for (const f of ['specTp: spec.tp', 'specFop: spec.fopValue', 'specEligible: spec.eligible', 'specReasons: spec.reasons']) assert.ok(pipe.includes(f), f)
})

// Source-text checks (the box cannot run TypeScript). Behaviour is verified outside the box with
// tsc --noEmit and the project's own curator/pipeline test suites before delivery.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const cur = src('server/agents/curator-engine.ts')
const pipe = src('server/geometry/canonical-scan-pipeline.ts')

test('curator ranks spec-scored opportunities by FOP', () => {
  assert.match(cur, /export function specFopOf\(/)
  assert.match(cur, /const fop = specFopOf\(op\);\s*if \(fop !== null\) return fop;/)
})

test('curator gates spec-scored opportunities by the spec verdict, legacy records by the legacy gate', () => {
  assert.match(cur, /if \(specEligible === false\) return false;/)
  assert.match(cur, /specEligible !== true && \(/)
})

test('rotation uses the spec 8-point FOP hysteresis without extra R:R friction when both sides are spec-scored', () => {
  assert.match(cur, /export const SPEC_FOP_ENTRY_MARGIN = 8;/)
  assert.match(cur, /scoreDelta >= \(specRanked \? SPEC_FOP_ENTRY_MARGIN : HYSTERESIS_DELTA_SCORE\)/)
  assert.match(cur, /satisfiesScoreHysteresis && \(specRanked \|\| satisfiesRRHysteresis\)/)
})

test('pipeline evaluates LATE continuation for R/R 1.5-2.0 and feeds it into the FOP', () => {
  assert.match(pipe, /import \{ evaluateLateContinuation \} from "\.\.\/spec\/late-continuation\.mjs";/)
  assert.match(pipe, /rrEval\.t2RiskRewardRatio >= 1\.5 && breakBarIndex >= 0/)
  assert.match(pipe, /late = evaluateLateContinuation\(\{ tf, side: candidateDirection, breakBarIndex/)
  assert.match(pipe, /isLate: late\?\.eligible === true,/)
  assert.doesNotMatch(pipe, /isLate: false,\s*latePenalty: 0,/)
  assert.ok(pipe.indexOf('late = evaluateLateContinuation(') < pipe.indexOf('const spec = specRankItem('))
})

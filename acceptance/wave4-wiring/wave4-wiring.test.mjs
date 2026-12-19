// Source-text checks (the box cannot run TypeScript). Before delivery the exact edits were applied to a copy
// and checked with tsc --noEmit, the project's unit/integration/regression/mapping/funnel/m15 suites and the
// legacy curator tests (phase11 publication layer, top10 curation rotation): all passed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const cur = src('server/agents/curator-engine.ts')
const pipe = src('server/geometry/canonical-scan-pipeline.ts')
const db = src('server/signal-db.ts')

test('LATE candidates are held to the late remaining minimum, not the non-late 15%', () => {
  assert.match(pipe, /const lateRemainingMin = tf === "1h" \? 6 : 10;/)
  assert.match(pipe, /rrEval\.t2RemainingPotentialPct < \(lateCandidate \? lateRemainingMin : specRemainingMin\)/)
})

test('LATE uses the broken envelope level and its own current-price R/R and remaining return', () => {
  assert.match(pipe, /breakPrice: ledgerEntry\.requiredBreakLevel/)
  assert.doesNotMatch(pipe, /breakPrice: ledgerEntry\.confirmedPrice/)
  assert.match(pipe, /rr: late\?\.eligible === true \? late\.rr : rrEval\.t2RiskRewardRatio/)
  assert.match(pipe, /remainingReturnPct: late\?\.eligible === true \? late\.remainingReturnPct/)
})

test('curator: no legacy 10% or 68 gate for spec-eligible records; exact hysteresis difference', () => {
  assert.match(cur, /\(op as any\)\?\.specEligible !== true && potPct < 10\.0/)
  assert.match(cur, /\(s as any\)\.specEligible !== true && \(overall === null \|\| overall < CANONICAL_ELIGIBILITY_THRESHOLD\)/)
  assert.match(cur, /const scoreDelta = candidateScore - lowestScore;/)
  assert.doesNotMatch(cur, /const scoreDelta = \+\(candidateScore - lowestScore\)\.toFixed\(2\)/)
})

test('signal-db keeps spec values current and compares FOP when both records have it', () => {
  assert.match(db, /bothSpec \? newFop >= oldFop : s\.overallScore >= existingOpenForSymbol\.overallScore/)
  assert.match(db, /specFop: \(s as any\)\.specFop \?\? \(existingOpenForSymbol as any\)\.specFop/)
  assert.ok((db.match(/for \(const k of \['specTp', 'specFop', 'specEligible', 'specReasons'\] as const\)/g) ?? []).length >= 2)
})

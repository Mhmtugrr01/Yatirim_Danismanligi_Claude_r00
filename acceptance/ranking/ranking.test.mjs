import { test } from 'node:test'
import assert from 'node:assert/strict'
const { compareSpecOpportunities, rankOpportunities, SPEC_ELIGIBILITY_THRESHOLD } = await import('../../server/spec/opportunity-ranking.mjs')

const o = (id, fop, rr = 2, eligible = true, symbol = id) => ({ candidateId: id, symbol, fopValue: fop, rr, eligible })

test('threshold is TP 50 (spec 6.10), not the legacy 68', () => assert.equal(SPEC_ELIGIBILITY_THRESHOLD, 50))

test('eligible before ineligible, then FOP descending', () => {
  const r = rankOpportunities([o('a', 70), o('b', 90, 2, false), o('c', 80)])
  assert.deepEqual(r.map((x) => x.candidateId), ['c', 'a', 'b'])
})

test('ties: rr descending, then symbol, then candidateId (deterministic)', () => {
  assert.ok(compareSpecOpportunities(o('a', 70, 3), o('b', 70, 2)) < 0)
  assert.ok(compareSpecOpportunities(o('x', 70, 2, true, 'AAA'), o('y', 70, 2, true, 'BBB')) < 0)
  assert.ok(compareSpecOpportunities(o('a1', 70, 2, true, 'S'), o('a2', 70, 2, true, 'S')) < 0)
})

test('does not mutate input; validation names the field', () => {
  const list = [o('a', 1), o('b', 2)]
  rankOpportunities(list)
  assert.equal(list[0].candidateId, 'a')
  assert.throws(() => rankOpportunities([{ ...o('a', 1), fopValue: NaN }]), /fopValue/)
  assert.throws(() => rankOpportunities([{ ...o('a', 1), eligible: 'yes' }]), /eligible/)
})

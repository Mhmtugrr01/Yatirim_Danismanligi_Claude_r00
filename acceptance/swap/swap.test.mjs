import { test } from 'node:test'
import assert from 'node:assert/strict'
const { evaluateSwap, SWAP_MARGIN, maxActivePositions } = await import('../../server/spec/swap.mjs')

const pos = { currentFop: 55, momentumBroken: true, timeStopHit: false, thesisBroken: false, t1Taken: false, stopAtBreakeven: false }
const base = { candidateFop: 71, position: pos, expectedBenefitUsd: 40, switchCostUsd: 10, clusterCapOk: true }

test('margin is 15 FOP points (spec 11.3)', () => assert.equal(SWAP_MARGIN, 15))

test('all conditions met -> swap is proposed (a proposal; the owner approves)', () => {
  const r = evaluateSwap(base)
  assert.equal(r.propose, true)
  assert.deepEqual(r.reasons, [])
  assert.equal(r.requiresOwnerApproval, true)
})

test('each failed condition is named', () => {
  assert.deepEqual(evaluateSwap({ ...base, candidateFop: 69.9 }).reasons, ['FOP_MARGIN_BELOW_15'])
  assert.deepEqual(evaluateSwap({ ...base, position: { ...pos, momentumBroken: false } }).reasons, ['POSITION_NOT_WEAK'])
  assert.deepEqual(evaluateSwap({ ...base, switchCostUsd: 40 }).reasons, ['NET_BENEFIT_NOT_POSITIVE'])
  assert.deepEqual(evaluateSwap({ ...base, clusterCapOk: false }).reasons, ['CLUSTER_CAP'])
})

test('time stop or broken thesis also count as weak', () => {
  assert.equal(evaluateSwap({ ...base, position: { ...pos, momentumBroken: false, timeStopHit: true } }).propose, true)
  assert.equal(evaluateSwap({ ...base, position: { ...pos, momentumBroken: false, thesisBroken: true } }).propose, true)
})

test('LAD-002: T1 taken and stop at breakeven -> never in the swap pool', () => {
  const r = evaluateSwap({ ...base, candidateFop: 99, position: { ...pos, t1Taken: true, stopAtBreakeven: true } })
  assert.equal(r.propose, false)
  assert.deepEqual(r.reasons, ['WINNER_EXEMPT'])
})

test('validation names the field', () => {
  assert.throws(() => evaluateSwap({ ...base, candidateFop: 'x' }), /candidateFop/)
  assert.throws(() => evaluateSwap({ ...base, position: { ...pos, t1Taken: 1 } }), /t1Taken/)
})

test('active positions = floor(NAV / minimum meaningful position), at most 10', () => {
  assert.equal(maxActivePositions({ nav: 5000, minPositionUsd: 1000 }), 5)
  assert.equal(maxActivePositions({ nav: 500, minPositionUsd: 1000 }), 0)
  assert.equal(maxActivePositions({ nav: 1e6, minPositionUsd: 1000 }), 10)
  assert.throws(() => maxActivePositions({ nav: 5000, minPositionUsd: 0 }), /minPositionUsd/)
})

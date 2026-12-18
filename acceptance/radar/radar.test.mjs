import { test } from 'node:test'
import assert from 'node:assert/strict'
const { updateRadar, RADAR_MAX, RADAR_ENTRY_MARGIN } = await import('../../server/spec/radar.mjs')

const c = (id, fop, cls = 'US') => ({ id, cls, fop })

test('constants: 10 per class, entry margin 8 FOP points (spec 11.3)', () => {
  assert.equal(RADAR_MAX, 10)
  assert.equal(RADAR_ENTRY_MARGIN, 8)
})

test('free slots fill in FOP order, highest first', () => {
  const r = updateRadar({ current: [], candidates: [c('a', 60), c('b', 80), c('c', 70)] })
  assert.deepEqual(r.radar.map((x) => x.id), ['b', 'c', 'a'])
  assert.deepEqual(r.added.sort(), ['a', 'b', 'c'])
  assert.deepEqual(r.removed, [])
})

test('full class: a newcomer enters only with FOP >= weakest + 8 (hysteresis); otherwise logged, not added', () => {
  const current = Array.from({ length: 10 }, (_, i) => c(`p${i}`, 60 + i))
  const low = updateRadar({ current, candidates: [c('n1', 67.9)] })
  assert.deepEqual(low.added, [])
  assert.deepEqual(low.logged, ['n1'])
  const hi = updateRadar({ current, candidates: [c('n2', 68)] })
  assert.deepEqual(hi.added, ['n2'])
  assert.deepEqual(hi.removed, ['p0'])
  assert.equal(hi.radar.length, 10)
})

test('classes are independent: a full US class does not block crypto', () => {
  const current = Array.from({ length: 10 }, (_, i) => c(`u${i}`, 90))
  const r = updateRadar({ current, candidates: [c('btc', 55, 'CRYPTO')] })
  assert.deepEqual(r.added, ['btc'])
})

test('a candidate already on the radar updates its FOP instead of duplicating', () => {
  const r = updateRadar({ current: [c('a', 60)], candidates: [c('a', 75)] })
  assert.equal(r.radar.length, 1)
  assert.equal(r.radar[0].fop, 75)
  assert.deepEqual(r.added, [])
})

test('existing ids are updated before newcomers compete; over-capacity is trimmed; inputs untouched; sort cls/fop/id', () => {
  const current = Array.from({ length: 10 }, (_, i) => c(`p${i}`, 60 + i))
  const cand = [c('p0', 95), c('n', 69)]
  const snap = JSON.stringify({ current, cand })
  const r = updateRadar({ current, candidates: cand })
  assert.equal(JSON.stringify({ current, cand }), snap)
  assert.ok(r.radar.some((x) => x.id === 'p0' && x.fop === 95), 'p0 updated in place, not evicted')
  assert.deepEqual(r.added, ['n'])
  assert.deepEqual(r.removed, ['p1'])
  const over = updateRadar({ current: Array.from({ length: 12 }, (_, i) => c(`q${i}`, i)), candidates: [] })
  assert.equal(over.radar.length, 10)
  assert.deepEqual(over.removed.sort(), ['q0', 'q1'])
  const mixed = updateRadar({ current: [], candidates: [c('z', 50, 'US'), c('b', 70, 'CRYPTO'), c('a', 70, 'CRYPTO')] })
  assert.deepEqual(mixed.radar.map((x) => x.id), ['a', 'b', 'z'])
  assert.throws(() => updateRadar({ current: [c('d', 1), c('d', 2)], candidates: [] }), /id/)
})

test('validation: non-finite fop or missing id/cls throws naming the field', () => {
  assert.throws(() => updateRadar({ current: [], candidates: [c('x', NaN)] }), /fop/)
  assert.throws(() => updateRadar({ current: [], candidates: [{ cls: 'US', fop: 1 }] }), /id/)
  assert.throws(() => updateRadar({ current: [], candidates: [{ id: 'x', fop: 1 }] }), /cls/)
})

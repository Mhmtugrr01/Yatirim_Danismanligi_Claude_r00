import { test } from 'node:test'
import assert from 'node:assert/strict'
const m = await import('../../server/spec/config.mjs')

const cfg = {
  'score.threshold': { value: 50, status: 'APPROVED', version: '1.0', approved_at: '2026-12-17T00:00:00Z', approved_by: 'owner' },
  'risk.base_risk': { value: 0.01, status: 'PROV', version: '1.0', approved_at: null, approved_by: null },
  'ui.theme': { value: 'dark', status: 'PROV', version: '1.0', approved_at: null, approved_by: null },
}

test('validateConfig accepts the value schema', () => {
  assert.deepEqual(m.validateConfig(cfg), [])
})

test('validateConfig rejects a bad status and an APPROVED value without approved_at', () => {
  const errors = m.validateConfig({
    a: { value: 1, status: 'MAYBE', version: '1.0', approved_at: null, approved_by: null },
    b: { value: 1, status: 'APPROVED', version: '1.0', approved_at: null, approved_by: 'owner' },
  })
  assert.equal(errors.length, 2)
  assert.ok(errors.some((e) => e.includes('a')))
  assert.ok(errors.some((e) => e.includes('b')))
})

test('getValue returns PROV values in paper/backtest/shadow mode', () => {
  for (const mode of ['paper', 'backtest', 'shadow']) assert.equal(m.getValue(cfg, 'risk.base_risk', mode), 0.01)
})

test('getValue refuses a PROV value in live mode', () => {
  assert.throws(() => m.getValue(cfg, 'risk.base_risk', 'live'), /risk\.base_risk/)
  assert.equal(m.getValue(cfg, 'score.threshold', 'live'), 50)
})

test('assertLiveReady lists every PROV key on the live decision path (CFG-001)', () => {
  const r = m.checkLiveReady(cfg, ['score.threshold', 'risk.base_risk'])
  assert.equal(r.ready, false)
  assert.deepEqual(r.missing, ['risk.base_risk'])
  assert.throws(() => m.assertLiveReady(cfg, ['score.threshold', 'risk.base_risk']), /risk\.base_risk/)
})

test('values outside the live decision path do not block live mode', () => {
  const r = m.checkLiveReady(cfg, ['score.threshold'])
  assert.equal(r.ready, true)
  assert.deepEqual(r.missing, [])
})

test('an APPROVED entry without approval metadata is not live-ready and not usable live', () => {
  const bad = { k: { value: 7, status: 'APPROVED', version: '1.0', approved_at: null, approved_by: null } }
  assert.throws(() => m.getValue(bad, 'k', 'live'), /k/)
  assert.deepEqual(m.checkLiveReady(bad, ['k']).missing, ['k'])
  const noFields = { k: { value: 7, status: 'APPROVED', version: '1.0' } }
  assert.throws(() => m.getValue(noFields, 'k', 'live'), /k/)
  assert.deepEqual(m.checkLiveReady(noFields, ['k']).missing, ['k'])
})

test('an entry without a value property is an error in every mode, never undefined', () => {
  const noValue = { k: { status: 'PROV', version: '1.0', approved_at: null, approved_by: null } }
  for (const mode of ['paper', 'backtest', 'shadow', 'live']) assert.throws(() => m.getValue(noValue, 'k', mode), /k/)
  assert.ok(m.validateConfig(noValue).some((e) => e.includes('k')))
})

test('approved_at and approved_by must be present (string or null) even for PROV', () => {
  const missing = { k: { value: 1, status: 'PROV', version: '1.0' } }
  assert.ok(m.validateConfig(missing).some((e) => e.includes('k')))
  assert.throws(() => m.getValue(missing, 'k', 'paper'), /k/)
})

test('an unknown key is an error, never a silent default', () => {
  assert.throws(() => m.getValue(cfg, 'nope', 'paper'), /nope/)
  assert.deepEqual(m.checkLiveReady(cfg, ['nope']).missing, ['nope'])
})

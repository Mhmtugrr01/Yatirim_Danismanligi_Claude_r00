import { test } from 'node:test'
import assert from 'node:assert/strict'
const { formatSignal } = await import('../../server/spec/signal-message.mjs')

const s = { symbol: 'NVDA', cls: 'US', tf: '4h', side: 'LONG', label: 'CONFIRMED', fop: 81.25, tp: 74.5, entry: '120.5', stop: '114', t1: '128', t2: '140', rr: 3.0, quantity: '12', riskUsd: '78', reasons: ['RSI line break', 'RVOL 2.1'] }

test('signal-only message: every level, sizing and the manual-execution notice', () => {
  const m = formatSignal(s)
  for (const t of ['NVDA', '4h', 'LONG', 'FÖP 81.25', 'TP 74.5', '120.5', '114', '128', '140', 'R/R 3.00', '12', '78', 'RSI line break']) assert.ok(m.includes(t), t)
  assert.match(m, /Emir gönderilmez/)
  assert.match(m, /manuel/i)
})

test('no invented values: a missing level throws naming the field', () => {
  for (const f of ['entry', 'stop', 't2', 'symbol', 'side']) {
    const x = { ...s }; delete x[f]
    assert.throws(() => formatSignal(x), new RegExp(f))
  }
})

test('plain text, short enough for one Telegram message', () => {
  const m = formatSignal(s)
  assert.ok(m.length < 4096)
  assert.doesNotMatch(m, /<[a-z]/i)
})

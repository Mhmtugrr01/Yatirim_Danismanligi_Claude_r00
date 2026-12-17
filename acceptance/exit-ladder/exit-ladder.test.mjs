import { test } from 'node:test'
import assert from 'node:assert/strict'
const { ladderTimeframes, nextLadderAction, canPyramid } = await import('../../server/spec/exit-ladder.mjs')

test('ladder timeframes scale with the source timeframe', () => {
  assert.deepEqual(ladderTimeframes('15m'), { line: '1h', small: '15m', big: '1h' })
  assert.deepEqual(ladderTimeframes('1h'), { line: '1h', small: '15m', big: '1h' })
  assert.deepEqual(ladderTimeframes('4h'), { line: '4h', small: '1h', big: '4h' })
  assert.deepEqual(ladderTimeframes('1d'), { line: '1d', small: '4h', big: '1d' })
  assert.deepEqual(ladderTimeframes('1w'), { line: '1d', small: '4h', big: '1d' })
})

const pos = { side: 'LONG', sourceTf: '4h', stage: 'OPEN', stop: 90 }

test('live breach of the line -> ALERT once', () => {
  const r = nextLadderAction(pos, { type: 'LIVE_PRICE', price: 99, linePrice: 100 })
  assert.equal(r.action, 'ALERT_REDUCE')
  assert.equal(r.stage, 'ALERT')
  const again = nextLadderAction({ ...pos, stage: 'ALERT' }, { type: 'LIVE_PRICE', price: 98.5, linePrice: 100 })
  assert.equal(again.action, 'NONE')
})

test('small-TF close below the line -> SELL_50; big-TF close -> EXIT_100 (LAD-001)', () => {
  const half = nextLadderAction({ ...pos, stage: 'ALERT' }, { type: 'CLOSE', tf: '1h', price: 99, linePrice: 100 })
  assert.equal(half.action, 'SELL_50')
  assert.equal(half.stage, 'HALF')
  const out = nextLadderAction({ ...pos, stage: 'HALF' }, { type: 'CLOSE', tf: '4h', price: 98, linePrice: 100 })
  assert.equal(out.action, 'EXIT_100')
  assert.equal(out.stage, 'EXITED')
})

test('a 15m close does not cut a 1d-sourced position', () => {
  const r = nextLadderAction({ ...pos, sourceTf: '1d' }, { type: 'CLOSE', tf: '15m', price: 99, linePrice: 100 })
  assert.equal(r.action, 'NONE')
})

test('a big-TF close goes straight to EXIT_100 even from OPEN', () => {
  const r = nextLadderAction(pos, { type: 'CLOSE', tf: '4h', price: 99, linePrice: 100 })
  assert.equal(r.action, 'EXIT_100')
})

test('stop breach exits from any stage; nothing happens after EXITED', () => {
  assert.equal(nextLadderAction({ ...pos, stage: 'HALF' }, { type: 'LIVE_PRICE', price: 89.9, linePrice: 100 }).action, 'STOP_EXIT')
  assert.equal(nextLadderAction({ ...pos, stage: 'EXITED' }, { type: 'LIVE_PRICE', price: 50, linePrice: 100 }).action, 'NONE')
})

test('SHORT mirrors LONG', () => {
  const s = { side: 'SHORT', sourceTf: '1h', stage: 'OPEN', stop: 110 }
  assert.equal(nextLadderAction(s, { type: 'LIVE_PRICE', price: 101, linePrice: 100 }).action, 'ALERT_REDUCE')
  assert.equal(nextLadderAction(s, { type: 'CLOSE', tf: '15m', price: 101, linePrice: 100 }).action, 'SELL_50')
  assert.equal(nextLadderAction(s, { type: 'LIVE_PRICE', price: 110.1, linePrice: 100 }).action, 'STOP_EXIT')
})

test('pyramid: add <= 50% of initial risk and total open risk never exceeds initial (PYR-001)', () => {
  assert.equal(canPyramid({ initialRiskUsd: 100, currentRiskUsd: 40, addRiskUsd: 50 }).allowed, true)
  assert.equal(canPyramid({ initialRiskUsd: 100, currentRiskUsd: 60, addRiskUsd: 50 }).allowed, false)
  assert.equal(canPyramid({ initialRiskUsd: 100, currentRiskUsd: 0, addRiskUsd: 51 }).allowed, false)
})

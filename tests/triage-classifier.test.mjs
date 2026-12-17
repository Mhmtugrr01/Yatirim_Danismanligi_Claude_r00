import assert from 'node:assert';
import { classifyExpression } from '../fabrika/tools/triage-classifier.mjs';

// The classifier must pass before triage is allowed to classify anything.
assert.equal(classifyExpression('rsiArr[rsiArr.length - 1] || 50').class, 'REAL');
assert.equal(classifyExpression('rsiSeries[p1.index] ?? 50').class, 'REAL');
assert.equal(classifyExpression('timeout || 3000').class, 'BENIGN');
assert.equal(classifyExpression('curatorScore || 0').class, 'RANKING');

// Fail-closed: an unknown fallback is REAL, never REVIEW/BENIGN.
assert.equal(classifyExpression('mysteryValue || 0').class, 'REAL');
assert.equal(classifyExpression('a.closedAt || 0').class, 'REAL');

// Market identifiers embedded in longer names must win over index/length words.
assert.equal(classifyExpression('m15VolumeRatio ?? 0').class, 'REAL');
assert.equal(classifyExpression('initialPrice ?? 0').class, 'REAL');
assert.equal(classifyExpression('s.overallScore || 0').class, 'RANKING');

console.log('✅ TRIAGE CLASSIFIER TESTS PASSED (8/8)');

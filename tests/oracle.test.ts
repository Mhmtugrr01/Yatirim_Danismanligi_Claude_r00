import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');

const lock = spawnSync(
  process.execPath,
  [path.join(ROOT, 'fabrika', 'tools', 'spec-lock.mjs'), 'verify'],
  { encoding: 'utf8' }
);
assert.equal(lock.status, 0, lock.stderr || lock.stdout);

const remainingPath = path.join(ROOT, 'spec', 'remaining.json');
assert.ok(fs.existsSync(remainingPath), 'spec/remaining.json must exist after oracle run');

const remaining = JSON.parse(fs.readFileSync(remainingPath, 'utf8'));
for (const key of ['version', 'generatedAt', 'specLockHash', 'complete', 'items', 'ownerQuestions']) {
  assert.ok(Object.prototype.hasOwnProperty.call(remaining, key), `remaining.json missing ${key}`);
}
assert.equal(
  remaining.complete,
  remaining.items.length === 0 && remaining.ownerQuestions.length === 0,
  'complete must be derived from open items and owner questions'
);

const check = spawnSync(
  process.execPath,
  [path.join(ROOT, 'fabrika', 'tools', 'remaining.mjs'), 'check'],
  { encoding: 'utf8' }
);
assert.equal(check.status, remaining.complete ? 0 : 1, 'remaining check exit code must match complete');

console.log('✅ ORACLE RUNNER TESTS PASSED');
console.log(`   spec-lock: PASS · remaining: ${remaining.items.length} open · complete=${remaining.complete}`);

#!/usr/bin/env node
/**
 * SPEC-LOCK loader/verifier.
 * Every slice must read spec/spec-lock.json; a hash mismatch is a FAIL.
 *
 *   node fabrika/tools/spec-lock.mjs verify
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SPEC = path.join(ROOT, 'spec');

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

function computeHash(rules, decisions, conflicts) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical({ rules, decisions, conflicts })))
    .digest('hex');
}

if (process.argv[2] !== 'verify') {
  console.error('Usage: node fabrika/tools/spec-lock.mjs verify');
  process.exit(2);
}

try {
  const lock = JSON.parse(fs.readFileSync(path.join(SPEC, 'spec-lock.json'), 'utf8'));
  const rules = JSON.parse(fs.readFileSync(path.join(SPEC, 'rules.json'), 'utf8'));
  const decisions = JSON.parse(fs.readFileSync(path.join(SPEC, 'owner-decisions.json'), 'utf8'));
  const conflicts = JSON.parse(fs.readFileSync(path.join(SPEC, 'conflicts.json'), 'utf8'));
  const actual = computeHash(rules, decisions, conflicts);
  if (actual !== lock.hash) {
    console.error(JSON.stringify({
      status: 'FAIL',
      reason: 'SPEC_LOCK_HASH_MISMATCH',
      expected: lock.hash,
      actual,
      specVersion: lock.version
    }));
    process.exit(1);
  }
  console.log(JSON.stringify({
    status: 'PASS',
    specVersion: lock.version,
    hash: actual,
    rules: rules.length,
    decisions: decisions.length,
    conflicts: conflicts.length,
    unresolved: lock.unresolved || []
  }));
} catch (err) {
  console.error(JSON.stringify({ status: 'FAIL', reason: err.message }));
  process.exit(1);
}

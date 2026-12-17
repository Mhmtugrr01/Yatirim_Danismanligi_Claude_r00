#!/usr/bin/env node
/**
 * REMAINING-WORK RUNNER
 *
 *   node fabrika/tools/remaining.mjs check
 *   node fabrika/tools/remaining.mjs list
 *   node fabrika/tools/remaining.mjs resolve <id> [--evidence "..."]
 *   node fabrika/tools/remaining.mjs inherit <previous-remaining.json>
 *
 * `check` exits 1 while any open item or owner question remains.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FILE = path.join(ROOT, 'spec', 'remaining.json');

function load() {
  if (!fs.existsSync(FILE)) {
    console.error(`remaining.json not found: ${FILE}`);
    process.exit(2);
  }
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  validate(data);
  return data;
}

function validate(data) {
  if (!data || typeof data !== 'object') throw new Error('remaining.json must be an object');
  if (typeof data.version !== 'string') throw new Error('version is required');
  if (typeof data.generatedAt !== 'string') throw new Error('generatedAt is required');
  if (typeof data.specLockHash !== 'string' || data.specLockHash.length < 16) throw new Error('specLockHash is required');
  if (typeof data.complete !== 'boolean') throw new Error('complete must be boolean');
  if (!Array.isArray(data.items)) throw new Error('items must be an array');
  if (!Array.isArray(data.ownerQuestions)) throw new Error('ownerQuestions must be an array');
  for (const item of data.items) {
    if (!item.id || !item.status || !item.invariant) throw new Error('each item needs id/status/invariant');
  }
}

function save(data) {
  data.generatedAt = new Date().toISOString();
  data.complete = data.items.length === 0 && data.ownerQuestions.length === 0;
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2), 'utf8');
}

const cmd = process.argv[2] || 'check';
const data = load();

if (cmd === 'check') {
  const summary = {
    status: data.complete ? 'PASS' : 'FAIL',
    complete: data.complete,
    openItems: data.items.length,
    ownerQuestions: data.ownerQuestions.length,
    specLockHash: data.specLockHash,
    ids: data.items.map((i) => `${i.id}:${i.severity || i.status}`)
  };
  console.log(JSON.stringify(summary));
  process.exit(data.complete ? 0 : 1);
}

if (cmd === 'list') {
  console.log(JSON.stringify({ items: data.items, ownerQuestions: data.ownerQuestions }, null, 2));
  process.exit(0);
}

if (cmd === 'resolve') {
  const id = process.argv[3];
  if (!id) {
    console.error('Usage: remaining.mjs resolve <id> [--evidence "..."]');
    process.exit(2);
  }
  const idx = data.items.findIndex((i) => i.id === id);
  if (idx < 0) {
    console.error(`Item not found: ${id}`);
    process.exit(2);
  }
  const evIdx = process.argv.indexOf('--evidence');
  const evidence = evIdx >= 0 ? process.argv[evIdx + 1] || '' : '';
  const [item] = data.items.splice(idx, 1);
  data.resolved = data.resolved || [];
  data.resolved.push({ ...item, status: 'done', evidence, resolvedAt: new Date().toISOString() });
  save(data);
  console.log(JSON.stringify({ resolved: id, openItems: data.items.length, complete: data.complete }));
  process.exit(0);
}

if (cmd === 'inherit') {
  const prevPath = process.argv[3];
  if (!prevPath) {
    console.error('Usage: remaining.mjs inherit <previous-remaining.json>');
    process.exit(2);
  }
  const prev = JSON.parse(fs.readFileSync(path.resolve(prevPath), 'utf8'));
  validate(prev);
  const have = new Set(data.items.map((i) => i.id));
  for (const item of prev.items) {
    if (!have.has(item.id)) {
      data.items.push({ ...item, inheritedFrom: prev.generatedAt });
      have.add(item.id);
    }
  }
  const qHave = new Set(data.ownerQuestions.map((q) => q.id));
  for (const q of prev.ownerQuestions || []) {
    if (!qHave.has(q.id)) {
      data.ownerQuestions.push(q);
      qHave.add(q.id);
    }
  }
  save(data);
  console.log(JSON.stringify({ inherited: prev.items.length, openItems: data.items.length, complete: data.complete }));
  process.exit(0);
}

console.error('Usage: remaining.mjs check|list|resolve|inherit');
process.exit(2);

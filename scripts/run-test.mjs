#!/usr/bin/env node
/**
 * Cross-platform test launcher: sets OLYMPUS_ENV=test and runs a TS runner
 * through tsx. Avoids POSIX `VAR=value cmd` syntax that fails on Windows.
 */
import { spawnSync } from 'node:child_process';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/run-test.mjs <runner.ts> [args...]');
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', file, ...process.argv.slice(3)],
  {
    stdio: 'inherit',
    env: { ...process.env, OLYMPUS_ENV: process.env.OLYMPUS_ENV || 'test' }
  }
);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status === null ? 1 : result.status);

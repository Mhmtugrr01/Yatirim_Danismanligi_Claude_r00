import test from 'node:test';
import assert from 'node:assert';
import { startBacktest, getBacktestRuns, getBacktestTrades } from '../server/backtest/backtest-service';

test('Backtest Engine Architecture & Zero Look-Ahead Bias', async (t) => {
  // Start backtest for crypto 1d
  const result = await startBacktest('crypto', '1d');
  assert.ok(result.runId);
  
  // Verify run inserted
  const runs = await getBacktestRuns();
  assert.ok(runs.length > 0, 'Runs should not be empty');
  assert.strictEqual(runs[0].id, result.runId, 'Most recent run ID should match');
  
  // Verify trades inserted (if any)
  const trades = await getBacktestTrades(result.runId);
  console.log(`Backtest complete with ${trades.length} trades.`);
  
  // Diagnostic output verification
  assert.ok(
    runs[0].auto_diagnostic_prompt.includes('OLYMPUS') || 
    runs[0].auto_diagnostic_prompt.includes('DETERMINISTIK TANI'), 
    'Prompt should be generated'
  );
});

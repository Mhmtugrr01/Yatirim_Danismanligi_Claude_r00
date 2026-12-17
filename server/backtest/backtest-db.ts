import sqlite3 from 'sqlite3';
import path from 'path';
import { getOlympusEnv, resolveDatabasePath } from '../sqlite-db';

// Faz 1 Air-Gapped Environment Isolation
const env = getOlympusEnv();
const resolvedConfig = env === 'test' 
  ? resolveDatabasePath('test')
  : resolveDatabasePath('backtest');

const dbPath = resolvedConfig.dbPath;

export const backtestDb = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('[Backtest SQLite] Error opening isolated backtest database:', err.message);
  } else {
    console.log(`[Backtest SQLite Guard] 🛡️ Ortam: "${env}" | Bağlanılan DB: "${resolvedConfig.fileName}" (Air-Gapped)`);
  }
});

// Enable WAL for performance and reliability during heavy inserts
backtestDb.exec(`PRAGMA journal_mode = WAL;`);

// Initialize isolated backtest schema
backtestDb.exec(`
  CREATE TABLE IF NOT EXISTS backtest_runs (
    id TEXT PRIMARY KEY,
    timestamp INTEGER NOT NULL,
    target_asset_type TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    total_trades INTEGER NOT NULL DEFAULT 0,
    win_rate REAL NOT NULL DEFAULT 0,
    profit_factor REAL NOT NULL DEFAULT 0,
    max_drawdown REAL NOT NULL DEFAULT 0,
    sharpe_ratio REAL NOT NULL DEFAULT 0,
    in_sample_win_rate REAL NOT NULL DEFAULT 0,
    out_of_sample_win_rate REAL NOT NULL DEFAULT 0,
    trigger_breakdown TEXT,
    prev_run_id TEXT,
    delta_win_rate REAL DEFAULT 0,
    delta_max_drawdown REAL DEFAULT 0,
    regression_detected INTEGER DEFAULT 0,
    overfitting_detected INTEGER DEFAULT 0,
    auto_diagnostic_prompt TEXT
  );

  CREATE TABLE IF NOT EXISTS backtest_trades (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    direction TEXT NOT NULL,
    trigger_types TEXT NOT NULL,
    entry_price REAL NOT NULL,
    exit_price REAL NOT NULL,
    outcome TEXT NOT NULL,
    r_multiple REAL NOT NULL,
    duration_candles INTEGER NOT NULL,
    is_out_of_sample INTEGER DEFAULT 0,
    FOREIGN KEY(run_id) REFERENCES backtest_runs(id)
  );

  CREATE TABLE IF NOT EXISTS backtest_known_cases (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    symbol TEXT NOT NULL,
    expected_direction TEXT NOT NULL,
    expected_signal_window_start TEXT NOT NULL,
    timeframe TEXT DEFAULT '4h',
    user_note TEXT,
    last_result TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_backtest_trades_run_id ON backtest_trades(run_id);
`);

// Alter table migrations in case existing DB lacks new columns
try {
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN sharpe_ratio REAL NOT NULL DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN in_sample_win_rate REAL NOT NULL DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN out_of_sample_win_rate REAL NOT NULL DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN trigger_breakdown TEXT`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN prev_run_id TEXT`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN delta_win_rate REAL DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN delta_max_drawdown REAL DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN regression_detected INTEGER DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_runs ADD COLUMN overfitting_detected INTEGER DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_trades ADD COLUMN is_out_of_sample INTEGER DEFAULT 0`, () => {});
  backtestDb.run(`ALTER TABLE backtest_known_cases ADD COLUMN timeframe TEXT DEFAULT '4h'`, () => {});
} catch (e) {
  // Ignored if columns already exist
}

export function runAsync(sql: string, params: any[] = []): Promise<sqlite3.RunResult> {
  return new Promise((resolve, reject) => {
    backtestDb.run(sql, params, function (this: sqlite3.RunResult, err: Error | null) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

export function allAsync<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  return new Promise((resolve, reject) => {
    backtestDb.all(sql, params, (err: Error | null, rows: T[]) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
}

export function getAsync<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    backtestDb.get(sql, params, (err: Error | null, row: T) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

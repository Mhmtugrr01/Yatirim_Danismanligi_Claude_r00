import sqlite3 from 'sqlite3';
import path from 'path';
import fs from 'fs';
import { requireFinite } from './utils/integrity';

export type OlympusEnv = 'production' | 'test' | 'backtest';

export function getOlympusEnv(): OlympusEnv {
  const env = (process.env.OLYMPUS_ENV || (process.env.NODE_ENV === 'test' ? 'test' : 'production')).toLowerCase();
  if (env !== 'production' && env !== 'test' && env !== 'backtest') {
    throw new Error(`[FATAL ENVIRONMENT ERROR] Bilinmeyen OLYMPUS_ENV: "${env}". Kabul edilen ortamlar: production, test, backtest.`);
  }
  return env as OlympusEnv;
}

export function resolveDatabasePath(requestedEnv?: OlympusEnv): { env: OlympusEnv; dbPath: string; fileName: string } {
  const env = requestedEnv || getOlympusEnv();
  let fileName: string;
  if (env === 'production') {
    fileName = 'olympus.sqlite';
  } else if (env === 'test') {
    fileName = 'olympus_test.sqlite';
  } else if (env === 'backtest') {
    fileName = 'olympus_backtest.sqlite';
  } else {
    throw new Error(`[FATAL] Tanımsız ortam: ${env}`);
  }

  // Faz 1 Güvenlik Kalkanı: test veya backtest ortamında production dosyasına (olympus.sqlite) bağlanmak KESİNLİKLE YASAKTIR!
  if ((env === 'test' || env === 'backtest') && fileName === 'olympus.sqlite') {
    console.error(`[FATAL GUARD] OLYMPUS_ENV=${env} iken production DB (olympus.sqlite) açılamaz! Süreç derhal durduruluyor.`);
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), fileName);
  return { env, dbPath: resolved, fileName };
}

const currentDbConfig = resolveDatabasePath();
const dbPath = currentDbConfig.dbPath;

function createDbInstance(): sqlite3.Database {
  let instance: sqlite3.Database;

  const initTables = (targetDb: sqlite3.Database) => {
    const queries = [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS checkpoints (
        id TEXT PRIMARY KEY,
        symbol TEXT,
        agentName TEXT,
        status TEXT,
        dataPayload TEXT,
        timestamp INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS analysts (
        id TEXT PRIMARY KEY,
        name TEXT,
        leagueTier TEXT,
        eloScore INTEGER,
        winRate REAL,
        totalCalls INTEGER,
        lastUpdated INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS analyst_predictions (
        id TEXT PRIMARY KEY,
        analystId TEXT,
        symbol TEXT,
        direction TEXT,
        entryPrice REAL,
        targetPrice REAL,
        status TEXT,
        createdAt INTEGER,
        resolvedAt INTEGER,
        returnPct REAL
      )`,
      `CREATE TABLE IF NOT EXISTS scan_checkpoints (
        id TEXT PRIMARY KEY,
        scanType TEXT,
        lastProcessedSymbol TEXT,
        lastProcessedIndex INTEGER,
        totalSymbols INTEGER,
        status TEXT,
        updatedAt INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        signalId TEXT,
        type TEXT,
        payload TEXT,
        timestamp INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS rejected_signals (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        direction TEXT NOT NULL,
        stageDropped TEXT NOT NULL,
        reason TEXT NOT NULL,
        payload TEXT,
        timestamp INTEGER NOT NULL,
        isNearMiss INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS telegram_dedup (
        key TEXT PRIMARY KEY,
        timestamp INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS break_event_ledger (
        eventId TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        lineId TEXT NOT NULL,
        direction TEXT NOT NULL,
        state TEXT NOT NULL,
        firstTouchTime INTEGER NOT NULL,
        lastUpdateTime INTEGER NOT NULL,
        piercePrice REAL NOT NULL,
        pierceTime INTEGER NOT NULL,
        confirmedPrice REAL,
        confirmedTime INTEGER,
        retestPrice REAL,
        retestTime INTEGER,
        invalidationPrice REAL,
        failureReason TEXT,
        m15ConfirmationState TEXT NOT NULL,
        m15VolumeRatio REAL DEFAULT 0,
        m15PenetrationAtr REAL DEFAULT 0,
        retestCount INTEGER DEFAULT 0,
        maxFavorableExcursion REAL DEFAULT 0,
        maxAdverseExcursion REAL DEFAULT 0,
        eventPayload TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_break_ledger_lookup ON break_event_ledger (symbol, timeframe, lineId, state)`,
      `CREATE TABLE IF NOT EXISTS backtest_runs (
        run_id TEXT PRIMARY KEY,
        asset_class TEXT,
        started_at INTEGER,
        completed_at INTEGER,
        status TEXT,
        date_range_start TEXT,
        date_range_end TEXT,
        total_trades INTEGER,
        win_rate_pct REAL,
        profit_factor REAL,
        max_drawdown_pct REAL,
        sharpe_ratio REAL,
        is_robust INTEGER,
        in_sample_win_rate_pct REAL,
        out_sample_win_rate_pct REAL,
        error_message TEXT,
        engine_version TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS canonical_scan_evidence (
        scanId TEXT PRIMARY KEY,
        startedAt INTEGER NOT NULL,
        completedAt INTEGER NOT NULL,
        environment TEXT NOT NULL,
        scanType TEXT NOT NULL,
        universeCount INTEGER NOT NULL,
        providerHealthStatus TEXT NOT NULL,
        funnelStageCountsJson TEXT NOT NULL,
        rejectionHistogramJson TEXT NOT NULL,
        breakEventsCount INTEGER NOT NULL,
        m15ConfirmedEventsCount INTEGER NOT NULL,
        eligibleCandidatesCount INTEGER NOT NULL,
        curatedTop10Count INTEGER NOT NULL,
        engineVersion TEXT NOT NULL,
        configVersion TEXT NOT NULL,
        scanStatus TEXT NOT NULL,
        marketSilenceJustified INTEGER NOT NULL,
        fullEvidencePayloadJson TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_scan_evidence_time ON canonical_scan_evidence (completedAt DESC)`
    ];

    targetDb.serialize(() => {
      for (const query of queries) {
        targetDb.run(query, (err) => {
          if (err) {
            console.error('[SQLite] Error creating table:', err?.message || err);
            if (isCorruptError(err)) {
              resetCorruptDatabase();
            }
          }
        });
      }
      // Migration: Add forensic columns to break_event_ledger if table existed from earlier revision
      const forensicCols = [
        'ALTER TABLE break_event_ledger ADD COLUMN m15VolumeRatio REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN m15PenetrationAtr REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN retestCount INTEGER DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN maxFavorableExcursion REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN maxAdverseExcursion REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN h1VolumeRatio REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN h1ConfirmationTime INTEGER DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN h1ConfirmationPrice REAL DEFAULT 0',
        'ALTER TABLE break_event_ledger ADD COLUMN h1ConfirmationCandleId TEXT DEFAULT ""',
        'ALTER TABLE break_event_ledger ADD COLUMN h1ConfirmationState TEXT DEFAULT "UNCONFIRMED"',
        'ALTER TABLE canonical_scan_evidence ADD COLUMN h1ConfirmedEventsCount INTEGER DEFAULT 0'
      ];
      for (const colSql of forensicCols) {
        targetDb.run(colSql, () => {
          // Ignore error if column already exists
        });
      }
      // Idempotent Migration: Version 1 Initial Schema
      targetDb.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        [1, 'v1_initial_schema', Date.now()]
      );
    });
  };

  const openAndInit = (): sqlite3.Database => {
    const config = resolveDatabasePath();
    const database = new sqlite3.Database(config.dbPath, (err) => {
      if (err) {
        console.error('[SQLite] Connection error:', err);
      } else {
        console.log(`[SQLite Environment Guard] 🛡️ Aktif Ortam: "${config.env}" | Bağlanılan DB: "${config.fileName}"`);
      }
    });

    database.on('error', (err: any) => {
      console.error('[SQLite] Database error event:', err?.message || err);
      if (err && (err.code === 'SQLITE_CORRUPT' || String(err).includes('malformed'))) {
        resetCorruptDatabase();
      }
    });

    database.run('PRAGMA journal_mode = WAL;');
    database.run('PRAGMA busy_timeout = 5000;');

    initTables(database);
    return database;
  };

  instance = openAndInit();
  return instance;
}

export function resetCorruptDatabase(): sqlite3.Database {
  console.warn('[SQLite] Attempting database reset due to disk corruption...');
  try {
    if (db) {
      db.close();
    }
  } catch (e) {
    // Ignore close errors
  }

  try {
    if (fs.existsSync(dbPath)) {
      const backupPath = `${dbPath}.corrupt.${Date.now()}`;
      fs.renameSync(dbPath, backupPath);
      console.log(`[SQLite] Corrupted DB backed up to ${backupPath}`);
    }
  } catch (e) {
    try {
      if (fs.existsSync(dbPath)) {
        fs.unlinkSync(dbPath);
        console.log('[SQLite] Corrupted DB deleted.');
      }
    } catch (err) {
      console.error('[SQLite] Failed to delete corrupted DB:', err);
    }
  }

  db = createDbInstance();
  return db;
}

export let db: sqlite3.Database = createDbInstance();

function isCorruptError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || err);
  return err.code === 'SQLITE_CORRUPT' || msg.includes('malformed') || msg.includes('corrupt');
}

// Async Wrapper helper with auto-recovery
export function runAsync(sql: string, params: any[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) {
        if (isCorruptError(err)) {
          console.error('[SQLite] Corrupt error detected in runAsync. Resetting DB and retrying...');
          resetCorruptDatabase();
          db.run(sql, params, function (retryErr) {
            if (retryErr) reject(retryErr);
            else resolve();
          });
        } else {
          reject(err);
        }
      } else {
        resolve();
      }
    });
  });
}

// Async Wrapper helper with auto-recovery
export function allAsync<T>(sql: string, params: any[] = []): Promise<T[]> {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        if (isCorruptError(err)) {
          console.error('[SQLite] Corrupt error detected in allAsync. Resetting DB and retrying...');
          resetCorruptDatabase();
          db.all(sql, params, (retryErr, retryRows) => {
            if (retryErr) reject(retryErr);
            else resolve((retryRows || []) as T[]);
          });
        } else {
          reject(err);
        }
      } else {
        resolve((rows || []) as T[]);
      }
    });
  });
}

let checkpointSeq = 0;
export async function saveScanCheckpoint(symbol: string, status: string, payload: string = ''): Promise<void> {
  checkpointSeq = (checkpointSeq + 1) % 1000000;
  const id = `chk-${Date.now()}-${checkpointSeq.toString(36)}`;
  await runAsync(
    `INSERT INTO checkpoints (id, symbol, agentName, status, dataPayload, timestamp) VALUES (?, ?, ?, ?, ?, ?)`,
    [id, symbol, 'SCANNER', status, payload, Date.now()]
  );
}

export async function clearAllScanCheckpoints(): Promise<void> {
  await runAsync(`DELETE FROM checkpoints`);
  await runAsync(`DELETE FROM scan_checkpoints`);
}

export async function getScanCheckpoints(): Promise<any[]> {
  return await allAsync<any>(`SELECT * FROM checkpoints ORDER BY timestamp DESC`);
}



export async function insertBacktestRun(run: any): Promise<void> {
  await runAsync(
    `INSERT OR REPLACE INTO backtest_runs (
      run_id, asset_class, started_at, completed_at, status, date_range_start,
      date_range_end, total_trades, win_rate_pct, profit_factor, max_drawdown_pct,
      sharpe_ratio, is_robust, in_sample_win_rate_pct, out_sample_win_rate_pct,
      error_message, engine_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      run.run_id, run.asset_class, run.started_at, run.completed_at, run.status,
      run.date_range_start, run.date_range_end, run.total_trades, run.win_rate_pct,
      run.profit_factor, run.max_drawdown_pct, run.sharpe_ratio, run.is_robust ? 1 : 0,
      run.in_sample_win_rate_pct, run.out_sample_win_rate_pct, run.error_message,
      run.engine_version
    ]
  );
}

export async function getBacktestHistory(assetClass?: string, limit: number = 50): Promise<any[]> {
  let query = `SELECT * FROM backtest_runs`;
  let params: any[] = [];
  
  if (assetClass) {
    query += ` WHERE asset_class = ?`;
    params.push(assetClass);
  }
  
  query += ` ORDER BY started_at DESC LIMIT ?`;
  params.push(limit);

  const rows = await allAsync<any>(query, params);
  return rows.map(r => ({
    ...r,
    is_robust: Boolean(r.is_robust)
  }));
}

export async function getBacktestRunById(runId: string): Promise<any | null> {
  const rows = await allAsync<any>(`SELECT * FROM backtest_runs WHERE run_id = ?`, [runId]);
  if (rows.length === 0) return null;
  return {
    ...rows[0],
    is_robust: Boolean(rows[0].is_robust)
  };
}

export async function clearBacktestRuns(): Promise<void> {
  await runAsync(`DELETE FROM backtest_runs`);
}


// ============================================================================
// FAZ 6: BREAK EVENT LEDGER INTERFACES & HELPER METHODS
// ============================================================================
export interface BreakEventLedgerRow {
  eventId: string;
  symbol: string;
  timeframe: string;
  lineId: string;
  direction: string;
  state: string;
  firstTouchTime: number;
  lastUpdateTime: number;
  piercePrice: number;
  pierceTime: number;
  confirmedPrice: number | null;
  confirmedTime: number | null;
  retestPrice: number | null;
  retestTime: number | null;
  invalidationPrice: number | null;
  failureReason: string | null;
  m15ConfirmationState: string;
  m15VolumeRatio?: number | null;
  m15PenetrationAtr?: number | null;
  retestCount?: number | null;
  maxFavorableExcursion?: number | null;
  maxAdverseExcursion?: number | null;
  eventPayload: string;
}

let dbTransactionLock: Promise<void> = Promise.resolve();

export async function insertBreakEventRecord(event: BreakEventLedgerRow): Promise<void> {
  // CRITICAL ATOMICITY & CONCURRENCY DISCIPLINE (SERIALIZED BEGIN IMMEDIATE TRANSACTION):
  // Chain through promise queue so concurrent multi-TF calls cannot interleave raw BEGIN/COMMIT commands.
  const releaseLock = dbTransactionLock;
  let nextResolve!: () => void;
  dbTransactionLock = new Promise<void>((resolve) => {
    nextResolve = resolve;
  });

  await releaseLock;

  try {
    // 1. Terminal states (FAILED, FAKEOUT_REJECTED, MATURE) are immutable historical quarantine.
    //    If an event is already terminal, it can NEVER be overwritten or regressed.
    // 2. Immediate transaction locks write mutex immediately to prevent race conditions across parallel ticks.
    await runAsync("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const existingRows = await allAsync<{ state: string }>(
        `SELECT state FROM break_event_ledger WHERE eventId = ?`,
        [event.eventId]
      );

      if (existingRows && existingRows.length > 0) {
        const currentState = existingRows[0].state;
        const isTerminal = currentState === "FAILED" || currentState === "FAKEOUT_REJECTED" || currentState === "MATURE";
        if (isTerminal && currentState !== event.state) {
          throw new Error(
            `[FATAL IMMUTABILITY VIOLATION] Event ${event.eventId} is already in terminal state "${currentState}". Overwrite with "${event.state}" is strictly forbidden.`
          );
        }
      }

      await runAsync(
        `INSERT INTO break_event_ledger (
          eventId, symbol, timeframe, lineId, direction, state,
          firstTouchTime, lastUpdateTime, piercePrice, pierceTime,
          confirmedPrice, confirmedTime, retestPrice, retestTime,
          invalidationPrice, failureReason, m15ConfirmationState,
          m15VolumeRatio, m15PenetrationAtr, retestCount,
          maxFavorableExcursion, maxAdverseExcursion, eventPayload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(eventId) DO UPDATE SET
          state = excluded.state,
          lastUpdateTime = excluded.lastUpdateTime,
          piercePrice = excluded.piercePrice,
          pierceTime = excluded.pierceTime,
          confirmedPrice = excluded.confirmedPrice,
          confirmedTime = excluded.confirmedTime,
          retestPrice = excluded.retestPrice,
          retestTime = excluded.retestTime,
          invalidationPrice = excluded.invalidationPrice,
          failureReason = excluded.failureReason,
          m15ConfirmationState = excluded.m15ConfirmationState,
          m15VolumeRatio = excluded.m15VolumeRatio,
          m15PenetrationAtr = excluded.m15PenetrationAtr,
          retestCount = excluded.retestCount,
          maxFavorableExcursion = excluded.maxFavorableExcursion,
          maxAdverseExcursion = excluded.maxAdverseExcursion,
          eventPayload = excluded.eventPayload
        WHERE break_event_ledger.state NOT IN ('FAILED', 'FAKEOUT_REJECTED', 'MATURE')
           OR break_event_ledger.state = excluded.state`,
        [
          event.eventId,
          event.symbol,
          event.timeframe,
          event.lineId,
          event.direction,
          event.state,
          event.firstTouchTime,
          event.lastUpdateTime,
          event.piercePrice,
          event.pierceTime,
          event.confirmedPrice,
          event.confirmedTime,
          event.retestPrice,
          event.retestTime,
          event.invalidationPrice,
          event.failureReason,
          event.m15ConfirmationState,
          requireFinite(event.m15VolumeRatio, 'm15VolumeRatio'),
          requireFinite(event.m15PenetrationAtr, 'm15PenetrationAtr'),
          requireFinite(event.retestCount, 'retestCount'),
          requireFinite(event.maxFavorableExcursion, 'maxFavorableExcursion'),
          requireFinite(event.maxAdverseExcursion, 'maxAdverseExcursion'),
          event.eventPayload
        ]
      );

      await runAsync("COMMIT;");
    } catch (err) {
      try {
        await runAsync("ROLLBACK;");
      } catch (rbErr) {
        // ignore rollback err
      }
      throw err;
    }
  } finally {
    nextResolve();
  }
}

export async function getActiveBreakEvent(
  symbol: string,
  timeframe: string,
  lineId: string
): Promise<BreakEventLedgerRow | null> {
  const rows = await allAsync<BreakEventLedgerRow>(
    `SELECT * FROM break_event_ledger 
     WHERE symbol = ? AND timeframe = ? AND lineId = ? 
       AND state NOT IN ('FAKEOUT_REJECTED', 'FAILED', 'MATURE')
     ORDER BY lastUpdateTime DESC LIMIT 1`,
    [symbol, timeframe, lineId]
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getBreakEventById(eventId: string): Promise<BreakEventLedgerRow | null> {
  const rows = await allAsync<BreakEventLedgerRow>(
    `SELECT * FROM break_event_ledger WHERE eventId = ?`,
    [eventId]
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getAllBreakEvents(symbol?: string): Promise<BreakEventLedgerRow[]> {
  if (symbol) {
    return await allAsync<BreakEventLedgerRow>(
      `SELECT * FROM break_event_ledger WHERE symbol = ? ORDER BY lastUpdateTime DESC`,
      [symbol]
    );
  }
  return await allAsync<BreakEventLedgerRow>(
    `SELECT * FROM break_event_ledger ORDER BY lastUpdateTime DESC`
  );
}

export async function clearBreakEventLedger(): Promise<void> {
  await runAsync(`DELETE FROM break_event_ledger`);
}

export interface CanonicalScanEvidenceRow {
  scanId: string;
  startedAt: number;
  completedAt: number;
  environment: string;
  scanType: string;
  universeCount: number;
  providerHealthStatus: string;
  funnelStageCountsJson: string;
  rejectionHistogramJson: string;
  breakEventsCount: number;
  m15ConfirmedEventsCount: number;
  h1ConfirmedEventsCount?: number;
  eligibleCandidatesCount: number;
  curatedTop10Count: number;
  engineVersion: string;
  configVersion: string;
  scanStatus: string;
  marketSilenceJustified: number;
  fullEvidencePayloadJson: string;
}

export async function insertScanEvidenceRecord(evidence: CanonicalScanEvidenceRow): Promise<void> {
  await runAsync(
    `INSERT INTO canonical_scan_evidence (
      scanId, startedAt, completedAt, environment, scanType, universeCount,
      providerHealthStatus, funnelStageCountsJson, rejectionHistogramJson,
      breakEventsCount, m15ConfirmedEventsCount, eligibleCandidatesCount,
      curatedTop10Count, engineVersion, configVersion, scanStatus,
      marketSilenceJustified, fullEvidencePayloadJson
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(scanId) DO UPDATE SET
      completedAt = excluded.completedAt,
      scanStatus = excluded.scanStatus,
      funnelStageCountsJson = excluded.funnelStageCountsJson,
      rejectionHistogramJson = excluded.rejectionHistogramJson,
      eligibleCandidatesCount = excluded.eligibleCandidatesCount,
      curatedTop10Count = excluded.curatedTop10Count,
      fullEvidencePayloadJson = excluded.fullEvidencePayloadJson`,
    [
      evidence.scanId,
      evidence.startedAt,
      evidence.completedAt,
      evidence.environment,
      evidence.scanType,
      evidence.universeCount,
      evidence.providerHealthStatus,
      evidence.funnelStageCountsJson,
      evidence.rejectionHistogramJson,
      evidence.breakEventsCount,
      evidence.m15ConfirmedEventsCount,
      evidence.eligibleCandidatesCount,
      evidence.curatedTop10Count,
      evidence.engineVersion,
      evidence.configVersion,
      evidence.scanStatus,
      evidence.marketSilenceJustified,
      evidence.fullEvidencePayloadJson
    ]
  );
}

export async function getLatestScanEvidence(): Promise<CanonicalScanEvidenceRow | null> {
  const rows = await allAsync<CanonicalScanEvidenceRow>(
    `SELECT * FROM canonical_scan_evidence ORDER BY completedAt DESC LIMIT 1`
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getScanEvidenceById(scanId: string): Promise<CanonicalScanEvidenceRow | null> {
  const rows = await allAsync<CanonicalScanEvidenceRow>(
    `SELECT * FROM canonical_scan_evidence WHERE scanId = ?`,
    [scanId]
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function clearScanEvidenceTable(): Promise<void> {
  await runAsync(`DELETE FROM canonical_scan_evidence`);
}

import { Worker } from 'worker_threads';
import path from 'path';
import crypto from 'crypto';
import { backtestDb, allAsync, getAsync, runAsync } from './backtest-db';
import { runKnownCasesInternal, runBacktestInternal, generateKnownCasesAiDirective } from './backtest-worker';

export const DEFAULT_KNOWN_CASES = [
  {
    id: 'kc-1',
    symbol: 'BTCUSDT',
    expected_direction: 'LONG',
    expected_signal_window_start: '2024-01-23',
    timeframe: '4h',
    user_note: 'ETF onayı sonrası $38.5k likidite süpürmesi ve 4H CHOCH yükseliş başlangıcı'
  },
  {
    id: 'kc-2',
    symbol: 'ETHUSDT',
    expected_direction: 'SHORT',
    expected_signal_window_start: '2024-03-12',
    timeframe: '4h',
    user_note: '$4,090 zirvesinde RSI düşüş uyumsuzluğu ve 4H gövde altı kırılım'
  },
  {
    id: 'kc-3',
    symbol: 'NVDA',
    expected_direction: 'LONG',
    expected_signal_window_start: '2024-04-19',
    timeframe: '1d',
    user_note: '$760 dip likidite süpürmesi ve günlük yükseliş yapısı dönüşü'
  },
  {
    id: 'kc-4',
    symbol: 'THYAO.IS',
    expected_direction: 'LONG',
    expected_signal_window_start: '2024-05-10',
    timeframe: '1d',
    user_note: 'BIST güçlü trend dönüşü ve günlük FVG retest'
  },
  {
    id: 'kc-5',
    symbol: 'SOLUSDT',
    expected_direction: 'NONE',
    expected_signal_window_start: '2024-02-15',
    timeframe: '4h',
    user_note: 'Kontrol Vakası: Yatay testere piyasası, sinyal üretilmemeli (False Positive engeli)'
  }
];

export async function getKnownCasesFromDb(): Promise<any[]> {
  const rows = await allAsync('SELECT * FROM backtest_known_cases ORDER BY created_at ASC');
  if (rows && rows.length > 0) {
    return rows;
  }
  // Eğer veritabanı boşsa varsayılan 5 gerçek vakayı tohumla
  for (const kc of DEFAULT_KNOWN_CASES) {
    await runAsync(
      'INSERT INTO backtest_known_cases (id, symbol, expected_direction, expected_signal_window_start, timeframe, user_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [kc.id, kc.symbol, kc.expected_direction, kc.expected_signal_window_start, kc.timeframe, kc.user_note, Date.now()]
    );
  }
  return await allAsync('SELECT * FROM backtest_known_cases ORDER BY created_at ASC');
}

let idCounter = 0;
export async function saveKnownCaseToDb(data: {
  symbol: string;
  expected_direction: string;
  expected_signal_window_start: string;
  timeframe?: string;
  user_note?: string;
}): Promise<any> {
  idCounter = (idCounter + 1) % 1000000;
  const id = `kc-${Date.now()}-${idCounter.toString(36)}`;
  await runAsync(
    'INSERT INTO backtest_known_cases (id, symbol, expected_direction, expected_signal_window_start, timeframe, user_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      id,
      data.symbol.trim().toUpperCase(),
      data.expected_direction,
      data.expected_signal_window_start,
      data.timeframe || '4h',
      data.user_note || '',
      Date.now()
    ]
  );
  return { id, ...data };
}

export async function deleteKnownCaseFromDb(id: string): Promise<void> {
  await runAsync('DELETE FROM backtest_known_cases WHERE id = ?', [id]);
}

export async function startBacktest(assetType: string, timeframe: string = '1d'): Promise<any> {
  // Directly run via internal worker function to guarantee zero worker-thread IPC timeouts
  idCounter = (idCounter + 1) % 1000000;
  const runId = `br-${Date.now()}-${idCounter.toString(36)}`;
  return await runBacktestInternal({ runId, assetType, timeframe });
}

export async function getBacktestRuns(limit: number = 20): Promise<any[]> {
  return await allAsync('SELECT * FROM backtest_runs ORDER BY timestamp DESC LIMIT ?', [limit]);
}

export async function getBacktestTrades(runId: string): Promise<any[]> {
  return await allAsync('SELECT * FROM backtest_trades WHERE run_id = ? ORDER BY rowid ASC', [runId]);
}

export async function clearAllBacktestData(): Promise<void> {
  await runAsync('DELETE FROM backtest_trades');
  await runAsync('DELETE FROM backtest_runs');
}

export async function runKnownCasesValidation(cases?: any[]): Promise<{ results: any[]; count: number; autoDiagnosticPrompt: string }> {
  try {
    const targetCases = cases && cases.length > 0 ? cases : await getKnownCasesFromDb();
    const results = await runKnownCasesInternal(targetCases);
    const autoDiagnosticPrompt = generateKnownCasesAiDirective(results);
    return { results, count: results.length, autoDiagnosticPrompt };
  } catch (err: any) {
    console.error('[runKnownCasesValidation Error]:', err);
    throw err;
  }
}


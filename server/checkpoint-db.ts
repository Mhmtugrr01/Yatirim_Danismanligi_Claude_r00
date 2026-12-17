import { runAsync, allAsync } from './sqlite-db';

export interface AgentCheckpoint {
  id: string; // symbol_agent_date
  symbol: string;
  agentName: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  dataPayload?: any;
  timestamp: number;
}

let checkpointStore: Map<string, AgentCheckpoint> = new Map();

// Load initial state asynchronously
export async function loadCheckpointsFromDb() {
  try {
    const rows = await allAsync<any>('SELECT * FROM checkpoints');
    checkpointStore.clear();
    for (const row of rows) {
      checkpointStore.set(row.id, {
        id: row.id,
        symbol: row.symbol,
        agentName: row.agentName,
        status: row.status,
        dataPayload: row.dataPayload ? JSON.parse(row.dataPayload) : undefined,
        timestamp: row.timestamp
      });
    }
  } catch (error) {
    console.error('[Checkpoint DB] Load Error:', error);
  }
}

export async function saveCheckpoint(symbol: string, agentName: string, status: 'PENDING' | 'COMPLETED' | 'FAILED', dataPayload?: any) {
  const id = `${symbol}_${agentName}`; // Overwrite previous status for this run
  const timestamp = Date.now();
  
  checkpointStore.set(id, {
    id,
    symbol,
    agentName,
    status,
    dataPayload,
    timestamp
  });

  try {
    await runAsync(
      'INSERT OR REPLACE INTO checkpoints (id, symbol, agentName, status, dataPayload, timestamp) VALUES (?, ?, ?, ?, ?, ?)',
      [id, symbol, agentName, status, dataPayload ? JSON.stringify(dataPayload) : null, timestamp]
    );
  } catch (err) {
    console.error('[Checkpoint DB] Write Error:', err);
  }
}

export async function getCheckpoint(symbol: string, agentName: string): Promise<AgentCheckpoint | undefined> {
  const id = `${symbol}_${agentName}`;
  const cp = checkpointStore.get(id);
  
  // Optional: expire checkpoint after 24h
  if (cp && Date.now() - cp.timestamp > 86400000) {
    return undefined;
  }
  return cp;
}

export async function clearAllCheckpoints() {
  checkpointStore.clear();
  try {
    await runAsync('DELETE FROM checkpoints');
    console.log('[Checkpoint DB] All checkpoints cleared for new scan cycle (SQLite).');
  } catch (err) {
    console.error('[Checkpoint DB] Clear Error:', err);
  }
}

export async function clearCheckpointsForSymbol(symbol: string) {
  for (const key of checkpointStore.keys()) {
    if (key.startsWith(`${symbol}_`)) {
      checkpointStore.delete(key);
    }
  }
  try {
    await runAsync('DELETE FROM checkpoints WHERE symbol = ?', [symbol]);
  } catch (err) {
    console.error('[Checkpoint DB] Clear Symbol Error:', err);
  }
}


import { sendTelegramNotification, sendTelegramSignalUpgrade, sendTelegramTrimExit, sendTelegramUpdate } from './telegram';
import { SignalOpportunity, TrackedPerformance, FunnelStatistics, SignalStatus, RotationEvent, RejectedSignalRecord } from './types';
import { runAsync, allAsync } from './sqlite-db';
import { D, formatDec } from './utils/math';
import { optionalFinite, requireFinite } from './utils/integrity';
import { v4 as uuidv4 } from 'uuid';

export function normalizeSymbol(sym: string): string {
  if (!sym) return '';
  return sym.trim().toUpperCase().replace(/\.IS$/, '');
}

export type SignalEventType = 
  | 'SIGNAL_GENERATED' 
  | 'ENTRY_TRIGGERED' 
  | 'SL_HIT' 
  | 'TP1_HIT' 
  | 'TP2_HIT' 
  | 'TP3_HIT' 
  | 'INVALIDATED' 
  | 'CLOSED_BY_REVERSAL' 
  | 'UPGRADED'
  | 'RADAR_EVICTED'
  | 'CLOSED_BY_SWAP'
  | 'ROTATED_OUT';

export interface SignalEvent {
  id: string; // uuid
  signalId: string;
  type: SignalEventType;
  payload: any;
  timestamp: number;
}

// Memory store of all events
let eventStore: SignalEvent[] = [];
let cachedOpportunities: SignalOpportunity[] = [];
let isCacheValid = false;
let rotationHistory: RotationEvent[] = [];
let rejectedSignalStore: RejectedSignalRecord[] = [];
// Live pricing and runtime state overrides (RAM only - prevents pseudo-event pollution)
const liveStateMap = new Map<string, {
  currentPrice?: number;
  currentReturn?: number;
  invalidationLevel?: number;
  currentUsdTryRate?: number;
}>();

export function updateLiveState(signalId: string, updates: { currentPrice?: number, currentReturn?: number, currentUsdTryRate?: number }) {
  const existing = liveStateMap.get(signalId) || {};
  liveStateMap.set(signalId, { ...existing, ...updates });
  isCacheValid = false;
}

export function addRotationEvents(events: RotationEvent[]) {
  for (const ev of events) {
    if (!rotationHistory.some(r => r.id === ev.id)) {
      rotationHistory.unshift(ev);
    }
    // GÖREV 2.3: Rotasyonla elenen varlığın ROTATED_OUT durumunu ve olayını kaydet
    const existing = cachedOpportunities.find(s => s.symbol === ev.evictedSymbol && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status));
    if (existing) {
      existing.status = 'ROTATED_OUT';
      existing.isCuratedTop10 = false;
      existing.evictedAt = ev.timestamp;
      existing.evictionReason = ev.reason;
      existing.swappedWithSymbol = ev.newSymbol;
      eventStore.push({
        id: uuidv4(),
        signalId: existing.id,
        type: 'ROTATED_OUT',
        payload: {
          evictedSymbol: ev.evictedSymbol,
          evictedScore: ev.evictedScore,
          newSymbol: ev.newSymbol,
          newScore: ev.newScore,
          scoreDelta: ev.scoreDelta,
          reason: ev.reason
        },
        timestamp: ev.timestamp
      });
    }
  }
  if (rotationHistory.length > 50) {
    rotationHistory = rotationHistory.slice(0, 50);
  }
  isCacheValid = false;
}

export function getRotationHistory(): RotationEvent[] {
  return [...rotationHistory];
}

const persistedEventIds = new Set<string>();

// Load initial state asynchronously
export async function loadEventsFromDb() {
  try {
    const rows = await allAsync<any>('SELECT * FROM events ORDER BY timestamp ASC');
    rows.forEach(r => persistedEventIds.add(r.id));
    eventStore = rows.map(row => ({
      id: row.id,
      signalId: row.signalId,
      type: row.type as SignalEventType,
      payload: row.payload ? JSON.parse(row.payload) : {},
      timestamp: row.timestamp
    }));

    // FAZ 11: Dedicated isolation of rejected and near-miss records
    const rejRows = await allAsync<any>('SELECT * FROM rejected_signals ORDER BY timestamp DESC LIMIT 500').catch(() => []);
    rejectedSignalStore = (rejRows || []).map(r => ({
      id: r.id,
      symbol: r.symbol,
      direction: r.direction,
      stageDropped: r.stageDropped,
      reason: r.reason,
      strengths: r.payload ? JSON.parse(r.payload) : {},
      timestamp: r.timestamp,
      isNearMiss: Boolean(r.isNearMiss)
    }));

    isCacheValid = false;
    getSignalsStore();
  } catch (error) {
    console.error('[Signal DB] Load Error:', error);
  }
}

export async function clearAllSignalsAndEvents(): Promise<void> {
  eventStore = [];
  cachedOpportunities = [];
  rotationHistory = [];
  rejectedSignalStore = [];
  persistedEventIds.clear();
  liveStateMap.clear();
  isCacheValid = true;
  await runAsync('DELETE FROM events');
  await runAsync('DELETE FROM rejected_signals').catch(() => {});
  await runAsync('DELETE FROM checkpoints');
  await runAsync('DELETE FROM scan_checkpoints');
  await runAsync('DELETE FROM telegram_dedup').catch(() => {});
  lastFunnelStats = {
    totalAssetsScreened: 0,
    droppedAtVolumeThreshold: 0,
    droppedAtMtfMismatch: 0,
    droppedAtMissingMandatoryCriteria: 0,
    droppedAtFundamentalVeto: 0,
    droppedAtLowPotentialReturn: 0,
    qualifiedOpportunitiesCount: 0,
    clusteredThemesCount: 0,
    eliminatedAssets: []
  };
  console.log('[Signal DB] 🧹 All historical signals, events, and rotations have been cleanly reset.');
}

async function flushToDiskAsync() {
  const unpersisted = eventStore.filter(e => !persistedEventIds.has(e.id));
  if (unpersisted.length === 0) return;
  for (const event of unpersisted) {
    try {
      await runAsync(
        'INSERT OR IGNORE INTO events (id, signalId, type, payload, timestamp) VALUES (?, ?, ?, ?, ?)',
        [event.id, event.signalId, event.type, JSON.stringify(event.payload), event.timestamp]
      );
      persistedEventIds.add(event.id);
    } catch (err) {
      console.error('[Signal DB] Write Error:', err);
    }
  }
}

export function formatDateTr(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${day}.${month}.${year} ${hours}:${minutes}`;
}

export function formatDurationTr(createdAt: number, closedAt?: number): string {
  const end = closedAt || Date.now();
  const diffMs = Math.max(0, end - createdAt);
  const totalHours = Math.floor(diffMs / 3600000);
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;

  let durationText = '';
  if (days >= 1) {
    durationText = remHours > 0 ? `${days}g ${remHours}s` : `${days}g`;
  } else if (totalHours >= 1) {
    durationText = `${totalHours}s`;
  } else {
    durationText = '<1s';
  }

  return closedAt ? durationText : `Canlı (${durationText})`;
}

export function getEventHistory(): SignalEvent[] {
  return [...eventStore];
}

export async function getEventsBySignalId(signalId: string): Promise<SignalEvent[]> {
  try {
    const rows = await allAsync<any>('SELECT * FROM events WHERE signalId = ? ORDER BY timestamp ASC', [signalId]);
    if (rows && rows.length > 0) {
      return rows.map(row => ({
        id: row.id,
        signalId: row.signalId,
        type: row.type as SignalEventType,
        payload: row.payload ? JSON.parse(row.payload) : {},
        timestamp: row.timestamp
      }));
    }
  } catch (err) {
    console.error('[Signal DB] getEventsBySignalId DB Error:', err);
  }
  return eventStore.filter(e => e.signalId === signalId).sort((a, b) => a.timestamp - b.timestamp);
}

export async function resetSignalDatabase(): Promise<void> {
  eventStore = [];
  cachedOpportunities = [];
  isCacheValid = false;
  try {
    await runAsync('DELETE FROM events');
  } catch (err) {
    console.error('[Signal DB] Reset Error:', err);
  }
}

// Event Sourced Ledger Reducer
function rebuildStateFromEvents(): SignalOpportunity[] {
  const signalMap = new Map<string, SignalOpportunity>();

  // Sort events chronologically just in case
  const sortedEvents = [...eventStore].sort((a, b) => a.timestamp - b.timestamp);

  for (const event of sortedEvents) {
    if (event.type === 'SIGNAL_GENERATED') {
      signalMap.set(event.signalId, { 
        ...event.payload, 
        id: event.signalId, 
        status: event.payload.status || 'ACTIVE', 
        createdAt: event.payload.createdAt || event.timestamp, 
        createdAtFormatted: formatDateTr(event.payload.createdAt || event.timestamp) 
      });
    } else {
      const sig = signalMap.get(event.signalId);
      if (!sig) continue; // orphaned event

      if (event.type === 'ENTRY_TRIGGERED') {
        sig.status = 'ACTIVE';
        if (event.payload?.initialPrice !== undefined) sig.initialPrice = event.payload.initialPrice;
        if (event.payload?.activatedAt !== undefined) sig.activatedAt = event.payload.activatedAt;
      } else if (event.type === 'SL_HIT' || event.type === 'INVALIDATED' || event.type === 'CLOSED_BY_REVERSAL') {
        if (event.type === 'SL_HIT') sig.status = 'SL_HIT';
        else if (event.type === 'CLOSED_BY_REVERSAL') sig.status = 'CLOSED_BY_REVERSAL';
        else sig.status = 'INVALIDATED';
        
        sig.closedAt = event.timestamp;
        if (event.payload?.exitPrice !== undefined) sig.exitPrice = event.payload.exitPrice;
        if (event.payload?.exitUsdTryRate !== undefined) sig.exitUsdTryRate = event.payload.exitUsdTryRate;
        sig.realizedRR = event.payload?.realizedRR !== undefined ? event.payload.realizedRR : (event.type === 'SL_HIT' ? -1.0 : 0);
        if (event.payload?.holdingDurationHours !== undefined) sig.holdingDurationHours = event.payload.holdingDurationHours;
        if (event.payload?.invalidationReason !== undefined) sig.invalidationReason = event.payload.invalidationReason;
        sig.elapsedActiveTimeStr = formatDurationTr(sig.createdAt, sig.closedAt);
      } else if (event.type === 'TP1_HIT' || event.type === 'TP2_HIT' || event.type === 'TP3_HIT') {
        if (event.type === 'TP1_HIT') sig.status = 'HIT_T1';
        else if (event.type === 'TP2_HIT') sig.status = 'HIT_T2';
        else if (event.type === 'TP3_HIT') sig.status = 'HIT_T3';

        // Kazanan pozisyon bağışıklığı (Immune to Eviction / SWAP)
        sig.isProtectedWinningTrade = true;

        if (event.type === 'TP3_HIT') {
           sig.closedAt = event.timestamp;
        }
        if (event.payload?.exitPrice !== undefined) sig.exitPrice = event.payload.exitPrice;
        if (event.payload?.exitUsdTryRate !== undefined) sig.exitUsdTryRate = event.payload.exitUsdTryRate;
        if (event.payload?.realizedRR !== undefined) sig.realizedRR = event.payload.realizedRR;
        if (event.payload?.holdingDurationHours !== undefined) sig.holdingDurationHours = event.payload.holdingDurationHours;
        sig.elapsedActiveTimeStr = formatDurationTr(sig.createdAt, sig.closedAt);
      } else if (event.type === 'ROTATED_OUT' || event.type === 'RADAR_EVICTED') {
        sig.status = 'ROTATED_OUT';
        sig.isCuratedTop10 = false;
        sig.evictedAt = event.timestamp;
        if (event.payload?.reason) sig.evictionReason = event.payload.reason;
        if (event.payload?.newSymbol) sig.swappedWithSymbol = event.payload.newSymbol;
      } else if (event.type === 'CLOSED_BY_SWAP') {
        sig.status = 'CLOSED';
        sig.closedAt = event.timestamp;
        if (event.payload?.exitPrice !== undefined) sig.exitPrice = event.payload.exitPrice;
        if (event.payload?.exitUsdTryRate !== undefined) sig.exitUsdTryRate = event.payload.exitUsdTryRate;
        if (event.payload?.realizedRR !== undefined) sig.realizedRR = event.payload.realizedRR;
        if (event.payload?.reason) sig.evictionReason = event.payload.reason;
        if (event.payload?.newSymbol) sig.swappedWithSymbol = event.payload.newSymbol;
        sig.elapsedActiveTimeStr = formatDurationTr(sig.createdAt, sig.closedAt);
      } else if (event.type === 'UPGRADED') {
        if (event.payload) {
          if (event.payload.entryZone) sig.entryZone = event.payload.entryZone;
          if (event.payload.targets) sig.targets = event.payload.targets;
          if (event.payload.invalidationLevel !== undefined) sig.invalidationLevel = event.payload.invalidationLevel;
          if (event.payload.overallScore !== undefined) sig.overallScore = event.payload.overallScore;
          if (event.payload.primaryTimeframe) sig.primaryTimeframe = event.payload.primaryTimeframe;
          if (event.payload.riskRewardRatio !== undefined) sig.riskRewardRatio = event.payload.riskRewardRatio;
          if (event.payload.currentPrice !== undefined) sig.currentPrice = event.payload.currentPrice;
          if (event.payload.updatedAt) sig.updatedAt = event.payload.updatedAt;
          if (event.payload.previousValues) sig.previousValues = event.payload.previousValues;
          if (event.payload.quantProof) sig.quantProof = event.payload.quantProof;
          if (event.payload.quantDetails) sig.quantDetails = event.payload.quantDetails;
          if (event.payload.indicators) sig.indicators = event.payload.indicators;
          if (event.payload.rsiDivergenceProof) sig.rsiDivergenceProof = event.payload.rsiDivergenceProof;
          if (event.payload.coreCriteriaMet) sig.coreCriteriaMet = event.payload.coreCriteriaMet;
          if (event.payload.macroConfirmation) sig.macroConfirmation = event.payload.macroConfirmation;
          if (event.payload.historicalSimilarity) sig.historicalSimilarity = event.payload.historicalSimilarity;
          if (event.payload.executiveSummaryTr) sig.executiveSummaryTr = event.payload.executiveSummaryTr;
          if (event.payload.orchestratorSynthesis) sig.orchestratorSynthesis = event.payload.orchestratorSynthesis;
          if (event.payload.confidenceLabel) sig.confidenceLabel = event.payload.confidenceLabel;
          if (event.payload.clusterThemeId) sig.clusterThemeId = event.payload.clusterThemeId;
          if (event.payload.relativeStrengthRank !== undefined) sig.relativeStrengthRank = event.payload.relativeStrengthRank;
          if (event.payload.isCuratedTop10 !== undefined) sig.isCuratedTop10 = event.payload.isCuratedTop10;
          if (event.payload.curatorRank !== undefined) sig.curatorRank = event.payload.curatorRank;
          if (event.payload.curatorScore !== undefined) sig.curatorScore = event.payload.curatorScore;
          if (event.payload.curatedAt !== undefined) sig.curatedAt = event.payload.curatedAt;
          if (event.payload.evidenceStrengths) sig.evidenceStrengths = event.payload.evidenceStrengths;
          if (event.payload.isLateEntry !== undefined) sig.isLateEntry = event.payload.isLateEntry;
          if (event.payload.provenance) sig.provenance = event.payload.provenance;
        }
      }
      // PnL updates
      if (event.payload?.currentPrice) sig.currentPrice = event.payload.currentPrice;
      if (event.payload?.currentReturn) sig.currentReturn = event.payload.currentReturn;
    }
  }

  // Apply Live Runtime Overrides (RAM State)
  for (const [sigId, liveState] of liveStateMap.entries()) {
    const sig = signalMap.get(sigId);
    if (sig && sig.status !== 'SL_HIT' && sig.status !== 'HIT_T3' && sig.status !== 'CLOSED' && sig.status !== 'INVALIDATED') {
      if (liveState.currentPrice !== undefined) sig.currentPrice = liveState.currentPrice;
      if (liveState.currentReturn !== undefined) sig.currentReturn = liveState.currentReturn;
      if (liveState.invalidationLevel !== undefined) sig.invalidationLevel = liveState.invalidationLevel;
      if (liveState.currentUsdTryRate !== undefined) sig.currentUsdTryRate = liveState.currentUsdTryRate;
    }
  }

  // Defensive normalization: Ensure every signal has a valid numerical initialPrice
  for (const sig of signalMap.values()) {
    if (typeof sig.initialPrice !== 'number' || isNaN(sig.initialPrice) || sig.initialPrice <= 0) {
      if (sig.entryZone && typeof sig.entryZone.currentPrice === 'number' && sig.entryZone.currentPrice > 0) {
        sig.initialPrice = sig.entryZone.currentPrice;
      } else if (sig.entryZone && typeof sig.entryZone.min === 'number' && sig.entryZone.min > 0) {
        sig.initialPrice = (sig.entryZone.min + (sig.entryZone.max || sig.entryZone.min)) / 2;
      } else if (typeof sig.currentPrice === 'number' && sig.currentPrice > 0) {
        sig.initialPrice = sig.currentPrice;
      } else {
        sig.initialPrice = 0;
      }
    }
  }

  // Return descending by creation
  return Array.from(signalMap.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function getSignalsStore(): SignalOpportunity[] {
  if (!isCacheValid) {
    cachedOpportunities = rebuildStateFromEvents();
    isCacheValid = true;
  }
  return cachedOpportunities;
}


export async function clearAllSignalsForTesting() {
  eventStore = [];
  cachedOpportunities = [];
  isCacheValid = false;
  try {
    await runAsync('DELETE FROM events');
  } catch (err) {
    console.error(err);
  }
}

export async function saveSignals(newSignals: SignalOpportunity[]) {
  // Translate the old "saveSignals" massive upsert into specific Events
  // This is a bridge function for R01 migration.
  
  for (const s of newSignals) {
    // 1. Is this signal already in the system? (e.g. passed from signal-tracker)
    const existingById = cachedOpportunities.find(x => x.id === s.id);
    
    if (existingById) {
      // It's an existing signal being updated (e.g. target hit, invalidation, or price tracker update)
      if (existingById.status !== s.status) {
        let type: SignalEventType = 'INVALIDATED';
        let tgAction: 'INVALIDATED' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'ACTIVATED' | null = null;
        
        const terminalStatuses = ['INVALIDATED', 'SL_HIT', 'CLOSED', 'CLOSED_BY_REVERSAL', 'ROTATED_OUT'];
        if (terminalStatuses.includes(s.status as string)) {
          s.isCuratedTop10 = false;
          existingById.isCuratedTop10 = false;
        } else {
          if (s.isCuratedTop10 !== undefined) existingById.isCuratedTop10 = s.isCuratedTop10;
          if (s.curatorRank !== undefined) existingById.curatorRank = s.curatorRank;
          if (s.curatorScore !== undefined) existingById.curatorScore = s.curatorScore;
          if (s.curatedAt !== undefined) existingById.curatedAt = s.curatedAt;
        }

        if (existingById.status === 'PENDING' && s.status === 'ACTIVE') {
          type = 'ENTRY_TRIGGERED';
          tgAction = 'ACTIVATED';
          existingById.status = 'ACTIVE';
          existingById.initialPrice = s.initialPrice || s.entryZone?.currentPrice || existingById.initialPrice;
          existingById.activatedAt = s.activatedAt || Date.now();
        } else if (s.status === 'HIT_T1') { 
          type = 'TP1_HIT'; 
          tgAction = 'HIT_T1'; 
          existingById.status = 'HIT_T1';
          existingById.isProtectedWinningTrade = true;
        } else if (s.status === 'HIT_T2') { 
          type = 'TP2_HIT'; 
          tgAction = 'HIT_T2'; 
          existingById.status = 'HIT_T2';
          existingById.isProtectedWinningTrade = true;
        } else if (s.status === 'HIT_T3') { 
          type = 'TP3_HIT'; 
          tgAction = 'HIT_T3'; 
          existingById.status = 'HIT_T3';
          existingById.isProtectedWinningTrade = true;
        } else if (s.status === 'CLOSED' || s.status === 'CLOSED_BY_REVERSAL') { 
          type = 'CLOSED_BY_REVERSAL'; 
          existingById.status = 'CLOSED_BY_REVERSAL';
        } else if (s.status === 'INVALIDATED') { 
          type = 'INVALIDATED'; 
          tgAction = 'INVALIDATED'; 
          existingById.status = 'INVALIDATED';
          if (s.invalidationReason) existingById.invalidationReason = s.invalidationReason;
        }
        
        eventStore.push({
          id: uuidv4(),
          signalId: s.id,
          type,
          payload: { 
            exitPrice: s.exitPrice, 
            exitUsdTryRate: s.exitUsdTryRate,
            realizedRR: s.realizedRR, 
            currentPrice: s.currentPrice, 
            currentReturn: s.currentReturn,
            holdingDurationHours: s.holdingDurationHours,
            initialPrice: s.initialPrice,
            activatedAt: s.activatedAt,
            invalidationReason: s.invalidationReason
          },
          timestamp: Date.now()
        });
        
        // Notify Telegram for Hits and SL - Only for Curated Top 10 Signals
        if (tgAction !== null) {
          if (existingById.isCuratedTop10 === true || s.isCuratedTop10 === true) {
            import('./telegram').then(m => m.sendTelegramUpdate(s, tgAction!));
          }
        }
      } else {
        // Price update / Tracker heartbeat / Trailing SL adjustment
        // 🔴 KRİTİK İHLAL DÜZELTMESİ (Vaka 2):
        // Fiyat güncellemeleri (heartbeat) için "UPGRADED" event tipi ledger'a yazılmaz.
        // Event-sourced ledger temiz tutulur, canlı fiyatlar liveStateMap ve RAM'de anlık güncellenir.
        liveStateMap.set(s.id, {
          currentPrice: s.currentPrice,
          currentReturn: s.currentReturn,
          invalidationLevel: s.invalidationLevel,
          currentUsdTryRate: s.currentUsdTryRate
        });
        if (s.currentPrice !== undefined) existingById.currentPrice = s.currentPrice;
        if (s.currentReturn !== undefined) existingById.currentReturn = s.currentReturn;
        if (s.invalidationLevel !== undefined) existingById.invalidationLevel = s.invalidationLevel;
        if (s.currentUsdTryRate !== undefined) existingById.currentUsdTryRate = s.currentUsdTryRate;
        if (s.isCuratedTop10 !== undefined) existingById.isCuratedTop10 = s.isCuratedTop10;
        if (s.curatorRank !== undefined) existingById.curatorRank = s.curatorRank;
        if (s.curatorScore !== undefined) existingById.curatorScore = s.curatorScore;
        if (s.curatedAt !== undefined) existingById.curatedAt = s.curatedAt;
        if (s.provenance) existingById.provenance = s.provenance;
      }
    } else {
      // 2. This is a NEWLY GENERATED signal from the scanner (Phase 1.1 & Phase 2 Logic)
      // Strict Event Idempotency: Do not duplicate if this exact event was already recorded
      if (eventStore.some(e => e.signalId === s.id && e.type === 'SIGNAL_GENERATED')) {
        if (s.provenance) {
          const cachedMatch = cachedOpportunities.find(x => x.id === s.id);
          if (cachedMatch) cachedMatch.provenance = s.provenance;
        }
        continue;
      }

      const openStatuses: SignalStatus[] = ['PENDING', 'ACTIVE', 'HIT_T1', 'HIT_T2'];
      const existingOpenForSymbol = cachedOpportunities.find(x => 
        normalizeSymbol(x.symbol) === normalizeSymbol(s.symbol) && 
        openStatuses.includes(x.status)
      );

      if (existingOpenForSymbol) {
        if (existingOpenForSymbol.direction !== s.direction) {
          // CONFLICTING DIRECTION (Bölüm 12.1): Aktif pozisyon anlık piyasa fiyatından kapatılır (CLOSED_BY_REVERSAL)
          // Kapanış PnL/R'si Bölüm 11.4 hassas matematikle hesaplanıp tarihçeye gömülür.
          const entry = requireFinite(
            optionalFinite(existingOpenForSymbol.initialPrice) ??
              optionalFinite(existingOpenForSymbol.entryZone?.currentPrice),
            `${existingOpenForSymbol.symbol} reversal entry`
          );
          const exit = requireFinite(
            optionalFinite(s.entryZone?.currentPrice) ?? optionalFinite(s.currentPrice),
            `${s.symbol} reversal exit`
          );
          const sl = existingOpenForSymbol.invalidationLevel;
          const riskDistance = Math.abs(entry - sl);
          let realRR = 0;
          if (riskDistance > 0 && entry > 0 && exit > 0) {
            const pnlDiff = existingOpenForSymbol.direction === 'LONG' 
              ? D(exit).minus(entry)
              : D(entry).minus(exit);
            realRR = +formatDec(pnlDiff.div(riskDistance));
          }

          const reversalTime = Date.now();
          eventStore.push({
            id: uuidv4(),
            signalId: existingOpenForSymbol.id,
            type: 'CLOSED_BY_REVERSAL',
            payload: { 
              exitPrice: exit, 
              realizedRR: realRR,
              closedAt: reversalTime,
              reason: `Zıt yönde (${s.direction}) eşit şiddette kurulum oluştu, önceki (${existingOpenForSymbol.direction}) pozisyon kapatıldı.`
            },
            timestamp: reversalTime
          });

          existingOpenForSymbol.status = 'CLOSED_BY_REVERSAL';
          existingOpenForSymbol.closedAt = reversalTime;
          existingOpenForSymbol.exitPrice = exit;
          existingOpenForSymbol.realizedRR = realRR;
          existingOpenForSymbol.isCuratedTop10 = false;
          
          sendTelegramTrimExit(s.symbol, 'EXIT', 'Ters yönde piyasa yapısı oluştu (Reversal). Önceki işlem anlık fiyattan kapatıldı.', exit);

          // Yeni gelen zıt yönlü sinyal bağımsız yeni bir kayıt (SIGNAL_GENERATED) olarak açılır
          eventStore.push({
            id: uuidv4(),
            signalId: s.id,
            type: 'SIGNAL_GENERATED',
            payload: s,
            timestamp: reversalTime
          });
          cachedOpportunities.unshift(s);
          
          if (s.isCuratedTop10 === true) {
            sendTelegramNotification(s);
          }
        } else {
          // SAME DIRECTION (Bölüm 12.1):
          // Exact candidate ID match -> already handled (idempotent)
          if (s.id === existingOpenForSymbol.id) {
            if (s.provenance) existingOpenForSymbol.provenance = s.provenance;
            // Spec values change scan to scan for the same breakout: keep them current for the curator.
            for (const k of ['specTp', 'specFop', 'specEligible', 'specReasons'] as const) {
              if ((s as any)[k] !== undefined) (existingOpenForSymbol as any)[k] = (s as any)[k];
            }
            continue;
          }

          // Yeni teyit en az mevcut skor kadar güçlüyse Upgrade uygula
          // Spec-scored on both sides: compare FOP (spec §9); otherwise the legacy score.
          const newFop = (s as any).specFop, oldFop = (existingOpenForSymbol as any).specFop;
          const bothSpec = typeof newFop === 'number' && Number.isFinite(newFop) && typeof oldFop === 'number' && Number.isFinite(oldFop);
          if (bothSpec ? newFop >= oldFop : s.overallScore >= existingOpenForSymbol.overallScore) {
            // ADIM 1: Eski durumu dondur (Pure frozen previous snapshot)
            const frozenPreviousSnapshot: SignalOpportunity = JSON.parse(JSON.stringify(existingOpenForSymbol));

            // ADIM 2: Delta Denetimi (Mikro fiyat titreşimlerinde spam engelleme)
            const oldSL = optionalFinite(frozenPreviousSnapshot.invalidationLevel);
            const newSL = optionalFinite(s.invalidationLevel);
            const scoreOld = optionalFinite(frozenPreviousSnapshot.overallScore);
            const scoreNew = optionalFinite(s.overallScore);
            const oldEntryMin = optionalFinite(frozenPreviousSnapshot.entryZone?.min);
            const newEntryMin = optionalFinite(s.entryZone?.min);
            const slDiffRatio =
              oldSL !== null && newSL !== null && oldSL > 0
                ? Math.abs(newSL - oldSL) / oldSL
                : null;
            const scoreDiff =
              scoreOld !== null && scoreNew !== null ? scoreNew - scoreOld : null;
            const entryDiffRatio =
              oldEntryMin !== null && newEntryMin !== null && oldEntryMin > 0
                ? Math.abs(newEntryMin - oldEntryMin) / oldEntryMin
                : null;

            const isMeaningfulUpgrade =
              (slDiffRatio !== null && slDiffRatio >= 0.005) ||
              (scoreDiff !== null && scoreDiff >= 2) ||
              (entryDiffRatio !== null && entryDiffRatio >= 0.01);

            if (!isMeaningfulUpgrade) {
              // Yalnızca anlık fiyat güncellemesi yap, UPGRADED olayı tetikleme
              const livePrice = s.entryZone?.currentPrice ?? s.currentPrice;
              if (livePrice !== undefined) {
                existingOpenForSymbol.currentPrice = livePrice;
                if (existingOpenForSymbol.entryZone) {
                  existingOpenForSymbol.entryZone.currentPrice = livePrice;
                }
              }
              if (s.isCuratedTop10 !== undefined) existingOpenForSymbol.isCuratedTop10 = s.isCuratedTop10;
              if (s.curatorRank !== undefined) existingOpenForSymbol.curatorRank = s.curatorRank;
              if (s.curatorScore !== undefined) existingOpenForSymbol.curatorScore = s.curatorScore;
              if (s.curatedAt !== undefined) existingOpenForSymbol.curatedAt = s.curatedAt;
              if (s.provenance) existingOpenForSymbol.provenance = s.provenance;
              existingOpenForSymbol.updatedAt = Date.now();
              const slText = slDiffRatio === null ? 'N/A' : `${(slDiffRatio * 100).toFixed(2)}%`;
              const scoreText = scoreDiff === null ? 'N/A' : `+${scoreDiff}`;
              console.log(`[Signal DB] ℹ️ ${s.symbol} için aynı yönlü sinyalde anlamlı yapısal delta yok (SL Δ: ${slText}, Skor Δ: ${scoreText}). Sadece fiyat güncellendi, UPGRADED atlandı.`);
            } else {
              // Anlamlı güncelleme onaylandı (Bölüm 12.1 Upgrade)
              // Stop mesafesi ve risk bütçesi hassas matematikle denetlenir
              const entryPrice = optionalFinite(
                optionalFinite(existingOpenForSymbol.initialPrice) ??
                  optionalFinite(existingOpenForSymbol.entryZone?.currentPrice)
              );

              let riskAdjustmentNotice = '';
              if (entryPrice !== null && oldSL !== null && newSL !== null) {
                const oldStopDist = Math.abs(entryPrice - oldSL);
                const newStopDist = Math.abs(entryPrice - newSL);
                if (oldStopDist > 0 && newStopDist > oldStopDist) {
                  const distChangePct = formatDec(D(newStopDist).minus(oldStopDist).div(oldStopDist).mul(100));
                  riskAdjustmentNotice = `Stop mesafesi %${distChangePct} genişledi. Risk bütçesi korundu, pozisyon büyüklüğü (notional) küçültülmelidir.`;
                } else if (oldStopDist > 0 && newStopDist < oldStopDist) {
                  const distChangePct = formatDec(D(oldStopDist).minus(newStopDist).div(oldStopDist).mul(100));
                  riskAdjustmentNotice = `Stop mesafesi %${distChangePct} daraldı (Yapısal trailing koruması).`;
                }
              }

              const upgradeReason = (s.quantProof as any)?.choch?.reason || `Yeni ${s.primaryTimeframe || '4H'} teyit tespit edildi (Skor: %${s.overallScore}, Önceki: %${existingOpenForSymbol.overallScore})`;

              const previousValues = {
                entryZone: frozenPreviousSnapshot.entryZone ? { ...frozenPreviousSnapshot.entryZone } : undefined,
                invalidationLevel: frozenPreviousSnapshot.invalidationLevel,
                targets: frozenPreviousSnapshot.targets ? { ...frozenPreviousSnapshot.targets } : undefined,
                overallScore: frozenPreviousSnapshot.overallScore,
                primaryTimeframe: frozenPreviousSnapshot.primaryTimeframe,
                riskRewardRatio: frozenPreviousSnapshot.riskRewardRatio,
                quantProof: frozenPreviousSnapshot.quantProof ? JSON.parse(JSON.stringify(frozenPreviousSnapshot.quantProof)) : undefined,
                quantDetails: frozenPreviousSnapshot.quantDetails ? JSON.parse(JSON.stringify(frozenPreviousSnapshot.quantDetails)) : undefined,
                indicators: frozenPreviousSnapshot.indicators ? JSON.parse(JSON.stringify(frozenPreviousSnapshot.indicators)) : undefined,
                rsiDivergenceProof: frozenPreviousSnapshot.rsiDivergenceProof ? JSON.parse(JSON.stringify(frozenPreviousSnapshot.rsiDivergenceProof)) : undefined,
                updatedAt: frozenPreviousSnapshot.updatedAt || frozenPreviousSnapshot.createdAt,
                upgradeReason,
                riskAdjustmentNotice: riskAdjustmentNotice || undefined
              };

              const updatedPayload = { 
                currentPrice: s.entryZone?.currentPrice ?? s.currentPrice,
                entryZone: s.entryZone,
                targets: s.targets,
                invalidationLevel: s.invalidationLevel,
                overallScore: s.overallScore,
                confidenceLabel: s.confidenceLabel || existingOpenForSymbol.confidenceLabel,
                primaryTimeframe: s.primaryTimeframe || existingOpenForSymbol.primaryTimeframe,
                riskRewardRatio: s.riskRewardRatio !== undefined ? s.riskRewardRatio : existingOpenForSymbol.riskRewardRatio,
                quantProof: s.quantProof ? JSON.parse(JSON.stringify(s.quantProof)) : existingOpenForSymbol.quantProof,
                quantDetails: s.quantDetails ? JSON.parse(JSON.stringify(s.quantDetails)) : existingOpenForSymbol.quantDetails,
                indicators: s.indicators ? JSON.parse(JSON.stringify(s.indicators)) : existingOpenForSymbol.indicators,
                rsiDivergenceProof: s.rsiDivergenceProof ? JSON.parse(JSON.stringify(s.rsiDivergenceProof)) : existingOpenForSymbol.rsiDivergenceProof,
                coreCriteriaMet: s.coreCriteriaMet || existingOpenForSymbol.coreCriteriaMet,
                macroConfirmation: s.macroConfirmation || existingOpenForSymbol.macroConfirmation,
                historicalSimilarity: s.historicalSimilarity || existingOpenForSymbol.historicalSimilarity,
                executiveSummaryTr: s.executiveSummaryTr || existingOpenForSymbol.executiveSummaryTr,
                orchestratorSynthesis: s.orchestratorSynthesis || existingOpenForSymbol.orchestratorSynthesis,
                clusterThemeId: s.clusterThemeId || existingOpenForSymbol.clusterThemeId,
                relativeStrengthRank: s.relativeStrengthRank !== undefined ? s.relativeStrengthRank : existingOpenForSymbol.relativeStrengthRank,
                isCuratedTop10: s.isCuratedTop10 !== undefined ? s.isCuratedTop10 : existingOpenForSymbol.isCuratedTop10,
                curatorRank: s.curatorRank !== undefined ? s.curatorRank : existingOpenForSymbol.curatorRank,
                curatorScore: s.curatorScore !== undefined ? s.curatorScore : existingOpenForSymbol.curatorScore,
                specTp: (s as any).specTp ?? (existingOpenForSymbol as any).specTp,
                specFop: (s as any).specFop ?? (existingOpenForSymbol as any).specFop,
                specEligible: (s as any).specEligible ?? (existingOpenForSymbol as any).specEligible,
                specReasons: (s as any).specReasons ?? (existingOpenForSymbol as any).specReasons,
                curatedAt: s.curatedAt !== undefined ? s.curatedAt : existingOpenForSymbol.curatedAt,
                provenance: s.provenance || existingOpenForSymbol.provenance,
                updatedAt: Date.now(),
                upgradeReason,
                riskAdjustmentNotice: riskAdjustmentNotice || undefined,
                previousValues
              };

              // Bellek senkronizasyonu — ORİJİNAL GİRİŞ FİYATI VE TARİHİ KORUNUR (Bölüm 12.1)
              if (s.primaryTimeframe) existingOpenForSymbol.primaryTimeframe = s.primaryTimeframe;
              if (s.riskRewardRatio !== undefined) existingOpenForSymbol.riskRewardRatio = s.riskRewardRatio;
              if (s.targets) existingOpenForSymbol.targets = s.targets;
              if (s.invalidationLevel !== undefined) existingOpenForSymbol.invalidationLevel = s.invalidationLevel;
              if (s.overallScore !== undefined) existingOpenForSymbol.overallScore = s.overallScore;
              if (s.confidenceLabel) existingOpenForSymbol.confidenceLabel = s.confidenceLabel;
              if (s.entryZone) {
                existingOpenForSymbol.entryZone = {
                  ...s.entryZone,
                  currentPrice: s.entryZone.currentPrice
                };
              }
              if (s.quantProof) existingOpenForSymbol.quantProof = JSON.parse(JSON.stringify(s.quantProof));
              if (s.quantDetails) existingOpenForSymbol.quantDetails = JSON.parse(JSON.stringify(s.quantDetails));
              if (s.indicators) existingOpenForSymbol.indicators = JSON.parse(JSON.stringify(s.indicators));
              if (s.rsiDivergenceProof) existingOpenForSymbol.rsiDivergenceProof = JSON.parse(JSON.stringify(s.rsiDivergenceProof));
              if (s.coreCriteriaMet) existingOpenForSymbol.coreCriteriaMet = s.coreCriteriaMet;
              if (s.macroConfirmation) existingOpenForSymbol.macroConfirmation = s.macroConfirmation;
              if (s.historicalSimilarity) existingOpenForSymbol.historicalSimilarity = s.historicalSimilarity;
              if (s.executiveSummaryTr) existingOpenForSymbol.executiveSummaryTr = s.executiveSummaryTr;
              if (s.orchestratorSynthesis) existingOpenForSymbol.orchestratorSynthesis = s.orchestratorSynthesis;
              if (s.clusterThemeId) existingOpenForSymbol.clusterThemeId = s.clusterThemeId;
              if (s.relativeStrengthRank !== undefined) existingOpenForSymbol.relativeStrengthRank = s.relativeStrengthRank;
              for (const k of ['specTp', 'specFop', 'specEligible', 'specReasons'] as const) {
                if ((s as any)[k] !== undefined) (existingOpenForSymbol as any)[k] = (s as any)[k];
              }
              if (s.isCuratedTop10 !== undefined) existingOpenForSymbol.isCuratedTop10 = s.isCuratedTop10;
              if (s.curatorRank !== undefined) existingOpenForSymbol.curatorRank = s.curatorRank;
              if (s.curatorScore !== undefined) existingOpenForSymbol.curatorScore = s.curatorScore;
              if (s.curatedAt !== undefined) existingOpenForSymbol.curatedAt = s.curatedAt;
              if (s.provenance) existingOpenForSymbol.provenance = s.provenance;
              existingOpenForSymbol.currentPrice = s.entryZone?.currentPrice ?? s.currentPrice;
              existingOpenForSymbol.updatedAt = Date.now();
              existingOpenForSymbol.previousValues = previousValues;

              eventStore.push({
                id: uuidv4(),
                signalId: existingOpenForSymbol.id,
                type: 'UPGRADED',
                payload: updatedPayload,
                timestamp: Date.now()
              });
              
              if (s.isCuratedTop10 === true || existingOpenForSymbol.isCuratedTop10 === true) {
                sendTelegramSignalUpgrade(s, frozenPreviousSnapshot);
              }
            }
          } else {
            console.log(`[Signal DB] 🚫 ${s.symbol} için aynı yönde zayıf sinyal geldi (Skor: ${s.overallScore} < Eski: ${existingOpenForSymbol.overallScore}). Yoksayılıyor.`);
          }
          // Do NOT generate a new signal event to prevent duplicates!
        }
      } else {
        // CLEAN GENERATION
        eventStore.push({
          id: uuidv4(),
          signalId: s.id,
          type: 'SIGNAL_GENERATED',
          payload: s,
          timestamp: Date.now()
        });
        cachedOpportunities.unshift(s);
        
        if (s.isCuratedTop10 === true) {
          sendTelegramNotification(s);
        }
      }
    }
  }
  
  isCacheValid = false;
  getSignalsStore(); // force rebuild
  await flushToDiskAsync();
}

let lastFunnelStats: FunnelStatistics = {
  totalAssetsScreened: 35,
  droppedAtVolumeThreshold: 0,
  droppedAtMtfMismatch: 0,
  droppedAtMissingMandatoryCriteria: 0,
  droppedAtFundamentalVeto: 0,
  droppedAtLowPotentialReturn: 0,
  qualifiedOpportunitiesCount: 0,
  clusteredThemesCount: 0,
  eliminatedAssets: []
};

export function updateFunnelStats(stats: FunnelStatistics) {
  lastFunnelStats = stats;
}

export function getFunnelStats(): FunnelStatistics {
  return lastFunnelStats;
}

export function getPerformanceMetrics(): TrackedPerformance {
  const all = getSignalsStore();
  const activeCount = all.filter(s => s.status === 'ACTIVE' || s.status === 'PENDING' || s.status === 'HIT_T1' || s.status === 'HIT_T2').length;
  
  // Real executed and closed signals (exclude purely cancelled pending signals from win rate / profit factor calculation)
  const closed = all.filter(s => s.closedAt !== undefined && s.status !== 'INVALIDATED');

  const wins = closed.filter(s => s.status === 'HIT_T3' || (s.realizedRR !== undefined && s.realizedRR > 0)).length;
  const losses = closed.filter(s => s.status === 'SL_HIT' || s.status === 'CLOSED' || (s.realizedRR !== undefined && s.realizedRR <= 0)).length;
  const totalClosed = closed.length;

  const actualWinRate = totalClosed > 0 ? +((wins / totalClosed) * 100).toFixed(1) : 0;

  function getSubStat(type: SignalOpportunity['assetType']) {
    const subset = closed.filter(s => s.assetType === type);
    const subWins = subset.filter(s => s.status === 'HIT_T3' || (s.realizedRR !== undefined && s.realizedRR > 0)).length;
    return {
      count: subset.length,
      winRate: subset.length > 0 ? +((subWins / subset.length) * 100).toFixed(1) : 0
    };
  }

  let totalProfitR = 0;
  let totalLossR = 0;
  let totalDurationHours = 0;
  let closedWithDurationCount = 0;

  for (const s of closed) {
    if (s.realizedRR !== undefined) {
      if (s.realizedRR > 0) totalProfitR += s.realizedRR;
      else totalLossR += Math.abs(s.realizedRR);
    } else if (s.status === 'HIT_T3') {
      totalProfitR += s.targets.t3.rr;
    } else if (s.status === 'SL_HIT' || s.status === 'CLOSED') {
      totalLossR += 1.0;
    }

    if (s.holdingDurationHours && s.holdingDurationHours > 0) {
      totalDurationHours += s.holdingDurationHours;
      closedWithDurationCount++;
    } else if (s.closedAt && s.createdAt) {
      const calculatedHours = Math.max(1, Math.round((s.closedAt - s.createdAt) / (1000 * 3600)));
      totalDurationHours += calculatedHours;
      closedWithDurationCount++;
    }
  }

  const avgRR = wins > 0 ? +(totalProfitR / wins).toFixed(2) : 0;
  const realProfitFactor = totalLossR > 0 ? +(totalProfitR / totalLossR).toFixed(2) : (wins > 0 ? 99.9 : 0);
  const avgHold = closedWithDurationCount > 0 ? +(totalDurationHours / closedWithDurationCount).toFixed(1) : 0;

  return {
    totalHistoricalSignals: all.length,
    activeSignalsCount: activeCount,
    closedSignalsCount: totalClosed,
    winCount: wins,
    lossCount: losses,
    actualWinRatePercent: actualWinRate,
    profitFactor: realProfitFactor,
    averageRiskReward: avgRR,
    averageHoldDurationHours: avgHold,
    assetTypeBreakdown: {
      crypto: getSubStat('crypto'),
      us_stock: getSubStat('us_stock'),
      bist: getSubStat('bist'),
      commodity: getSubStat('commodity')
    }
  };
}

export function getRejectedSignalsStore(): RejectedSignalRecord[] {
  return [...rejectedSignalStore];
}

export async function saveRejectedOrNearMissSignal(
  symbol: string, 
  direction: string, 
  stageDropped: string, 
  reason: string, 
  strengths: any
): Promise<void> {
  const eventId = uuidv4();
  const isNearMiss = stageDropped === 'LOW_POTENTIAL_RETURN' || reason.includes('Geç Giriş') || reason.includes('T1') || reason.includes('Retracement');
  
  const record: RejectedSignalRecord = {
    id: eventId,
    symbol: normalizeSymbol(symbol),
    direction,
    stageDropped,
    reason,
    strengths,
    timestamp: Date.now(),
    isNearMiss
  };

  rejectedSignalStore.unshift(record);
  if (rejectedSignalStore.length > 500) {
    rejectedSignalStore = rejectedSignalStore.slice(0, 500);
  }

  try {
    await runAsync(
      `INSERT OR REPLACE INTO rejected_signals (id, symbol, direction, stageDropped, reason, payload, timestamp, isNearMiss) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [eventId, record.symbol, direction, stageDropped, reason, JSON.stringify(strengths || {}), record.timestamp, isNearMiss ? 1 : 0]
    );
  } catch (err) {
    console.error('[Rejected Signals DB] Write Error:', err);
  }
}

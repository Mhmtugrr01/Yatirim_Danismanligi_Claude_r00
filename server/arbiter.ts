import { allAsync, runAsync } from './sqlite-db';
import yahoo from './yahoo-client';
import { fetchLiveTicker24h, fetchWithBackoff } from './market-data';

interface AnalystRecord {
  id: string;
  name: string;
  leagueTier: 'SUPER_LEAGUE' | 'PROMOTED' | 'RELEGATED';
  eloScore: number;
  winRate: number;
  totalCalls: number;
  lastUpdated: number;
}

interface PredictionRecord {
  id: string;
  analystId: string;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  targetPrice: number;
  status: 'PENDING_RESOLUTION' | 'RESOLVED_WIN' | 'RESOLVED_LOSS' | 'RESOLVED_EXPIRED';
  createdAt: number;
  resolvedAt?: number;
  returnPct?: number;
}

/**
 * ELO Arbiter (Hakem) Engine
 * Resolves pending analyst predictions against live market data and updates analyst ELO ratings,
 * win rates, and league tiers. Sub-threshold analysts (ELO < 1000) are relegated.
 */
export async function resolveAnalystPredictions(): Promise<{
  checkedCount: number;
  resolvedCount: number;
  updatedAnalysts: string[];
}> {
  const pending = await allAsync<PredictionRecord>(
    `SELECT * FROM analyst_predictions WHERE status = 'PENDING_RESOLUTION'`,
    []
  );

  if (pending.length === 0) {
    return { checkedCount: 0, resolvedCount: 0, updatedAnalysts: [] };
  }

  let resolvedCount = 0;
  const updatedAnalystsSet = new Set<string>();
  const now = Date.now();

  // Pre-fetch price cache for symbols to avoid duplicate requests and rate limits
  const priceCache = new Map<string, number>();

  for (const pred of pending) {
    if (priceCache.has(pred.symbol)) continue;

    try {
      if (pred.symbol.endsWith('USDT') || ['BTC', 'ETH', 'SOL'].includes(pred.symbol)) {
        const sym = pred.symbol.endsWith('USDT') ? pred.symbol : `${pred.symbol}USDT`;
        const ticker = await fetchLiveTicker24h(sym);
        if (ticker && ticker.lastPrice > 0) {
          priceCache.set(pred.symbol, ticker.lastPrice);
        }
      } else {
        const quote: any = await fetchWithBackoff(async () => {
          return await yahoo.quote(pred.symbol, {}, { validateResult: false });
        }, 2).catch(() => null);

        if (quote && quote.regularMarketPrice) {
          priceCache.set(pred.symbol, quote.regularMarketPrice);
        }
        // Small throttle delay between stock quotes
        await new Promise(r => setTimeout(r, 60));
      }
    } catch {
      // Ignored for individual price fetch failures
    }
  }

  for (const pred of pending) {
    try {
      const currentPrice = priceCache.get(pred.symbol);
      if (!currentPrice || currentPrice <= 0) continue;

      let isResolved = false;
      let isWin = false;
      const isLong = pred.direction === 'LONG';
      const ageDays = (now - pred.createdAt) / (1000 * 60 * 60 * 24);

      if (isLong) {
        if (currentPrice >= pred.targetPrice) {
          isResolved = true;
          isWin = true;
        } else if (currentPrice <= pred.entryPrice * 0.88 || ageDays > 60) {
          isResolved = true;
          isWin = false;
        }
      } else {
        if (currentPrice <= pred.targetPrice) {
          isResolved = true;
          isWin = true;
        } else if (currentPrice >= pred.entryPrice * 1.12 || ageDays > 60) {
          isResolved = true;
          isWin = false;
        }
      }

      if (isResolved) {
        const finalStatus = isWin ? 'RESOLVED_WIN' : ageDays > 60 ? 'RESOLVED_EXPIRED' : 'RESOLVED_LOSS';
        const realizedReturn = +(((currentPrice - pred.entryPrice) / pred.entryPrice) * 100).toFixed(2);

        await runAsync(
          `UPDATE analyst_predictions SET status = ?, resolvedAt = ?, returnPct = ? WHERE id = ?`,
          [finalStatus, now, realizedReturn, pred.id]
        );

        // Fetch analyst record to update ELO and Win Rate
        const analystRows = await allAsync<AnalystRecord>(
          `SELECT * FROM analysts WHERE id = ?`,
          [pred.analystId]
        );

        if (analystRows.length > 0) {
          const analyst = analystRows[0];
          const eloDelta = isWin ? 32 : -32;
          const newElo = Math.max(500, Math.min(2400, analyst.eloScore + eloDelta));
          const newTotalCalls = (analyst.totalCalls || 0) + 1;

          // Compute all resolved calls for this analyst to get exact win rate
          const allResolved = await allAsync<{ status: string }>(
            `SELECT status FROM analyst_predictions WHERE analystId = ? AND status IN ('RESOLVED_WIN', 'RESOLVED_LOSS', 'RESOLVED_EXPIRED')`,
            [analyst.id]
          );

          const winCount = allResolved.filter(r => r.status === 'RESOLVED_WIN').length;
          const newWinRate = allResolved.length > 0 ? +((winCount / allResolved.length) * 100).toFixed(1) : 50.0;

          let newTier: 'SUPER_LEAGUE' | 'PROMOTED' | 'RELEGATED' = 'PROMOTED';
          if (newElo >= 1500) newTier = 'SUPER_LEAGUE';
          else if (newElo < 1000) newTier = 'RELEGATED';

          await runAsync(
            `UPDATE analysts SET eloScore = ?, winRate = ?, totalCalls = ?, leagueTier = ?, lastUpdated = ? WHERE id = ?`,
            [newElo, newWinRate, newTotalCalls, newTier, now, analyst.id]
          );

          updatedAnalystsSet.add(analyst.name);
          resolvedCount++;
          console.log(`[Arbiter Hakem] ⚖️ Prediction resolved for ${analyst.name} (${pred.symbol}): ${finalStatus}. New ELO: ${newElo} [${newTier}].`);
        }
      }
    } catch (err: any) {
      console.warn(`[Arbiter Hakem] Error resolving prediction ${pred.id}:`, err?.message || err);
    }
  }

  return {
    checkedCount: pending.length,
    resolvedCount,
    updatedAnalysts: Array.from(updatedAnalystsSet)
  };
}

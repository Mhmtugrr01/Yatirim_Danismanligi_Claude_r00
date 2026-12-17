/**
 * PAPER PORTFOLIO & BENCHMARK
 *
 * Virtual only. It uses the curated Top-10 open positions and compares the
 * equal-weight return with the S&P 500 since the first stored signal.
 * No order is ever sent.
 */

import { getCandles, type Candle } from './data';
import type { Dataset, PaperPerformance } from './types';
import { optionalFinite } from '../utils/integrity';

export async function computePaperPerformance(
  dataset: Dataset,
  provider: (symbol: string) => Promise<Candle[]> = getCandles
): Promise<PaperPerformance> {
  const positions = dataset.signals.curatedTop10
    .filter((s) => s.status === 'ACTIVE' || s.status === 'HIT_T1' || s.status === 'HIT_T2')
    .map((s) => {
      const entry = optionalFinite(s.initialPrice) ?? optionalFinite(s.entryZone?.currentPrice);
      const current = optionalFinite(s.currentPrice) ?? optionalFinite(s.exitPrice);
      if (entry === null || entry <= 0 || current === null) return null;
      const returnPct =
        (s.direction === 'LONG' ? (current - entry) / entry : (entry - current) / entry) * 100;
      return {
        symbol: s.symbol,
        direction: s.direction,
        entry,
        current,
        returnPct: Number(returnPct.toFixed(2)),
        status: s.status
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  const equityReturnPct = positions.length > 0
    ? Number((positions.reduce((sum, p) => sum + p.returnPct, 0) / positions.length).toFixed(2))
    : null;

  let benchmarkReturnPct: number | null = null;
  let alphaPct: number | null = null;

  if (positions.length > 0 && dataset.signals.all.length > 0) {
    const firstSignalTime = Math.min(
      ...dataset.signals.all
        .map((s) => s.createdAt)
        .filter((t) => Number.isFinite(t))
    );
    if (Number.isFinite(firstSignalTime)) {
      try {
        const spx = await provider('^GSPC');
        const entryCandle = spx.find((c) => c.time >= firstSignalTime);
        const last = spx[spx.length - 1];
        if (entryCandle && last && entryCandle.close > 0) {
          benchmarkReturnPct = Number(
            (((last.close - entryCandle.close) / entryCandle.close) * 100).toFixed(2)
          );
          if (equityReturnPct !== null) {
            alphaPct = Number((equityReturnPct - benchmarkReturnPct).toFixed(2));
          }
        }
      } catch {
        benchmarkReturnPct = null;
      }
    }
  }

  const maxDrawdownPct = positions.length > 0
    ? Number(Math.min(...positions.map((p) => p.returnPct)).toFixed(2))
    : null;

  return {
    generatedAt: Date.now(),
    positions,
    equityReturnPct,
    benchmarkSymbol: 'S&P 500 (^GSPC)',
    benchmarkReturnPct,
    alphaPct,
    maxDrawdownPct,
    sampleSize: positions.length,
    note:
      positions.length > 0
        ? 'Sanal portföy yalnızca küratörlü Top-10 açık pozisyonlarından hesaplanır; gerçek emir yoktur. Maks. düşüş, açık pozisyonların en kötü getirisi olarak yaklaşıktır.'
        : 'Açık küratörlü pozisyon yok; sanal portföy getirisi hesaplanamaz.'
  };
}

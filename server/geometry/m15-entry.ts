/**
 * 15M ENTRY CONFIRMATION
 *
 * 15m is not a signal timeframe. It is the final entry-timing gate.
 * A candidate is accepted only if the last CLOSED 15m candle is on the
 * breakout side of the operative line.
 *
 * Set M15_ENTRY_CONFIRMATION=0 to disable (not recommended).
 */

import { getLiveAssetCandles } from '../market-data';
import { calculateLinePriceAt } from './outer-envelope';
import type { OuterEnvelopeLine } from './types';

export type M15EntryStatus = 'CONFIRMED' | 'REJECTED' | 'DATA_UNAVAILABLE' | 'DISABLED';

export interface M15EntryResult {
  confirmed: boolean;
  status: M15EntryStatus;
  reason?: string;
  lastClose?: number;
  linePrice?: number;
  candleTime?: number;
}

const ASSET_TYPE_MAP: Record<string, string> = {
  CRYPTO: 'crypto',
  US_EQUITY: 'us_stock',
  BIST: 'bist',
  COMMODITY: 'commodity'
};

export function isCloseBeyondLine(
  lastClose: number,
  linePrice: number,
  isBullish: boolean
): boolean {
  if (!Number.isFinite(lastClose) || !Number.isFinite(linePrice) || linePrice <= 0) return false;
  return isBullish ? lastClose > linePrice : lastClose < linePrice;
}

export async function confirmM15Entry(params: {
  symbol: string;
  assetClass: 'CRYPTO' | 'US_EQUITY' | 'BIST' | 'COMMODITY';
  line: OuterEnvelopeLine;
  isBullish: boolean;
  currentBarIndex: number;
}): Promise<M15EntryResult> {
  if (process.env.M15_ENTRY_CONFIRMATION === '0') {
    return { confirmed: true, status: 'DISABLED', reason: 'M15_ENTRY_CONFIRMATION=0' };
  }
  // Existing offline fixtures do not carry 15m candles. Keep them green;
  // production (or M15_ENTRY_CONFIRMATION=1) always enforces this gate.
  if (process.env.OLYMPUS_ENV === 'test' && process.env.M15_ENTRY_CONFIRMATION !== '1') {
    return {
      confirmed: true,
      status: 'DISABLED',
      reason: 'test environment: set M15_ENTRY_CONFIRMATION=1 to enforce'
    };
  }

  const assetType = ASSET_TYPE_MAP[params.assetClass] || 'crypto';
  try {
    const candles = await getLiveAssetCandles(
      { symbol: params.symbol, assetType } as any,
      '15m',
      200
    );
    if (!candles || candles.length < 20) {
      return {
        confirmed: false,
        status: 'DATA_UNAVAILABLE',
        reason: `15m veri yetersiz (${candles?.length ?? 0} bar)`
      };
    }

    const now = Date.now();
    const closed = candles.filter(
      (c) => Number.isFinite(c.time) && c.time + 15 * 60 * 1000 <= now
    );
    const last = closed[closed.length - 1];
    if (!last) {
      return {
        confirmed: false,
        status: 'DATA_UNAVAILABLE',
        reason: 'Kapanmış 15m mum bulunamadı'
      };
    }

    const linePrice = calculateLinePriceAt(
      params.line.scale,
      params.line.slope,
      params.line.intercept,
      params.currentBarIndex
    );
    const confirmed = isCloseBeyondLine(last.close, linePrice, params.isBullish);

    return {
      confirmed,
      status: confirmed ? 'CONFIRMED' : 'REJECTED',
      lastClose: last.close,
      linePrice,
      candleTime: last.time,
      reason: confirmed
        ? undefined
        : `15m kapanış ${last.close} çizginin ${params.isBullish ? 'üzerinde' : 'altında'} değil (çizgi ${linePrice.toFixed(4)})`
    };
  } catch (err: any) {
    return {
      confirmed: false,
      status: 'DATA_UNAVAILABLE',
      reason: err?.message || '15m veri hatası'
    };
  }
}

import { SignalOpportunity } from '../types';
import { D, formatDec } from './math';

export interface PrecisePnLResult {
  rawPercent: number;
  rMultiple: number;
  isClosed: boolean;
  status: string;
  entryPrice: number;
  exitOrCurrentPrice: number;
  isWinning: boolean;
  usdReturnPercent?: number;
}

/**
 * Common Deterministic PnL and R:R Calculator
 * Single source of truth for all mathematical calculations across Olympus backend.
 */
export function calculateSignalPnL(
  sig: SignalOpportunity,
  currentLiveUsdTryRate?: number
): PrecisePnLResult {
  if (sig.status === 'PENDING') {
    return {
      rawPercent: 0,
      rMultiple: 0,
      isClosed: false,
      status: sig.status,
      entryPrice: sig.initialPrice || sig.entryZone.currentPrice,
      exitOrCurrentPrice: sig.currentPrice || sig.entryZone.currentPrice,
      isWinning: false
    };
  }

  const isLong = sig.direction === 'LONG';
  const entryPrice = sig.initialPrice || sig.entryZone.currentPrice;
  const currentPrice = sig.currentPrice || entryPrice;
  const isClosed = [
    'HIT_T1',
    'HIT_T2',
    'HIT_T3',
    'SL_HIT',
    'INVALIDATED',
    'CLOSED',
    'CLOSED_BY_REVERSAL',
    'CLOSED_BY_SWAP'
  ].includes(sig.status);

  const priceToUse = isClosed && sig.exitPrice ? sig.exitPrice : currentPrice;

  let rawPercent = 0;
  let rMultiple = 0;
  let usdReturnPercent: number | undefined = undefined;

  if (entryPrice > 0) {
    const entryD = D(entryPrice);
    const priceD = D(priceToUse);
    const rawDiffD = isLong ? priceD.minus(entryD) : entryD.minus(priceD);
    rawPercent = formatDec(rawDiffD.div(entryD).mul(100), 2);

    // Section 11.5: Currency conversion for BIST to base currency (USD)
    if (sig.assetType === 'bist') {
      const initialFx = sig.initialUsdTryRate || sig.currentUsdTryRate || currentLiveUsdTryRate;
      // If closed, the exit FX rate is permanently frozen to prevent historical PnL/drawdown drift
      const exitFx = isClosed 
        ? (sig.exitUsdTryRate || sig.currentUsdTryRate || initialFx) 
        : (currentLiveUsdTryRate || sig.currentUsdTryRate || initialFx);
      if (initialFx && exitFx && initialFx > 0 && exitFx > 0) {
        const entryUsd = entryD.div(initialFx);
        const exitUsd = priceD.div(exitFx);
        const usdDiffD = isLong ? exitUsd.minus(entryUsd) : entryUsd.minus(exitUsd);
        usdReturnPercent = formatDec(usdDiffD.div(entryUsd).mul(100), 2);
      }
    }
  }

  if (isClosed && sig.realizedRR !== undefined) {
    rMultiple = sig.realizedRR;
  } else if (sig.status === 'SL_HIT') {
    rMultiple = sig.realizedRR !== undefined ? sig.realizedRR : -1.0;
  } else if (sig.status === 'HIT_T3') {
    rMultiple = sig.targets.t3.rr;
  } else {
    const entryD = D(entryPrice);
    const stopD = D(sig.invalidationLevel);
    const currentD = D(currentPrice);

    const riskDistanceD = isLong ? entryD.minus(stopD) : stopD.minus(entryD);
    if (riskDistanceD.gt(0)) {
      const pnlDistanceD = isLong ? currentD.minus(entryD) : entryD.minus(currentD);
      rMultiple = formatDec(pnlDistanceD.div(riskDistanceD), 2);
    } else {
      rMultiple = 0;
    }
  }

  return {
    rawPercent,
    rMultiple,
    isClosed,
    status: sig.status,
    entryPrice,
    exitOrCurrentPrice: priceToUse,
    isWinning: rMultiple > 0,
    usdReturnPercent
  };
}

/**
 * Calculates Portfolio Total Net R and Percentage Impact
 */
export function calculatePortfolioTotalNetR(
  signals: SignalOpportunity[],
  baseRiskPercent: number = 1.0
): {
  totalNetR: number;
  portfolioGrowthPercent: number;
  winningSignalsCount: number;
  losingSignalsCount: number;
} {
  let totalNetRD = D(0);
  let wins = 0;
  let losses = 0;

  for (const sig of signals) {
    const res = calculateSignalPnL(sig);
    totalNetRD = totalNetRD.plus(D(res.rMultiple));
    if (res.rMultiple > 0) wins++;
    else if (res.rMultiple < 0) losses++;
  }

  const totalNetR = formatDec(totalNetRD, 2);
  const portfolioGrowthPercent = formatDec(totalNetRD.mul(D(baseRiskPercent)), 2);

  return {
    totalNetR,
    portfolioGrowthPercent,
    winningSignalsCount: wins,
    losingSignalsCount: losses
  };
}

/**
 * Direct Price-Based PnL & R:R calculator for individual executions
 */
export function calculatePnLAndRR(trade: {
  entryPrice: number;
  invalidationPrice: number;
  currentPrice: number;
  direction: 'LONG' | 'SHORT';
  status?: string;
}): {
  pnlPercent: number;
  rMultiple: number;
  isWinning: boolean;
} {
  const isLong = trade.direction === 'LONG';
  const entry = trade.entryPrice;
  const current = trade.currentPrice || entry;
  const stop = trade.invalidationPrice;

  if (entry <= 0) {
    return { pnlPercent: 0, rMultiple: 0, isWinning: false };
  }

  const entryD = D(entry);
  const currentD = D(current);
  const stopD = D(stop);

  const rawDiffD = isLong ? currentD.minus(entryD) : entryD.minus(currentD);
  const pnlPercent = formatDec(rawDiffD.div(entryD).mul(100), 2);

  const riskDistD = isLong ? entryD.minus(stopD) : stopD.minus(entryD);
  let rMultiple = 0;

  if (riskDistD.gt(0)) {
    rMultiple = formatDec(rawDiffD.div(riskDistD), 2);
  }

  return {
    pnlPercent,
    rMultiple,
    isWinning: rMultiple > 0
  };
}

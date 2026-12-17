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
 * Universal Deterministic PnL & R:R Calculator
 * Single source of truth for all mathematical calculations across Olympus.
 */
export function calculateSignalPnL(
  sig: SignalOpportunity,
  currentLiveUsdTryRate?: number
): PrecisePnLResult {
  const isLong = sig.direction === 'LONG';
  
  // Guard Clause for INVALIDATED signals (Section 12.2 - Trade was never entered)
  if (sig.status === 'INVALIDATED') {
    return {
      rawPercent: 0,
      rMultiple: 0,
      isClosed: true,
      status: 'INVALIDATED',
      entryPrice: sig.initialPrice || (sig.entryZone ? sig.entryZone.currentPrice : 0) || 0,
      exitOrCurrentPrice: sig.exitPrice || sig.currentPrice || 0,
      isWinning: false,
      usdReturnPercent: 0
    };
  }

  // Guard Clause for PENDING signals (Waiting for entry)
  if (sig.status === 'PENDING') {
    return {
      rawPercent: 0,
      rMultiple: 0,
      isClosed: false,
      status: 'PENDING',
      entryPrice: sig.initialPrice || (sig.entryZone ? sig.entryZone.currentPrice : 0) || 0,
      exitOrCurrentPrice: sig.currentPrice || 0,
      isWinning: false,
      usdReturnPercent: 0
    };
  }

  // Defensive extraction of entry price
  const rawEntry = sig.initialPrice ?? sig.entryZone?.currentPrice ?? 0;
  const entryPrice = typeof rawEntry === 'number' && !isNaN(rawEntry) && rawEntry > 0 ? rawEntry : 0;
  const rawCurrent = sig.currentPrice ?? entryPrice;
  const currentPrice = typeof rawCurrent === 'number' && !isNaN(rawCurrent) && rawCurrent > 0 ? rawCurrent : entryPrice;

  const isClosed = [
    'HIT_T1',
    'HIT_T2',
    'HIT_T3',
    'SL_HIT',
    'CLOSED',
    'CLOSED_BY_REVERSAL',
    'CLOSED_BY_SWAP'
  ].includes(sig.status);

  const priceToUse = isClosed && sig.exitPrice ? sig.exitPrice : currentPrice;

  let rawPercent = 0;
  let rMultiple = 0;
  let usdReturnPercent: number | undefined = undefined;

  // If entryPrice is invalid or zero, fail-safe to 0
  if (entryPrice <= 0 || priceToUse <= 0) {
    return {
      rawPercent: 0,
      rMultiple: 0,
      isClosed,
      status: sig.status,
      entryPrice: 0,
      exitOrCurrentPrice: 0,
      isWinning: false,
      usdReturnPercent: 0
    };
  }

  const entryD = D(entryPrice);
  const priceD = D(priceToUse);
  const rawDiffD = isLong ? priceD.minus(entryD) : entryD.minus(priceD);
  rawPercent = formatDec(rawDiffD.div(entryD).mul(100), 2);

  // Section 11.5: Currency conversion for BIST to base currency (USD)
  if (sig.assetType === 'bist') {
    const initialFx = sig.initialUsdTryRate || currentLiveUsdTryRate || sig.currentUsdTryRate;
    const currentFx = currentLiveUsdTryRate || sig.currentUsdTryRate || initialFx;
    if (initialFx && currentFx && initialFx > 0 && currentFx > 0) {
      const entryUsd = entryD.div(initialFx);
      const exitUsd = priceD.div(currentFx);
      const usdDiffD = isLong ? exitUsd.minus(entryUsd) : entryUsd.minus(exitUsd);
      usdReturnPercent = formatDec(usdDiffD.div(entryUsd).mul(100), 2);
    }
  }

  if (isClosed && sig.realizedRR !== undefined) {
    rMultiple = sig.realizedRR;
  } else if (sig.status === 'SL_HIT') {
    rMultiple = sig.realizedRR !== undefined ? sig.realizedRR : -1.0;
  } else if (sig.status === 'HIT_T3' && !sig.exitPrice && sig.targets?.t3?.rr !== undefined) {
    rMultiple = sig.targets.t3.rr;
  } else if (sig.status === 'HIT_T2' && !sig.exitPrice && sig.targets?.t2?.rr !== undefined) {
    rMultiple = sig.targets.t2.rr;
  } else if (sig.status === 'HIT_T1' && !sig.exitPrice && sig.targets?.t1?.rr !== undefined) {
    rMultiple = sig.targets.t1.rr;
  } else {
    // Determine the original 1R risk distance using initial invalidation level if available (Section 12.1 Upgrade/Trailing)
    const initialStop = (sig.previousValues && sig.previousValues.invalidationLevel) ? sig.previousValues.invalidationLevel : sig.invalidationLevel;
    const stopD = D(initialStop);
    const targetPriceD = D(priceToUse);

    const riskDistanceD = isLong ? entryD.minus(stopD) : stopD.minus(entryD);
    if (riskDistanceD.gt(0)) {
      const pnlDistanceD = isLong ? targetPriceD.minus(entryD) : entryD.minus(targetPriceD);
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
  cumulativeRawPercent: number;
  winningSignalsCount: number;
  losingSignalsCount: number;
  signalsProcessed: number;
  activeAndClosedCount: number;
  baseRiskPercent: number;
} {
  let totalNetRD = D(0);
  let cumulativeRawPercentD = D(0);
  let wins = 0;
  let losses = 0;
  let activeAndClosedCount = 0;

  for (const sig of signals) {
    // Critical Guard: INVALIDATED and PENDING signals must never affect portfolio Net R
    if (sig.status === 'INVALIDATED' || sig.status === 'PENDING') {
      continue;
    }

    activeAndClosedCount++;
    const res = calculateSignalPnL(sig);
    totalNetRD = totalNetRD.plus(D(res.rMultiple));
    cumulativeRawPercentD = cumulativeRawPercentD.plus(D(res.rawPercent));
    
    if (res.rMultiple > 0) wins++;
    else if (res.rMultiple < 0) losses++;
  }

  const totalNetR = formatDec(totalNetRD, 2);
  const cumulativeRawPercent = formatDec(cumulativeRawPercentD, 2);
  const portfolioGrowthPercent = formatDec(totalNetRD.mul(D(baseRiskPercent)), 2);

  return {
    totalNetR,
    portfolioGrowthPercent,
    cumulativeRawPercent,
    winningSignalsCount: wins,
    losingSignalsCount: losses,
    signalsProcessed: signals.length,
    activeAndClosedCount,
    baseRiskPercent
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

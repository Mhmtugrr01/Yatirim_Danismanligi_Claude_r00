/**
 * OLYMPUS DETERMINISTIC BACKTEST CONFIGURATION
 * FAZ 12 — Realistic Backtest, Forward Validation & Overfitting Controls
 * 
 * Strict Forensic Guardrails:
 * 1. Zero Softening: Live production thresholds are never relaxed to make backtest results look attractive.
 * 2. Point-in-Time: Zero lookahead bias. Decisions at bar t rely purely on data up to and including bar t.
 * 3. Conservative Fills: When a single candle breaches both stop-loss and profit target, the stop is
 *    assumed to be triggered first (Worst-Case Filling). Never assume optimistic intrabar pathing.
 * 4. Realistic Costs: Asset-class specific commission, spread, slippage, and borrow/funding rates.
 * 5. Chronological Splits: Train (50%), Validation (25%), Untouched Out-of-Sample Test (25%). No random shuffle.
 * 6. Honest Disclaimers: Zero performance promises, confidence intervals for small samples, and regression warnings.
 */

export interface AssetClassCostConfig {
  commissionBps: number; // bps per side (entry and exit each pay this)
  spreadBps: number;     // bps half-spread or round-trip allowance
  slippageBps: number;   // bps expected slippage per side
  fundingDailyBps: number; // bps per 24 hours of holding time
}

export const ASSET_CLASS_COSTS: Record<string, AssetClassCostConfig> = {
  crypto: {
    commissionBps: 8,      // 0.08% per side (Binance / OKX standard tier)
    spreadBps: 4,          // 0.04% top-of-book bid-ask spread on liquid pairs
    slippageBps: 6,        // 0.06% slippage on stop/limit executions
    fundingDailyBps: 3     // ~0.01% per 8h funding = 0.03% daily
  },
  us_stock: {
    commissionBps: 5,      // $0.005/share equivalent in bps for liquid US large caps
    spreadBps: 3,          // Tight bid-ask spread on S&P500/Nasdaq equities
    slippageBps: 5,        // Typical market impact slippage
    fundingDailyBps: 2     // Margin borrow rate for short positions (~7% annual)
  },
  bist: {
    commissionBps: 15,     // Standard broker commission for BIST equities
    spreadBps: 10,         // Higher spread on BIST constituents
    slippageBps: 10,       // Execution impact slippage
    fundingDailyBps: 12    // High local interest rate cost for leverage/borrow
  },
  commodity: {
    commissionBps: 5,      // XAUUSD spot/CFD commission
    spreadBps: 5,          // Gold bid-ask spread
    slippageBps: 5,        // Gold execution slippage
    fundingDailyBps: 2     // Overnight financing / swap cost
  }
};

export const BACKTEST_EXECUTION_POLICY = {
  // Conservative fill: If both stop and target penetrated in same candle, stop hits first
  fillRule: 'STOP_FIRST_WORST_CASE' as const,
  // Chronological chronological partitions
  chronologicalSplits: {
    trainRatio: 0.50,
    validationRatio: 0.25,
    outOfSampleRatio: 0.25
  },
  // Minimum trades required before any metric is statistically meaningful
  sampleSizeThresholds: {
    minimumSample: 30,
    sufficientSample: 100
  },
  // Parameter Sensitivity Sweep ranges (canonical baseline is [10%, 1.5])
  sensitivityGrid: {
    minPotentialReturnPctOptions: [8, 10, 12],
    minT2RiskRewardRatioOptions: [1.3, 1.5, 1.8]
  }
};

/**
 * Calculates Wilson Score interval for binomial proportions (e.g. Win Rate)
 * with 95% confidence level (z = 1.96).
 */
export function calculateWilsonConfidenceInterval(
  wins: number,
  total: number,
  confidence: number = 0.95
): { lowerPct: number; upperPct: number; marginPct: number } {
  if (total <= 0) {
    return { lowerPct: 0, upperPct: 0, marginPct: 0 };
  }
  const z = 1.96; // 95% confidence
  const p = wins / total;
  const denominator = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denominator;
  const spread = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denominator;

  const lower = Math.max(0, center - spread) * 100;
  const upper = Math.min(1, center + spread) * 100;
  const margin = ((upper - lower) / 2);

  return {
    lowerPct: Number(lower.toFixed(2)),
    upperPct: Number(upper.toFixed(2)),
    marginPct: Number(margin.toFixed(2))
  };
}

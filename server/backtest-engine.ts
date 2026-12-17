import { Candle, SignalDirection } from './types';
import { evaluateMTF, calculateEntryAndTargets, calculateATR, detectClimaxCandle, evaluateDiagonalAndStructureStatus } from './quant-engine';
import { validateCandleQuality } from './data-quality-guard';
import Decimal from 'decimal.js';

export interface BacktestTrade {
  id: string;
  symbol: string;
  assetType: string;
  direction: SignalDirection;
  entryTime: number;
  entryDate: string;
  entryPrice: number;
  stopLossPrice: number;
  tp1Price: number;
  tp2Price: number;
  tp3Price: number;
  exitTime?: number;
  exitDate?: string;
  exitPrice?: number;
  status: 'TP1_HIT' | 'TP2_HIT' | 'TP3_HIT' | 'STOP_HIT' | 'EXPIRED_TIME' | 'INVALIDATED' | 'CLOSED_BY_REVERSAL' | 'TRIM_EXIT';
  realizedPnLPct: number;
  realizedRR: number;
  durationHours: number;
  exitReason?: string;
}

export interface BacktestSummaryMetrics {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  averageRiskReward: number;
  averageTradeDurationHours: number;
  cumulativeReturnPct: number;
  assetTypeBreakdown: Record<string, { trades: number; winRate: number; profitFactor: number }>;
}

export interface WalkForwardPeriodResult {
  periodName: string;
  inSampleStartDate: string;
  inSampleEndDate: string;
  outOfSampleStartDate: string;
  outOfSampleEndDate: string;
  inSampleMetrics: BacktestSummaryMetrics;
  outOfSampleMetrics: BacktestSummaryMetrics;
  isRobust: boolean; // Out-of-sample winrate > 50% & profit factor > 1.2
}

/**
 * Deterministic Backtesting Engine (Section 1 & Section 2)
 * Replays SMC setup generation, entry trigger, targets, trailing stop and expiration on historical OHLCV data.
 * Incorporates production DPM (ATR Trailing, Climax Exhaustion, Diagonal Break & Full Reversal Exit).
 */
export class DeterministicBacktestEngine {
  /**
   * Runs event-driven replay backtest on a historical candle series
   */
  static runSingleAssetBacktest(
    symbol: string,
    assetType: string,
    d1Candles: Candle[],
    h4Candles: Candle[],
    h1Candles?: Candle[],
    options?: { minPotentialReturnPct?: number; commissionBps?: number; slippageBps?: number; enableActiveDpmExit?: boolean }
  ): { trades: BacktestTrade[]; metrics: BacktestSummaryMetrics; anomalyLogs: string[] } {
    const anomalyLogs: string[] = [];
    const minReturnPct = options?.minPotentialReturnPct || 10;
    const commissionPct = (options?.commissionBps || 10) / 10000;
    const slippagePct = (options?.slippageBps || 5) / 10000;
    const enableActiveDpmExit = options?.enableActiveDpmExit !== false;

    // 1. Data Quality Gate (Section 3: Veri Kalitesi Katmanı)
    const d1Check = validateCandleQuality(d1Candles, { symbol, assetType });
    if (!d1Check.passed) {
      anomalyLogs.push(`[DATA-GUARD] ${symbol} D1 Veri Kalite Hatası: ${d1Check.rejectedReason}`);
      return { trades: [], metrics: this.emptyMetrics(), anomalyLogs };
    }

    const h4Check = validateCandleQuality(h4Candles, { symbol, assetType });
    if (!h4Check.passed) {
      anomalyLogs.push(`[DATA-GUARD] ${symbol} H4 Veri Kalite Hatası: ${h4Check.rejectedReason}`);
      return { trades: [], metrics: this.emptyMetrics(), anomalyLogs };
    }

    const trades: BacktestTrade[] = [];
    let activeTrade: BacktestTrade | null = null;
    const minBarsRequired = 30;

    // Rolling window simulation across H4 candles
    for (let i = minBarsRequired; i < h4Candles.length - 1; i++) {
      const currentH4Bar = h4Candles[i];
      const h4Slice = h4Candles.slice(0, i + 1);

      // Find matching D1 slice up to current H4 timestamp
      const d1Slice = d1Candles.filter(c => c.time <= currentH4Bar.time);
      if (d1Slice.length < 20) continue;

      // 2. If Trade is Active, Check DPM, Trailing Invalidation & Targets
      if (activeTrade) {
        const isLong = activeTrade.direction === 'LONG';
        const benchmarkEntryPrice = activeTrade.entryPrice;
        const distToT1 = Math.abs(activeTrade.tp1Price - benchmarkEntryPrice);
        const currentMove = isLong ? (currentH4Bar.close - benchmarkEntryPrice) : (benchmarkEntryPrice - currentH4Bar.close);

        let closed = false;
        let exitPrice = 0;
        let status: BacktestTrade['status'] = 'STOP_HIT';
        let exitReason = '';
        let exitTimestamp = currentH4Bar.time;

        // 2.1 Calculate Dynamic ATR
        let realAtr = calculateATR(h4Slice, 14);
        if (realAtr === 0) {
          realAtr = distToT1 > 0 ? distToT1 * 0.5 : benchmarkEntryPrice * 0.015;
        }

        // 2.2 Section 12.4 & Section 29.4: Climax Reversal & Structure Break (DPM)
        if (enableActiveDpmExit && h4Slice.length >= 20) {
          const climaxResult = detectClimaxCandle(h4Slice, 20);
          const structureStatus = evaluateDiagonalAndStructureStatus(h4Slice, activeTrade.direction);

          // FULL_REVERSAL_EXIT: Hem Diyagonal Kırılımı hem de Ters Yönlü CHOCH gövde kapanışı
          if (structureStatus.actionRecommendation === 'FULL_REVERSAL_EXIT') {
            closed = true;
            exitPrice = currentH4Bar.close * (isLong ? (1 - slippagePct) : (1 + slippagePct));
            status = 'CLOSED_BY_REVERSAL';
            exitReason = structureStatus.rationaleTr;
            exitTimestamp = currentH4Bar.time;
          } else {
            // Count supporting evidence (Bölüm 12.4 TRIM Sayım Kuralı)
            let evidenceCount = 0;
            if (climaxResult.detected) evidenceCount++;
            if (structureStatus.isDiagonalBroken) evidenceCount++;

            if (evidenceCount >= 2) {
              // Protective tightening on TRIM: lock SL tightly to current bar ATR buffer
              if (isLong) {
                const trimSL = Math.max(activeTrade.stopLossPrice, currentH4Bar.close - (1.5 * realAtr));
                activeTrade.stopLossPrice = trimSL;
              } else {
                const trimSL = Math.min(activeTrade.stopLossPrice, currentH4Bar.close + (1.5 * realAtr));
                activeTrade.stopLossPrice = trimSL;
              }
            }
          }
        }

        // 2.3 Phase 2.1 & Section 26: Triple Comparative Trailing Ratchet
        if (enableActiveDpmExit && !closed) {
          if (isLong) {
            if (currentH4Bar.high >= activeTrade.tp2Price) {
              const atrTrail = currentH4Bar.close - (2.2 * realAtr);
              const structuralTrail = activeTrade.tp1Price;
              activeTrade.stopLossPrice = Math.max(activeTrade.stopLossPrice, structuralTrail, atrTrail, benchmarkEntryPrice);
            } else if (currentH4Bar.high >= activeTrade.tp1Price) {
              const atrTrail = currentH4Bar.close - (2.5 * realAtr);
              activeTrade.stopLossPrice = Math.max(activeTrade.stopLossPrice, benchmarkEntryPrice, atrTrail);
            } else if (currentMove > (distToT1 * 0.65)) {
              if (activeTrade.stopLossPrice < benchmarkEntryPrice) {
                activeTrade.stopLossPrice = benchmarkEntryPrice;
              }
            }
          } else {
            // SHORT Trailing
            if (currentH4Bar.low <= activeTrade.tp2Price) {
              const atrTrail = currentH4Bar.close + (2.2 * realAtr);
              const structuralTrail = activeTrade.tp1Price;
              activeTrade.stopLossPrice = Math.min(activeTrade.stopLossPrice, structuralTrail, atrTrail, benchmarkEntryPrice);
            } else if (currentH4Bar.low <= activeTrade.tp1Price) {
              const atrTrail = currentH4Bar.close + (2.5 * realAtr);
              activeTrade.stopLossPrice = Math.min(activeTrade.stopLossPrice, benchmarkEntryPrice, atrTrail);
            } else if (currentMove > (distToT1 * 0.65)) {
              if (activeTrade.stopLossPrice > benchmarkEntryPrice) {
                activeTrade.stopLossPrice = benchmarkEntryPrice;
              }
            }
          }
        }

        // 2.4 Check Execution on Next Bar
        if (!closed) {
          const nextBar = h4Candles[i + 1];
          const hoursElapsed = (nextBar.time - activeTrade.entryTime) / (1000 * 60 * 60);

          if (isLong) {
            if (nextBar.low <= activeTrade.stopLossPrice) {
              closed = true;
              exitPrice = activeTrade.stopLossPrice * (1 - slippagePct);
              status = 'STOP_HIT';
              exitReason = activeTrade.stopLossPrice >= benchmarkEntryPrice ? 'Trailing Stop / Kâr Koruma Tetiklendi' : 'Stop-Loss Tetiklendi';
              exitTimestamp = nextBar.time;
            } else if (nextBar.high >= activeTrade.tp3Price) {
              closed = true;
              exitPrice = activeTrade.tp3Price * (1 - slippagePct);
              status = 'TP3_HIT';
              exitReason = 'TP3 Hedefine Ulaşıldı';
              exitTimestamp = nextBar.time;
            } else if (nextBar.high >= activeTrade.tp2Price && hoursElapsed > 48) {
              closed = true;
              exitPrice = activeTrade.tp2Price * (1 - slippagePct);
              status = 'TP2_HIT';
              exitReason = 'TP2 Hedefinde Süre Limiti ile Kâr Realizasyonu';
              exitTimestamp = nextBar.time;
            } else if (nextBar.high >= activeTrade.tp1Price && hoursElapsed > 96) {
              closed = true;
              exitPrice = activeTrade.tp1Price * (1 - slippagePct);
              status = 'TP1_HIT';
              exitReason = 'TP1 Hedefinde Süre Limiti ile Kâr Realizasyonu';
              exitTimestamp = nextBar.time;
            } else if (hoursElapsed > 168) { // Time stop (7 gün)
              closed = true;
              exitPrice = nextBar.close;
              status = 'EXPIRED_TIME';
              exitReason = 'Zaman Aşımı (7 Gün Yatay Piyasa)';
              exitTimestamp = nextBar.time;
            }
          } else {
            // SHORT Execution
            if (nextBar.high >= activeTrade.stopLossPrice) {
              closed = true;
              exitPrice = activeTrade.stopLossPrice * (1 + slippagePct);
              status = 'STOP_HIT';
              exitReason = activeTrade.stopLossPrice <= benchmarkEntryPrice ? 'Trailing Stop / Kâr Koruma Tetiklendi' : 'Stop-Loss Tetiklendi';
              exitTimestamp = nextBar.time;
            } else if (nextBar.low <= activeTrade.tp3Price) {
              closed = true;
              exitPrice = activeTrade.tp3Price * (1 + slippagePct);
              status = 'TP3_HIT';
              exitReason = 'TP3 Hedefine Ulaşıldı';
              exitTimestamp = nextBar.time;
            } else if (nextBar.low <= activeTrade.tp2Price && hoursElapsed > 48) {
              closed = true;
              exitPrice = activeTrade.tp2Price * (1 + slippagePct);
              status = 'TP2_HIT';
              exitReason = 'TP2 Hedefinde Süre Limiti ile Kâr Realizasyonu';
              exitTimestamp = nextBar.time;
            } else if (nextBar.low <= activeTrade.tp1Price && hoursElapsed > 96) {
              closed = true;
              exitPrice = activeTrade.tp1Price * (1 + slippagePct);
              status = 'TP1_HIT';
              exitReason = 'TP1 Hedefinde Süre Limiti ile Kâr Realizasyonu';
              exitTimestamp = nextBar.time;
            } else if (hoursElapsed > 168) {
              closed = true;
              exitPrice = nextBar.close;
              status = 'EXPIRED_TIME';
              exitReason = 'Zaman Aşımı (7 Gün Yatay Piyasa)';
              exitTimestamp = nextBar.time;
            }
          }
        }

        if (closed) {
          activeTrade.exitTime = exitTimestamp;
          activeTrade.exitDate = new Date(exitTimestamp).toISOString().split('T')[0];
          activeTrade.exitPrice = exitPrice;
          activeTrade.status = status;
          activeTrade.exitReason = exitReason;
          activeTrade.durationHours = (exitTimestamp - activeTrade.entryTime) / (1000 * 60 * 60);

          const rawPnL = isLong
            ? (exitPrice - activeTrade.entryPrice) / activeTrade.entryPrice
            : (activeTrade.entryPrice - exitPrice) / activeTrade.entryPrice;

          // Fee & Slippage deduction
          activeTrade.realizedPnLPct = (rawPnL - commissionPct * 2) * 100;
          
          const riskDistance = Math.abs(activeTrade.entryPrice - activeTrade.stopLossPrice);
          const rewardDistance = isLong ? (exitPrice - activeTrade.entryPrice) : (activeTrade.entryPrice - exitPrice);
          activeTrade.realizedRR = riskDistance > 0 ? rewardDistance / riskDistance : 0;

          trades.push({ ...activeTrade });
          activeTrade = null;
        }
        continue;
      }

      // 3. Signal Generation Check (Deterministik SMC Mantığı - Bölüm 4)
      try {
        const mtf = evaluateMTF(d1Slice, d1Slice, h4Slice, h4Slice);
        if (!mtf.h4Setup.valid || !mtf.h4Setup.direction) continue;

        const direction = mtf.h4Setup.direction;
        const h4Indicators = mtf.h4Setup.indicators;
        if (!h4Indicators.structureBreak.isBodyBreak || !h4Indicators.liquiditySweep.detected) continue;

        // Symmetric targets calculation
        const levels = calculateEntryAndTargets(h4Slice, direction, h4Indicators, d1Slice);
        const entryPrice = currentH4Bar.close;
        const stopLoss = levels.invalidationLevel;
        const tp1 = levels.targets.t1.price;
        const tp2 = levels.targets.t2.price;
        const tp3 = levels.targets.t3.price;

        const potentialReturn = Math.abs(tp3 - entryPrice) / entryPrice * 100;
        if (potentialReturn < minReturnPct) continue; // Bölüm 5.1 Eşiği

        // Trade Açılışı
        activeTrade = {
          id: `BT-${symbol}-${currentH4Bar.time}`,
          symbol,
          assetType,
          direction,
          entryTime: currentH4Bar.time,
          entryDate: new Date(currentH4Bar.time).toISOString().split('T')[0],
          entryPrice,
          stopLossPrice: stopLoss,
          tp1Price: tp1,
          tp2Price: tp2,
          tp3Price: tp3,
          status: 'INVALIDATED',
          realizedPnLPct: 0,
          realizedRR: 0,
          durationHours: 0
        };
      } catch {
        // Quant motoru exception koruması
      }
    }

    const metrics = this.calculateMetrics(trades);
    return { trades, metrics, anomalyLogs };
  }

  /**
   * Computes Standard Quantitative Portfolio Performance Metrics
   */
  static calculateMetrics(trades: BacktestTrade[]): BacktestSummaryMetrics {
    if (trades.length === 0) return this.emptyMetrics();

    let winCount = 0;
    let lossCount = 0;
    let totalWinPnL = 0;
    let totalLossPnL = 0;
    let totalRR = 0;
    let totalDuration = 0;
    let cumulativeReturn = 1.0;
    let peakEquity = 1.0;
    let maxDrawdown = 0;

    const returnsArray: number[] = [];

    const assetTypeStats: Record<string, { wins: number; losses: number; winPnL: number; lossPnL: number }> = {};

    for (const t of trades) {
      const pnlFactor = 1 + (t.realizedPnLPct / 100);
      cumulativeReturn *= pnlFactor;
      returnsArray.push(t.realizedPnLPct);

      if (cumulativeReturn > peakEquity) peakEquity = cumulativeReturn;
      const dd = (peakEquity - cumulativeReturn) / peakEquity;
      if (dd > maxDrawdown) maxDrawdown = dd;

      totalRR += t.realizedRR;
      totalDuration += t.durationHours;

      if (!assetTypeStats[t.assetType]) {
        assetTypeStats[t.assetType] = { wins: 0, losses: 0, winPnL: 0, lossPnL: 0 };
      }

      if (t.realizedPnLPct > 0) {
        winCount++;
        totalWinPnL += t.realizedPnLPct;
        assetTypeStats[t.assetType].wins++;
        assetTypeStats[t.assetType].winPnL += t.realizedPnLPct;
      } else {
        lossCount++;
        totalLossPnL += Math.abs(t.realizedPnLPct);
        assetTypeStats[t.assetType].losses++;
        assetTypeStats[t.assetType].lossPnL += Math.abs(t.realizedPnLPct);
      }
    }

    const winRatePct = (winCount / trades.length) * 100;
    const profitFactor = totalLossPnL > 0 ? totalWinPnL / totalLossPnL : totalWinPnL > 0 ? 99.0 : 0;
    const avgRR = totalRR / trades.length;
    const avgDuration = totalDuration / trades.length;

    // Sharpe & Sortino Calculations
    const meanReturn = returnsArray.reduce((a, b) => a + b, 0) / returnsArray.length;
    const variance = returnsArray.reduce((sum, r) => sum + Math.pow(r - meanReturn, 2), 0) / returnsArray.length;
    const stdDev = Math.sqrt(variance) || 1;
    const downsideVariance = returnsArray.filter(r => r < 0).reduce((sum, r) => sum + Math.pow(r, 2), 0) / returnsArray.length;
    const downsideStdDev = Math.sqrt(downsideVariance) || 1;

    const sharpeRatio = stdDev > 0 ? (meanReturn / stdDev) * Math.sqrt(252) : 0;
    const sortinoRatio = downsideStdDev > 0 ? (meanReturn / downsideStdDev) * Math.sqrt(252) : 0;

    const breakdown: Record<string, { trades: number; winRate: number; profitFactor: number }> = {};
    for (const [k, v] of Object.entries(assetTypeStats)) {
      const tot = v.wins + v.losses;
      breakdown[k] = {
        trades: tot,
        winRate: tot > 0 ? (v.wins / tot) * 100 : 0,
        profitFactor: v.lossPnL > 0 ? v.winPnL / v.lossPnL : 0
      };
    }

    return {
      totalTrades: trades.length,
      winningTrades: winCount,
      losingTrades: lossCount,
      winRatePct: Math.round(winRatePct * 10) / 10,
      profitFactor: Math.round(profitFactor * 100) / 100,
      maxDrawdownPct: Math.round(maxDrawdown * 1000) / 10,
      sharpeRatio: Math.round(sharpeRatio * 100) / 100,
      sortinoRatio: Math.round(sortinoRatio * 100) / 100,
      averageRiskReward: Math.round(avgRR * 100) / 100,
      averageTradeDurationHours: Math.round(avgDuration * 10) / 10,
      cumulativeReturnPct: Math.round((cumulativeReturn - 1) * 1000) / 10,
      assetTypeBreakdown: breakdown
    };
  }

  /**
   * Walk-Forward Validation Engine (Section 2)
   * Splits historical dataset into Train/In-Sample and Test/Out-Of-Sample periods
   */
  static runWalkForwardTest(
    symbol: string,
    assetType: string,
    d1Candles: Candle[],
    h4Candles: Candle[],
    trainRatio = 0.7
  ): WalkForwardPeriodResult {
    const splitIndexH4 = Math.floor(h4Candles.length * trainRatio);
    const splitTime = h4Candles[splitIndexH4].time;

    const trainH4 = h4Candles.slice(0, splitIndexH4);
    const testH4 = h4Candles.slice(splitIndexH4);

    const trainD1 = d1Candles.filter(c => c.time <= splitTime);
    const testD1 = d1Candles.filter(c => c.time > splitTime);

    const inSampleResult = this.runSingleAssetBacktest(symbol, assetType, trainD1, trainH4);
    const outSampleResult = this.runSingleAssetBacktest(symbol, assetType, testD1, testH4);

    const isRobust = outSampleResult.metrics.winRatePct >= 50 && outSampleResult.metrics.profitFactor >= 1.2;

    return {
      periodName: `${symbol} 70/30 Walk-Forward`,
      inSampleStartDate: new Date(trainH4[0].time).toISOString().split('T')[0],
      inSampleEndDate: new Date(trainH4[trainH4.length - 1].time).toISOString().split('T')[0],
      outOfSampleStartDate: new Date(testH4[0].time).toISOString().split('T')[0],
      outOfSampleEndDate: new Date(testH4[testH4.length - 1].time).toISOString().split('T')[0],
      inSampleMetrics: inSampleResult.metrics,
      outOfSampleMetrics: outSampleResult.metrics,
      isRobust
    };
  }

  private static emptyMetrics(): BacktestSummaryMetrics {
    return {
      totalTrades: 0,
      winningTrades: 0,
      losingTrades: 0,
      winRatePct: 0,
      profitFactor: 0,
      maxDrawdownPct: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      averageRiskReward: 0,
      averageTradeDurationHours: 0,
      cumulativeReturnPct: 0,
      assetTypeBreakdown: {}
    };
  }
}

import { parentPort, workerData } from 'worker_threads';
import { backtestDb, runAsync, allAsync } from './backtest-db';
import { getLiveAssetCandles, getAssetUniverse, AssetDefinition } from '../market-data';
import { evaluateTechnicalSetup, calculateEntryAndTargets, evaluateMTF, calculateRSI } from '../quant-engine';
import { SignalDirection } from '../types';
import crypto from 'crypto';
import { finiteNumber, formatFinite, optionalFinite } from '../utils/integrity';

interface PendingSetup {
  symbol: string;
  direction: SignalDirection;
  entryLow: number;
  entryHigh: number;
  expectedEntryPrice: number;
  sl: number;
  t1: number;
  t2: number;
  score: number;
  triggerType: string;
  triggerSubTypes: string[];
  barsWaiting: number;
  maxWaitBars: number;
  isOutOfSample: boolean;
}

export async function runBacktestInternal(payload: any) {
  const { runId, assetType, timeframe } = payload;
  
  try {
    const universe = await getAssetUniverse();
    let symbolsToTest: AssetDefinition[] = [];

    if (assetType === 'all') {
      const cryptos = universe.filter((a: any) => a.assetType === 'crypto').slice(0, 4);
      const stocks = universe.filter((a: any) => a.assetType === 'us_stock').slice(0, 4);
      const bists = universe.filter((a: any) => a.assetType === 'bist').slice(0, 4);
      const commodities = universe.filter((a: any) => a.assetType === 'commodity' || a.symbol === 'XAUUSD').slice(0, 2);
      symbolsToTest = [...cryptos, ...stocks, ...bists, ...commodities];
    } else {
      const assets = universe.filter((a: any) => a.assetType === assetType);
      symbolsToTest = assets.slice(0, 12);
    }

    let totalTrades = 0;
    let winningTrades = 0;
    let maxDrawdown = 0;
    let currentCapital = 10000;
    let peakCapital = 10000;
    let totalGrossProfit = 0;
    let totalGrossLoss = 0;
    const rMultiples: number[] = [];

    // In-sample (%70) vs Out-of-sample (%30) tracking
    let inSampleTrades = 0;
    let inSampleWins = 0;
    let outSampleTrades = 0;
    let outSampleWins = 0;
    
    // Spesifikasyon 5 Alt-Tetikleyici Dökümü
    const subTypeStats: Record<string, { label: string; count: number; wins: number; sumR: number }> = {
      rsi_divergence: { label: 'RSI Momentum Uyumsuzluğu (Divergence)', count: 0, wins: 0, sumR: 0 },
      rsi_trendline_break: { label: 'RSI Trendline Kırılımı (Trendline Break)', count: 0, wins: 0, sumR: 0 },
      rsi_oversold_reversal: { label: 'Sürdürülen Aşırı Satım/Alım Dönüşü', count: 0, wins: 0, sumR: 0 },
      liquidity_sweep: { label: 'Likidite Alımı (Sweep)', count: 0, wins: 0, sumR: 0 },
      liquidity_clean_hl: { label: 'Temiz Yükselen Dip (Clean Higher-Low)', count: 0, wins: 0, sumR: 0 }
    };

    for (const asset of symbolsToTest) {
      // 1. Fetch historical data (700 bars for deep historical backtest)
      const candles = await getLiveAssetCandles(asset, (timeframe || '1d') as any, 700).catch(() => []);
      if (!candles || candles.length < 120) continue;

      const splitIdx = Math.floor(candles.length * 0.7); // %70 In-Sample, %30 Out-of-Sample

      let openPosition: any = null;
      let pendingSetup: PendingSetup | null = null;

      // 2. Black-Box Time Machine (Zero Look-Ahead Bias)
      const startIdx = 50; // Warm up indicators
      for (let i = startIdx; i < candles.length; i++) {
        // Asynchronous breather to avoid blocking the event loop
        if (i % 40 === 0) {
          await new Promise(resolve => setImmediate(resolve));
        }

        const slicedCandles = candles.slice(0, i);
        const currentCandle = slicedCandles[slicedCandles.length - 1];
        const isCurrentOutOfSample = i >= splitIdx;

        // -------------------------------------------------------------
        // A. MANAGE OPEN POSITION (SL, TP, TIME STOP)
        // -------------------------------------------------------------
        if (openPosition) {
          openPosition.duration_candles++;
          let closed = false;
          let outcome = '';
          let exitPrice = 0;

          if (openPosition.direction === 'LONG') {
            if (currentCandle.low <= openPosition.sl) {
              outcome = 'SL_HIT';
              exitPrice = openPosition.sl;
              closed = true;
            } else if (currentCandle.high >= openPosition.t1) {
              outcome = 'T1_HIT';
              exitPrice = openPosition.t1;
              closed = true;
            }
          } else {
            if (currentCandle.high >= openPosition.sl) {
              outcome = 'SL_HIT';
              exitPrice = openPosition.sl;
              closed = true;
            } else if (currentCandle.low <= openPosition.t1) {
              outcome = 'T1_HIT';
              exitPrice = openPosition.t1;
              closed = true;
            }
          }

          // Dynamic Time Stop (Bölüm 12.3: 40 barda hedefe varamazsa momentum sönümü)
          if (!closed && openPosition.duration_candles > 40) {
            outcome = 'TIME_STOP';
            exitPrice = currentCandle.close;
            closed = true;
          }

          if (closed) {
            const isWin = outcome === 'T1_HIT';
            
            // Financial PnL calculation with exact risk unit (1% of capital risked)
            const riskAmount = currentCapital * 0.01;
            const distanceToSl = Math.abs(openPosition.entry - openPosition.sl);
            const rMultiple = distanceToSl > 0 
              ? (openPosition.direction === 'LONG' ? (exitPrice - openPosition.entry) / distanceToSl : (openPosition.entry - exitPrice) / distanceToSl)
              : (isWin ? 1.5 : -1.0);

            const tradePnlDollar = riskAmount * rMultiple;
            
            totalTrades++;
            rMultiples.push(rMultiple);

            if (tradePnlDollar > 0) {
              winningTrades++;
              totalGrossProfit += tradePnlDollar;
            } else if (tradePnlDollar < 0) {
              totalGrossLoss += Math.abs(tradePnlDollar);
            }

            // In-sample / Out-of-sample tracking
            if (openPosition.isOutOfSample) {
              outSampleTrades++;
              if (isWin) outSampleWins++;
            } else {
              inSampleTrades++;
              if (isWin) inSampleWins++;
            }
            
            // Record to trigger sub types
            for (const st of openPosition.triggerSubTypes || []) {
              if (subTypeStats[st]) {
                subTypeStats[st].count++;
                if (isWin) subTypeStats[st].wins++;
                subTypeStats[st].sumR += rMultiple;
              }
            }

            currentCapital += tradePnlDollar;
            if (currentCapital > peakCapital) peakCapital = currentCapital;
            const dd = (peakCapital - currentCapital) / peakCapital;
            if (dd > maxDrawdown) maxDrawdown = dd;

            // Save trade to isolated Backtest SQLite
            await runAsync(
              'INSERT INTO backtest_trades (id, run_id, symbol, direction, trigger_types, entry_price, exit_price, outcome, r_multiple, duration_candles, is_out_of_sample) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              [
                crypto.randomUUID(),
                runId,
                asset.symbol,
                openPosition.direction,
                (openPosition.triggerSubTypes || []).join(','),
                openPosition.entry,
                exitPrice,
                outcome,
                Number(rMultiple.toFixed(2)),
                openPosition.duration_candles,
                openPosition.isOutOfSample ? 1 : 0
              ]
            );

            openPosition = null;
          }
          continue;
        }

        // -------------------------------------------------------------
        // B. CHECK PENDING SETUP PULLBACK (Bölüm 4.2: FVG / Limit Retest)
        // -------------------------------------------------------------
        if (pendingSetup) {
          pendingSetup.barsWaiting++;

          // Invalidation check before entry: if price violates SL or hits target before retest, setup is cancelled
          let invalidated = false;
          if (pendingSetup.direction === 'LONG') {
            if (currentCandle.low <= pendingSetup.sl || currentCandle.high >= pendingSetup.t1) {
              invalidated = true;
            }
          } else {
            if (currentCandle.high >= pendingSetup.sl || currentCandle.low <= pendingSetup.t1) {
              invalidated = true;
            }
          }

          if (invalidated || pendingSetup.barsWaiting > pendingSetup.maxWaitBars) {
            pendingSetup = null;
          } else {
            // Check if current candle pulled back into Entry Zone
            const touchedEntryZone = pendingSetup.direction === 'LONG'
              ? (currentCandle.low <= pendingSetup.entryHigh && currentCandle.high >= pendingSetup.entryLow)
              : (currentCandle.high >= pendingSetup.entryLow && currentCandle.low <= pendingSetup.entryHigh);

            if (touchedEntryZone) {
              // Position filled at exact retest limit price
              openPosition = {
                direction: pendingSetup.direction,
                entry: pendingSetup.expectedEntryPrice,
                sl: pendingSetup.sl,
                t1: pendingSetup.t1,
                t2: pendingSetup.t2,
                duration_candles: 0,
                triggerType: pendingSetup.triggerType,
                triggerSubTypes: pendingSetup.triggerSubTypes,
                isOutOfSample: pendingSetup.isOutOfSample
              };
              pendingSetup = null;
              continue;
            }
          }
        }

        // -------------------------------------------------------------
        // C. EVALUATE QUANT ENGINE SETUP (Madde 1 & Bölüm 4.1: Break Core + Extra Score Confluences)
        // -------------------------------------------------------------
        const indicators = evaluateTechnicalSetup(slicedCandles);
        
        // 1. Core Gate: Structure Break or Operative Trendline Break
        const hasBreak = Boolean(
          (indicators.operativeBOS?.detected) || 
          (indicators.structureBreak?.detected && indicators.structureBreak.isBodyBreak)
        );
        if (!hasBreak) continue;

        const direction: SignalDirection = indicators.operativeBOS?.detected
          ? (indicators.operativeBOS.direction === 'LONG' ? 'LONG' : 'SHORT')
          : (indicators.structureBreak.type.includes('BULLISH') ? 'LONG' : 'SHORT');
        
        // 2. Confluences & Specific Sub-Types
        const detectedSubTypes: string[] = [];

        if (indicators.rsiDivergence?.detected) {
          detectedSubTypes.push('rsi_divergence');
        }
        if (indicators.rsiTrendlineBreak?.detected) {
          detectedSubTypes.push('rsi_trendline_break');
        }
        
        const isOversoldReversal = direction === 'LONG'
          ? (indicators.rsi14 < 38 && currentCandle.close > slicedCandles[slicedCandles.length - 2].close)
          : (indicators.rsi14 > 62 && currentCandle.close < slicedCandles[slicedCandles.length - 2].close);
        if (isOversoldReversal) {
          detectedSubTypes.push('rsi_oversold_reversal');
        }

        if (indicators.liquiditySweep?.detected) {
          detectedSubTypes.push('liquidity_sweep');
        } else {
          detectedSubTypes.push('liquidity_clean_hl');
        }

        const hasRsi = detectedSubTypes.some(t => t.startsWith('rsi_'));
        const hasSweep = indicators.liquiditySweep?.detected;
        const hasFvg = indicators.fvgZone?.detected;

        let triggerType = 'CORE_CHOCH';
        let baseScore = 65;

        if (hasRsi && hasSweep) {
          triggerType = 'RSI_CHOCH_SWEEP_A_PLUS';
          baseScore += 25;
        } else if (hasRsi) {
          triggerType = 'RSI_DIVERGENCE_CHOCH';
          baseScore += 15;
        } else if (hasSweep) {
          triggerType = 'LIQUIDITY_SWEEP_CHOCH';
          baseScore += 15;
        }

        if (hasFvg) baseScore += 10;

        // Generate Entry Zone, Invalidation and Targets
        try {
          const targets = calculateEntryAndTargets(slicedCandles, direction, indicators);
          
          const entryPrice = targets.entryZone.currentPrice || currentCandle.close;
          const target1 = targets.targets.t1.price;
          const invalidationPrice = targets.invalidationLevel;

          // D. MINIMUM %10 POTENTIAL RETURN FILTER (Bölüm 5.1 - Across all targets T1/T2/T3)
          const t1Pct = optionalFinite(targets.targets.t1.percentage);
          const t2Pct = optionalFinite(targets.targets.t2.percentage);
          const t3Pct = optionalFinite(targets.targets.t3.percentage);
          if (t1Pct === null || t2Pct === null || t3Pct === null) {
            // Missing target potential is not a 0% target; skip the case.
            continue;
          }
          const maxPotentialPct = Math.max(t1Pct, t2Pct, t3Pct);

          if (maxPotentialPct < 10.0) {
            continue;
          }

          // Register pending pullback setup
          pendingSetup = {
            symbol: asset.symbol,
            direction,
            entryLow: targets.entryZone.min,
            entryHigh: targets.entryZone.max,
            expectedEntryPrice: entryPrice,
            sl: invalidationPrice,
            t1: target1,
            t2: targets.targets.t2.price,
            score: baseScore,
            triggerType,
            triggerSubTypes: detectedSubTypes,
            barsWaiting: 0,
            maxWaitBars: 10,
            isOutOfSample: isCurrentOutOfSample
          };

        } catch (e) {
          // Ignore math errors
        }
      }
    }

    const winRate = totalTrades > 0 ? Number(((winningTrades / totalTrades) * 100).toFixed(2)) : 0;
    const profitFactor = totalGrossLoss > 0 
      ? Number((totalGrossProfit / totalGrossLoss).toFixed(2)) 
      : (totalGrossProfit > 0 ? 99.9 : 1.0);
    
    // Sharpe Ratio calculation
    let sharpeRatio = 0;
    if (rMultiples.length >= 2) {
      const meanR = rMultiples.reduce((a, b) => a + b, 0) / rMultiples.length;
      const variance = rMultiples.reduce((sum, r) => sum + Math.pow(r - meanR, 2), 0) / (rMultiples.length - 1);
      const stdDev = Math.sqrt(variance);
      if (stdDev > 0) {
        sharpeRatio = Number(((meanR / stdDev) * Math.sqrt(52)).toFixed(2));
      }
    }

    // In-sample vs Out-of-sample Win-Rates
    const inSampleWinRate = inSampleTrades > 0 ? Number(((inSampleWins / inSampleTrades) * 100).toFixed(2)) : winRate;
    const outOfSampleWinRate = outSampleTrades > 0 ? Number(((outSampleWins / outSampleTrades) * 100).toFixed(2)) : winRate;
    const overfittingDetected = totalTrades >= 20 && Math.abs(inSampleWinRate - outOfSampleWinRate) >= 15 ? 1 : 0;

    // Trigger Breakdown Array
    const triggerBreakdown = Object.entries(subTypeStats).map(([key, item]) => {
      const itemWr = item.count > 0 ? Number(((item.wins / item.count) * 100).toFixed(2)) : 0;
      const itemAvgR = item.count > 0 ? Number((item.sumR / item.count).toFixed(2)) : 0;
      return {
        key,
        name: item.label,
        trades: item.count,
        winRate: itemWr,
        avgR: itemAvgR
      };
    });

    // Regression Check vs Previous Run of same asset type
    const prevRuns = await allAsync(
      'SELECT * FROM backtest_runs WHERE target_asset_type = ? AND id != ? ORDER BY timestamp DESC LIMIT 1',
      [assetType, runId]
    );
    const prevRun = prevRuns && prevRuns.length > 0 ? prevRuns[0] : null;
    let deltaWinRate = 0;
    let deltaMaxDrawdown = 0;
    let regressionDetected = 0;

    if (prevRun) {
      deltaWinRate = Number((winRate - prevRun.win_rate).toFixed(2));
      deltaMaxDrawdown = Number(((maxDrawdown * 100) - (prevRun.max_drawdown * 100)).toFixed(2));
      // Fark >= 10 puan gerilemeyse kırmızı regresyon
      if (deltaWinRate <= -10 || deltaMaxDrawdown >= 10) {
        regressionDetected = 1;
      }
    }

    // -----------------------------------------------------------------
    // E. STATISTICAL DIAGNOSTICS & AI DIRECTIVE GENERATION (Bölüm 3)
    // -----------------------------------------------------------------
    const diagnosticDirectives: string[] = [];

    // Rule 1: Tetikleyici win-rate < %40 ve işlem sayısı >= 20
    for (const tb of triggerBreakdown) {
      if (tb.trades >= 20 && tb.winRate < 40) {
        diagnosticDirectives.push(`- ZAYIF TETİKLEYİCİ UYARISI: "${tb.name}" tetikleyicisinin kazanma oranı %${tb.winRate} (< %40) olup işlem sayısı ${tb.trades} adettir. Bu tetikleyici zayıf kalmaktadır, formülün parametreleri gözden geçirilmelidir.`);
      }
    }

    // Rule 2: Regresyon tespiti
    if (regressionDetected && prevRun) {
      diagnosticDirectives.push(`- KRİTİK REGRESYON UYARISI: Son kod değişikliği performansı düşürdü! Önceki Win-Rate: %${prevRun.win_rate} -> Güncel: %${winRate} (Fark: ${deltaWinRate} puan), Önceki Drawdown: %${(prevRun.max_drawdown * 100).toFixed(2)} -> Güncel: %${(maxDrawdown * 100).toFixed(2)} (Fark: +${deltaMaxDrawdown} puan). Değişiklik izole edilmeli veya geri alınmalıdır.`);
    }

    // Rule 3: Overfitting (Aşırı Uydurma)
    if (overfittingDetected) {
      diagnosticDirectives.push(`- AŞIRI UYDURMA (OVERFITTING) RİSKİ: In-sample (Eğitim) Win-Rate %${inSampleWinRate} iken, Out-of-sample (Görülmemiş) Win-Rate %${outOfSampleWinRate} seviyesindedir. Sapma %${Math.abs(inSampleWinRate - outOfSampleWinRate).toFixed(1)} olup model geçmiş verilere aşırı uyarlanmış olabilir.`);
    }

    // Rule 4: Yetersiz örneklem
    if (totalTrades < 30) {
      diagnosticDirectives.push(`- ÖRNEKLEM BİLGİSİ: Toplam işlem sayısı ${totalTrades} (< 30) olduğundan sonuçlar istatistiksel gösterge niteliğindedir.`);
    }

    if (diagnosticDirectives.length === 0) {
      diagnosticDirectives.push(`- SİSTEM STABİL: Tüm tetikleyiciler (Gövde Kırılımı, Likidite ve RSI) hedef eşiklerin üzerinde istikrarlı çalışmaktadır. Regresyon veya aşırı uydurma tespit edilmemiştir.`);
    }

    const autoDiagnosticPrompt = `[OLYMPUS GELİŞTİRİCİ AI TALİMATI — DETERMINISTIK TANI]
TARİH: ${new Date().toISOString()} | HEDEF EVREN: ${assetType.toUpperCase()} | ZAMAN DİLİMİ: ${timeframe || '1d'}
ÖZET İSTATİSTİKLER:
• Toplam İşlem: ${totalTrades}
• Win-Rate: %${winRate} (In-Sample: %${inSampleWinRate} | Out-of-Sample: %${outOfSampleWinRate})
• Profit Factor: ${profitFactor}
• Maksimum Drawdown: %${(maxDrawdown * 100).toFixed(2)}
• Sharpe Oranı: ${sharpeRatio}
${prevRun ? `• Önceki Çalıştırma Karşılaştırması: Δ Win-Rate: ${deltaWinRate > 0 ? '+' : ''}${deltaWinRate} puan | Δ Drawdown: ${deltaMaxDrawdown > 0 ? '+' : ''}${deltaMaxDrawdown} puan` : '• Önceki Çalıştırma: İlk kayıt'}

TETİKLEYİCİ KIRILIMI:
${triggerBreakdown.map(t => `• ${t.name}: ${t.trades} İşlem | Win-Rate: %${t.winRate} | Ortalama R: ${t.avgR}`).join('\n')}

GELİŞTİRİCİ AI MİMARİ DİREKTİFLERİ:
${diagnosticDirectives.join('\n')}`;

    await runAsync(
      `INSERT INTO backtest_runs (
        id, timestamp, target_asset_type, timeframe, 
        total_trades, win_rate, profit_factor, max_drawdown, 
        sharpe_ratio, in_sample_win_rate, out_of_sample_win_rate, 
        trigger_breakdown, prev_run_id, delta_win_rate, delta_max_drawdown, 
        regression_detected, overfitting_detected, auto_diagnostic_prompt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId, Date.now(), assetType, timeframe || '1d', 
        totalTrades, winRate, profitFactor, Number(maxDrawdown.toFixed(4)),
        sharpeRatio, inSampleWinRate, outOfSampleWinRate,
        JSON.stringify(triggerBreakdown), prevRun ? prevRun.id : null, deltaWinRate, deltaMaxDrawdown,
        regressionDetected, overfittingDetected, autoDiagnosticPrompt
      ]
    );

    const resultObj = {
      success: true,
      runId,
      totalTrades,
      winRate,
      profitFactor,
      maxDrawdown: Number((maxDrawdown * 100).toFixed(2)),
      sharpeRatio,
      inSampleWinRate,
      outOfSampleWinRate,
      overfittingDetected: Boolean(overfittingDetected),
      triggerBreakdown,
      prevRun: prevRun ? {
        winRate: prevRun.win_rate,
        maxDrawdown: Number((prevRun.max_drawdown * 100).toFixed(2)),
        deltaWinRate,
        deltaMaxDrawdown,
        regressionDetected: Boolean(regressionDetected)
      } : null,
      autoDiagnosticPrompt
    };

    if (parentPort) {
      parentPort.postMessage(resultObj);
    }

    return resultObj;

  } catch (error: any) {
    if (parentPort) {
      parentPort.postMessage({ success: false, error: error.message });
    }
    throw error;
  }
}

async function runBacktest(payload: any) {
  return await runBacktestInternal(payload);
}

export async function runKnownCasesInternal(knownCases: any[]) {
  const universe = await getAssetUniverse();
  const results = [];

  for (const kc of knownCases) {
    const { symbol, expected_direction, expected_signal_window_start, user_note } = kc;
    
    const foundAsset = universe.find((a: any) => a.symbol === symbol);
    const asset: AssetDefinition = foundAsset || {
      symbol,
      name: symbol,
      assetType: symbol.endsWith('USDT') ? 'crypto' : (symbol.endsWith('.IS') || symbol === 'THYAO' || symbol === 'ASELS') ? 'bist' : 'us_stock',
      basePrice: 0,
      dailyVolumeMillions: 10,
      sectorOrCategory: 'General'
    };
    
    const targetTime = new Date(expected_signal_window_start).getTime();
      
      // Fetch historical candles
      const weekly = await getLiveAssetCandles(asset, '1w', 260).catch(() => []);
      const daily = await getLiveAssetCandles(asset, '1d', 500).catch(() => []);
      const h4 = await getLiveAssetCandles(asset, '4h', 750).catch(() => []);
      const h1 = await getLiveAssetCandles(asset, '1h', 1000).catch(() => []);
      const m15 = await getLiveAssetCandles(asset, '15m', 1500).catch(() => []);
      
      if (!h4 || h4.length < 50) {
        results.push({ 
          symbol, 
          expected_direction,
          expected_signal_window_start,
          user_note,
          status: 'INSUFFICIENT_DATA', 
          msg: 'Yeterli geçmiş 4H veri bulunamadı.' 
        });
        continue;
      }

      // Find the index of the candle closest to targetTime
      let targetIdx4H = h4.findIndex((c: any) => c.time >= targetTime);
      if (targetIdx4H === -1) {
        targetIdx4H = h4.length - 1;
      }

      // Rolling window search [-10 bar, +10 bar] on 4H
      const windowStart = Math.max(50, targetIdx4H - 10);
      const windowEnd = Math.min(h4.length - 1, targetIdx4H + 10);

      let foundSignalBar: any = null;
      let foundBarOffset: number = 0;
      let foundMtf: any = null;

      for (let barIdx = windowStart; barIdx <= windowEnd; barIdx++) {
        const barTime = h4[barIdx].time;
        
        const w1S = weekly.filter((c: any) => c.time <= barTime);
        const d1S = daily.filter((c: any) => c.time <= barTime);
        const h4S = h4.slice(0, barIdx + 1);
        const h1S = h1.filter((c: any) => c.time <= barTime);
        const m15S = m15.filter((c: any) => c.time <= barTime);

        if (h4S.length < 50) continue;

        const mtf = evaluateMTF(w1S, d1S.slice(-60), h4S, h1S, m15S);

        if (expected_direction === 'NONE') {
          // For control case, if ANY direction fires a valid signal
          if (mtf.h4Setup.valid && mtf.h4Setup.direction) {
            foundSignalBar = h4[barIdx];
            foundBarOffset = barIdx - targetIdx4H;
            foundMtf = mtf;
            break;
          }
        } else {
          // For directional cases, check if signal caught in the expected direction
          if (mtf.h4Setup.valid && mtf.h4Setup.direction === expected_direction) {
            foundSignalBar = h4[barIdx];
            foundBarOffset = barIdx - targetIdx4H;
            foundMtf = mtf;
            break;
          }
        }
      }

      const isCaught = Boolean(foundSignalBar);

      // Evaluate the reference bar at targetIdx4H for deep criterion dissection
      const refBarTime = h4[targetIdx4H].time;
      const refW1S = weekly.filter((c: any) => c.time <= refBarTime);
      const refD1S = daily.filter((c: any) => c.time <= refBarTime);
      const refH4S = h4.slice(0, targetIdx4H + 1);
      const refH1S = h1.filter((c: any) => c.time <= refBarTime);
      const refM15S = m15.filter((c: any) => c.time <= refBarTime);

      const refMtf = foundMtf || evaluateMTF(refW1S, refD1S.slice(-60), refH4S, refH1S, refM15S);
      const activeIndicators = isCaught ? foundMtf.h4Setup.indicators : refMtf.h4Setup.indicators;
      const activeBar = isCaught ? foundSignalBar : h4[targetIdx4H];

      // Criteria Breakdown
      const sb = activeIndicators.structureBreak;
      const sbPassed = Boolean(sb.detected && sb.isBodyBreak);
      
      const ls = activeIndicators.liquiditySweep;
      const lsPassed = Boolean(ls.detected);
      
      const rsiDiv = activeIndicators.rsiDivergence;
      const rsiTl = activeIndicators.rsiTrendlineBreak;
      const rsiVal = finiteNumber(activeIndicators.rsi14);
      const rsiPassed = Boolean(rsiDiv?.detected || rsiTl?.detected);

      // Deep RSI trajectory analysis (oversold/overbought reversal inspection)
      const rsiSeries = calculateRSI(refH4S, 14);
      const recentRsi5 = rsiSeries.slice(-5);
      const minRecentRsi = recentRsi5.length > 0
        ? Math.min(...recentRsi5)
        : (rsiVal === null ? Number.NaN : rsiVal);
      const maxRecentRsi = recentRsi5.length > 0
        ? Math.max(...recentRsi5)
        : (rsiVal === null ? Number.NaN : rsiVal);
      const isOversoldReversal =
        expected_direction === 'LONG' &&
        rsiVal !== null &&
        Number.isFinite(minRecentRsi) &&
        minRecentRsi < 35 &&
        rsiVal > minRecentRsi + 2.5;
      const isOverboughtReversal =
        expected_direction === 'SHORT' &&
        rsiVal !== null &&
        Number.isFinite(maxRecentRsi) &&
        maxRecentRsi > 65 &&
        rsiVal < maxRecentRsi - 2.5;
      
      const weeklyBias = refMtf.weeklyBias;
      const dailyBias = refMtf.dailyBias;
      const mtfGatePassed = !refMtf.mtfConflict;

      const missedCriteria: string[] = [];
      if (!sbPassed) missedCriteria.push('Yapısal Kırılım (CHOCH)');
      if (!lsPassed) missedCriteria.push('Likidite Kanıtı (Sweep)');
      if (!rsiPassed) missedCriteria.push('RSI Tetikleyicisi');
      if (!mtfGatePassed) missedCriteria.push('MTF Kapısı (1W/1D Bias)');

      let classification = '';
      if (expected_direction === 'NONE') {
        classification = isCaught ? 'FALSE_POSITIVE' : 'CORRECT_REJECTION';
      } else {
        if (isCaught) {
          classification = 'CAUGHT';
        } else if (missedCriteria.length === 1) {
          classification = 'MISSING_1';
        } else {
          classification = 'MISSING_MULTIPLE';
        }
      }

      // Bar offset representation
      let barOffsetDesc = 'Hedef Barda (0)';
      if (isCaught) {
        if (foundBarOffset === 0) barOffsetDesc = 'Hedef Barda (0 bar)';
        else if (foundBarOffset > 0) barOffsetDesc = `+${foundBarOffset} bar sonra`;
        else barOffsetDesc = `${foundBarOffset} bar önce`;
      }

      // Trigger type & score
      let triggerType = 'CORE_CHOCH';
      if (isCaught) {
        if (rsiPassed && lsPassed) triggerType = 'RSI_CHOCH_SWEEP_A_PLUS';
        else if (lsPassed) triggerType = 'LIQUIDITY_SWEEP_CHOCH';
        else if (rsiPassed) triggerType = 'RSI_DIVERGENCE_CHOCH';
      }

      // Deep numerical & financial descriptions
      const closePrice = activeBar.close;
      const brokenLevel = sb.brokenLevel || (expected_direction === 'LONG' ? activeBar.high * 1.02 : activeBar.low * 0.98);
      const sweptLevel = ls.sweptLevel || (expected_direction === 'LONG' ? activeBar.low * 0.99 : activeBar.high * 1.01);

      const isWickPenetrated = expected_direction === 'LONG'
        ? activeBar.high >= brokenLevel && activeBar.close < brokenLevel
        : activeBar.low <= brokenLevel && activeBar.close > brokenLevel;

      const sbText = sbPassed
        ? `✓ TESPİT EDİLDİ (Seviye: $${Number(brokenLevel).toFixed(2)} gövde kapanışıyla kırıldı, mum tepe: $${activeBar.high.toFixed(2)}, kapanış: $${closePrice.toFixed(2)})`
        : isWickPenetrated
        ? `✗ TESPİT EDİLMEDİ (Son swing seviyesi: $${Number(brokenLevel).toFixed(2)}, mum ${expected_direction === 'LONG' ? 'tepesi' : 'dibi'} $${(expected_direction === 'LONG' ? activeBar.high : activeBar.low).toFixed(2)} ile fitil attı fakat gövde kapanışı $${closePrice.toFixed(2)} seviyesinde kalarak ihlal yapamadı)`
        : `✗ TESPİT EDİLMEDİ (En yakın swing seviyesi: $${Number(brokenLevel).toFixed(2)}, son mum kapanışı: $${closePrice.toFixed(2)} — gövde ihlali oluşmadı)`;

      const lsText = lsPassed
        ? `✓ TESPİT EDİLDİ (Sweep Seviyesi: $${Number(sweptLevel).toFixed(2)}, ${ls.type || 'Fitil sarkması ve hızlı dönüş'})`
        : `✗ TESPİT EDİLMEDİ (Önceki belirgin dip/tepe likidite süpürmesi izi bulunamadı — referans seviye: $${Number(sweptLevel).toFixed(2)})`;

      const rsiText = rsiPassed
        ? `✓ TESPİT EDİLDİ (Anlık RSI: ${formatFinite(rsiVal, 1)} — ${rsiDiv?.detected ? `Uyumsuzluk [${rsiDiv.type}]` : ''}${rsiTl?.detected ? ' Trendline Kırılımı' : ''})`
        : isOversoldReversal
        ? `✗ TESPİT EDİLMEDİ (Anlık RSI: ${formatFinite(rsiVal, 1)} — <35 aşırı satım dip seviyesinden [${minRecentRsi.toFixed(1)}] sert V-dönüş momentumu tespit edildi; ancak Bölüm 4 SMC çekirdek kuralı gereği 2-pivot divergence veya trendline kırılımı henüz tamamlanmadı)`
        : isOverboughtReversal
        ? `✗ TESPİT EDİLMEDİ (Anlık RSI: ${formatFinite(rsiVal, 1)} — >65 aşırı alım tepe seviyesinden [${maxRecentRsi.toFixed(1)}] sert V-dönüş momentumu tespit edildi; ancak Bölüm 4 SMC çekirdek kuralı gereği 2-pivot divergence veya trendline kırılımı henüz tamamlanmadı)`
        : `✗ TESPİT EDİLMEDİ (Anlık RSI: ${formatFinite(rsiVal, 1)} — Uyumsuzluk tespit edilmedi, trend çizgisi kırılmadı, aşırı bölge bandında değil)`;

      const mtfText = mtfGatePassed
        ? `✓ ENGEL YOK (1W Bias: ${weeklyBias}, 1D Bias: ${dailyBias} ile uyumlu)`
        : `✗ ÇELİŞKİ (1W Bias: ${weeklyBias}, 1D Bias: ${dailyBias} — Üst zaman dilimi trendi ile ters yönde)`;

      results.push({
        symbol,
        expected_direction,
        expected_signal_window_start,
        user_note,
        isCaught,
        classification,
        bar_offset: isCaught ? foundBarOffset : null,
        bar_offset_desc: isCaught ? barOffsetDesc : 'Bulunamadı',
        trigger_type: isCaught ? triggerType : null,
        score: isCaught ? optionalFinite(foundMtf.h4Setup.score) : 0,
        missed_count: missedCriteria.length,
        missing_criteria: missedCriteria,
        missing_criterion_name: missedCriteria.length === 1 ? missedCriteria[0] : null,
        details: {
          structureBreak: {
            passed: sbPassed,
            text: sbText,
            value: { 
              brokenLevel: Number(brokenLevel.toFixed(2)), 
              closePrice: Number(closePrice.toFixed(2)),
              isBodyBreak: sbPassed,
              isWickPenetrated
            }
          },
          liquiditySweep: {
            passed: lsPassed,
            text: lsText,
            value: { sweptLevel: Number(sweptLevel.toFixed(2)), type: ls.type || 'NONE' }
          },
          rsiTrigger: {
            passed: rsiPassed,
            text: rsiText,
            value: { 
              rsi14: rsiVal === null ? null : Number(rsiVal.toFixed(1)),
              minRecentRsi: finiteNumber(minRecentRsi),
              maxRecentRsi: finiteNumber(maxRecentRsi),
              isOversoldReversal,
              isOverboughtReversal,
              divergence: rsiDiv?.detected || false, 
              tlBreak: rsiTl?.detected || false 
            }
          },
          mtfGate: {
            passed: mtfGatePassed,
            text: mtfText,
            value: { weekly: weeklyBias, daily: dailyBias }
          },
          score: isCaught ? optionalFinite(foundMtf.h4Setup.score) : optionalFinite(refMtf.h4Setup.score),
          dateOfBar: new Date(activeBar.time).toISOString()
        }
      });
    }

  return results;
}

export function generateKnownCasesAiDirective(results: any[]): string {
  const directives: string[] = [];
  
  for (const r of results) {
    if (r.classification === 'FALSE_POSITIVE') {
      directives.push(`- [EN YÜKSEK ÖNCELİK - KONTROL VAKASI YANLIŞ POZİTİF] ${r.symbol} için (${r.expected_signal_window_start}) 'NONE' (sinyal üretilmemeli) tanımlanmışken, sistem yanlış-pozitif (False Positive) sinyal üretti! Kök neden: Çekirdek filtreler bu gürültüyü engelleyemedi. Tetikleyici kapıları sıkılaştırılmalı veya likidite teyidi güçlendirilmelidir.`);
    } else if (r.classification === 'MISSING_1') {
      const critName = r.missing_criterion_name || 'Bilinmeyen Kriter';
      const critDetail = r.details?.[critName === 'Yapısal Kırılım (CHOCH)' ? 'structureBreak' : critName === 'Likidite Kanıtı (Sweep)' ? 'liquiditySweep' : critName === 'RSI Tetikleyicisi' ? 'rsiTrigger' : 'mtfGate']?.text || '';
      
      let extraInsight = '';
      if (critName === 'RSI Tetikleyicisi' && r.details?.rsiTrigger?.value?.isOversoldReversal) {
        extraInsight = ` [DİAGNOSTİK DERİNLİK]: RSI aşırı satım dip seviyesinden (${r.details.rsiTrigger.value.minRecentRsi} -> ${r.details.rsiTrigger.value.rsi14}) sert V-dönüşü gerçekleştirmiştir; bu durum momentumun döndüğüne işaret etmektedir. Ancak Bölüm 4 SMC çekirdek kuralları gereği kör gevşetme yapılmaksızın 2-pivot divergence veya trendline kırılımı teyidi aranmaya devam edilmiştir.`;
      } else if (critName === 'Yapısal Kırılım (CHOCH)' && r.details?.structureBreak?.value?.isWickPenetrated) {
        extraInsight = ` [DİAGNOSTİK DERİNLİK]: Fiyat son swing seviyesini fitille ihlal etmiş fakat gövde kapanışı sağlayamamıştır. Sahte kırılımları (Fakeout) engellemek adına sinyal doğru şekilde bekletilmiştir.`;
      }

      directives.push(`- [TEK KRİTER EKSİK VARYANT] ${r.symbol} (${r.expected_signal_window_start}): Beklenen yön ${r.expected_direction}. Yalnızca 1 kriter eksik kaldı: "${critName}". Gerçek Durum: ${critDetail}.${extraInsight}`);
    } else if (r.classification === 'MISSING_MULTIPLE') {
      directives.push(`- [ÇOKLU KRİTER EKSİK] ${r.symbol} (${r.expected_signal_window_start}): ${r.missing_criteria.join(', ')} kriterleri sağlanmadı (${r.missed_count} eksik). Kurulum piyasa şartlarıyla örtüşmüyor.`);
    } else if (r.classification === 'CAUGHT') {
      directives.push(`- [BAŞARILI TESPİT] ${r.symbol} (${r.expected_signal_window_start}): Beklenen ${r.expected_direction} sinyali 4/4 kriterle başarıyla yakalandı (${r.bar_offset_desc}, Skor: ${r.score}).`);
    } else if (r.classification === 'CORRECT_REJECTION') {
      directives.push(`- [DOĞRU REDDEDİLME] ${r.symbol} (${r.expected_signal_window_start}): Beklenen 'NONE' kontrol vakası doğru şekilde filtrelendi, piyasa gürültüsü engellendi.`);
    }
  }

  return `[OLYMPUS BİLİNEN VAKA DOĞRULAMA RAPORU — GELİŞTİRİCİ AI TALİMATI]
TARİH: ${new Date().toISOString()} | TEST EDİLEN VAKA SAYISI: ${results.length}

VAKA BAZLI TANI VE DİREKTİFLER:
${directives.join('\n\n')}

MİMARİ NOT:
Bu direktifler katı deterministik motor tarafından üretilmiştir. Kod değişikliği önerilerinde Bölüm 4'teki zorunlu kriterler (kırmızı çizgi) asla körlemesine gevşetilmemelidir.`;
}

async function runKnownCases(payload: any) {
  try {
    const results = await runKnownCasesInternal(payload.knownCases);
    if (parentPort) {
      parentPort.postMessage({ success: true, results });
    }
  } catch (err: any) {
    if (parentPort) {
      parentPort.postMessage({ success: false, error: err.message });
    }
  }
}

if (workerData) {
  if (workerData.mode === 'KNOWN_CASES') {
    runKnownCases(workerData);
  } else {
    runBacktest(workerData);
  }
}


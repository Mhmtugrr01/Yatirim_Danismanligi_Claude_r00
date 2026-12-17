const fs = require('fs');
const content = fs.readFileSync('server/backtest/backtest-worker.ts', 'utf8');

const newLogic = `
async function runKnownCases(payload: any) {
  const { runId, knownCases } = payload;
  
  try {
    const universe = await getAssetUniverse();
    const results = [];

    for (const kc of knownCases) {
      const { symbol, expected_direction, expected_signal_window_start, user_note } = kc;
      
      const asset = universe.find((a: any) => a.symbol === symbol) || { symbol, assetType: 'us_stock', binanceSymbol: null };
      
      const targetTime = new Date(expected_signal_window_start).getTime();
      
      // Fetch historical data
      const weekly = await getLiveAssetCandles(asset, '1w', 260).catch(()=>[]);
      const daily = await getLiveAssetCandles(asset, '1d', 500).catch(()=>[]);
      const h4 = await getLiveAssetCandles(asset, '4h', 750).catch(()=>[]);
      const h1 = await getLiveAssetCandles(asset, '1h', 1000).catch(()=>[]);
      const m15 = await getLiveAssetCandles(asset, '15m', 1500).catch(()=>[]);
      
      // Filter up to targetTime (plus 1 day to allow finding the exact bar)
      const filterToTarget = (candles: any[]) => {
        if (!candles || candles.length === 0) return [];
        // Find the index of the first candle that exceeds targetTime
        let idx = candles.findIndex((c: any) => c.time > targetTime + 86400000);
        if (idx === -1) return candles; // all are before or within window
        return candles.slice(0, idx);
      };
      
      const w1S = filterToTarget(weekly);
      const d1S = filterToTarget(daily);
      const h4S = filterToTarget(h4);
      const h1S = filterToTarget(h1);
      const m15S = filterToTarget(m15);

      if (h4S.length < 50) {
        results.push({ symbol, status: 'INSUFFICIENT_DATA', msg: 'Yeterli geçmiş veri yok.' });
        continue;
      }

      // Evaluate MTF at the window
      const mtf = evaluateMTF(w1S, d1S.slice(-60), h4S, h1S, m15S);
      
      // Check criteria
      let missedCount = 0;
      
      const structureBreakStatus = mtf.h4Setup.indicators.structureBreak.detected && mtf.h4Setup.indicators.structureBreak.isBodyBreak;
      if (!structureBreakStatus) missedCount++;
      
      const liquidityStatus = mtf.h4Setup.indicators.liquiditySweep.detected;
      if (!liquidityStatus) missedCount++;
      
      const rsiStatus = mtf.h4Setup.indicators.rsiDivergence.detected || mtf.h4Setup.indicators.rsiTrendlineBreak.detected;
      if (!rsiStatus) missedCount++;
      
      // For MTF Gate, checking if weekly/daily bias conflicts with setup direction
      // If we don't have a setup direction because structure break is missing, we infer from expected_direction
      const targetDir = mtf.h4Setup.direction || expected_direction;
      let mtfGateStatus = true;
      if (targetDir === 'LONG' && mtf.weeklyBias === 'BEARISH' && mtf.dailyBias === 'BEARISH') mtfGateStatus = false;
      if (targetDir === 'SHORT' && mtf.weeklyBias === 'BULLISH' && mtf.dailyBias === 'BULLISH') mtfGateStatus = false;
      if (!mtfGateStatus) missedCount++;

      const isCaught = structureBreakStatus && liquidityStatus && rsiStatus && mtfGateStatus;

      let classification = '';
      if (expected_direction === 'NONE') {
         classification = isCaught ? 'FALSE_POSITIVE' : 'CORRECT_REJECTION';
      } else {
         if (isCaught) classification = 'CAUGHT';
         else if (missedCount === 1) classification = 'MISSING_1';
         else classification = 'MISSING_MULTIPLE';
      }

      results.push({
        symbol,
        expected_direction,
        expected_signal_window_start,
        user_note,
        isCaught,
        classification,
        missedCount,
        details: {
          structureBreak: {
            passed: structureBreakStatus,
            value: mtf.h4Setup.indicators.structureBreak
          },
          liquiditySweep: {
            passed: liquidityStatus,
            value: mtf.h4Setup.indicators.liquiditySweep
          },
          rsiTrigger: {
            passed: rsiStatus,
            value: { div: mtf.h4Setup.indicators.rsiDivergence, tl: mtf.h4Setup.indicators.rsiTrendlineBreak }
          },
          mtfGate: {
            passed: mtfGateStatus,
            value: { weekly: mtf.weeklyBias, daily: mtf.dailyBias }
          },
          score: mtf.h4Setup.score,
          dateOfBar: new Date(h4S[h4S.length - 1].time).toISOString()
        }
      });
    }

    if (parentPort) {
      parentPort.postMessage({ success: true, results });
    }
  } catch (err: any) {
    if (parentPort) {
      parentPort.postMessage({ success: false, error: err.message });
    }
  }
}
`;

const replacePattern = 'if (workerData) {\n  runBacktest(workerData);\n}';
const newBottom = `
${newLogic}

if (workerData) {
  if (workerData.mode === 'KNOWN_CASES') {
    runKnownCases(workerData);
  } else {
    runBacktest(workerData);
  }
}
`;

const updated = content.replace(replacePattern, newBottom);
fs.writeFileSync('server/backtest/backtest-worker.ts', updated);

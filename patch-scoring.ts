import fs from 'fs';

let content = fs.readFileSync('server/quant-engine.ts', 'utf-8');

// Add regime matrix parameter
const sigTarget = `export function evaluateMTF(
  weeklyCandles: Candle[],
  dailyCandles: Candle[],
  h4Candles: Candle[],
  h1Candles: Candle[],
  m15Candles: Candle[] = []
): MultiTimeframeAnalysis {`;
const sigReplacement = `export function evaluateMTF(
  weeklyCandles: Candle[],
  dailyCandles: Candle[],
  h4Candles: Candle[],
  h1Candles: Candle[],
  m15Candles: Candle[] = [],
  regimeMatrix: { volClass: 'HIGH' | 'LOW'; trendClass: 'TREND' | 'RANGE' } = { volClass: 'LOW', trendClass: 'TREND' }
): MultiTimeframeAnalysis {`;
content = content.replace(sigTarget, sigReplacement);

// Replace the scoring block
const scoreTarget = `      // Bölüm 10: Sinyal Gücü Skoru (50 Kapı + 20 MTF + 15 Hacim + 15 FVG = 100 Maksimum)
      // 1. Zorunlu Çekirdek Kapısı (50 Puan)
      score = 50;

      // 2. MTF Senkronizasyonu (Maksimum 20 Puan)
      let mtfScore = 0;
      if (!isDailyOpposite && !isWeeklyOpposite) {
        mtfScore = 20; // Haftalık ve Günlük tam senkron
      } else if (!isDailyOpposite) {
        mtfScore = 14; // Günlük trend uyumlu
      } else if (!isFullMtfConflict) {
        mtfScore = 10; // Kısmi karşı-trend / 1H teyitli
      } else {
        mtfScore = 6;  // Yüksek ödüllü yapısal dönüş (Change of Character)
      }
      score += mtfScore;

      // 3. Hacim Teyidi (Maksimum 15 Puan - Kırılım mumu hacmi / son 20 mum ortalaması)
      let volumeScore = 0;
      if (primaryIndicators.volumeExpansionRatio >= 1.5) volumeScore = 15;
      else if (primaryIndicators.volumeExpansionRatio >= 1.2) volumeScore = 10;
      else if (primaryIndicators.volumeExpansionRatio >= 1.0) volumeScore = 6;
      else volumeScore = 2;
      score += volumeScore;

      // 4. FVG / Giriş Bölgesi Kalitesi (Maksimum 15 Puan - Temiz dokunuş, delinmeme)
      let fvgScore = 0;
      if (primaryIndicators.fvgZone.detected) {
        const cPrice = h4Candles[h4Candles.length - 1]?.close || 0;
        const inZone = cPrice >= Math.min(primaryIndicators.fvgZone.bottom, primaryIndicators.fvgZone.top) &&
                       cPrice <= Math.max(primaryIndicators.fvgZone.bottom, primaryIndicators.fvgZone.top) * 1.01;
        fvgScore = inZone ? 15 : 12;
      } else {
        fvgScore = 3;
      }
      score += fvgScore;

      // İkincil Confluence Katmanı (Bölüm 4.1: RSI hem divergence hem trendline kırılımıysa ilave katkı)
      const bothRsi = hasAlignedRsiDiv(primaryIndicators) && hasAlignedRsiTrendBreak(primaryIndicators);
      if (bothRsi && score < 95) {
        score += 3;
      }`;

const scoreReplacement = `      // R03 Sec 13: Rejim-Adaptif Puanlama (4-Cell Matrix)
      const isLowVol = regimeMatrix.volClass === 'LOW';
      const isTrend = regimeMatrix.trendClass === 'TREND';
      
      let wBos = 40, wMtf = 25, wSweep = 15, wFvg = 10, wExh = 10;
      if (isLowVol && isTrend) { wBos=40; wMtf=25; wSweep=15; wFvg=10; wExh=10; }
      else if (!isLowVol && isTrend) { wBos=35; wMtf=30; wSweep=20; wFvg=10; wExh=5; }
      else if (!isLowVol && !isTrend) { wBos=45; wMtf=15; wSweep=25; wFvg=10; wExh=5; }
      else if (isLowVol && !isTrend) { wBos=50; wMtf=10; wSweep=20; wFvg=10; wExh=10; }

      // 1. Ana Kırılım (BOS) * Maturity Multiplier
      let bosScore = wBos;
      if (primaryIndicators.operativeBOS?.detected) {
         bosScore = wBos * (primaryIndicators.operativeBOS.maturityMultiplier || 1.0);
      }
      
      // 2. MTF Hizalama Puanı (5/5 Matrisi)
      let mtfAlignCount = 0;
      if (weeklyBias === direction) mtfAlignCount++;
      if (dailyBias === direction) mtfAlignCount++;
      const h4Trend = h4Candles[h4Candles.length - 1]?.close >= primaryIndicators.ema50 ? 'LONG' : 'SHORT';
      if (h4Trend === direction) mtfAlignCount++;
      if (direction === direction) mtfAlignCount++; // BOS Direction
      if (hasRsiTrigger) mtfAlignCount++;
      
      let mtfScore = 0;
      if (mtfAlignCount === 5) mtfScore = wMtf;
      else if (mtfAlignCount === 4) mtfScore = wMtf * 0.8;
      else if (mtfAlignCount === 3) mtfScore = wMtf * 0.5;
      else mtfScore = 0;
      
      // 3. Liquidity Sweep
      let sweepScore = 0;
      if (primaryIndicators.liquiditySweep?.detected) {
        // Map 0-15 scoreBonus to 0-wSweep
        const rawBonus = primaryIndicators.liquiditySweep.scoreBonus || 5;
        sweepScore = (rawBonus / 15) * wSweep;
      }
      
      // 4. FVG / Mitigation
      let fvgScore = 0;
      if (primaryIndicators.fvgZone.detected) {
        const cPrice = h4Candles[h4Candles.length - 1]?.close || 0;
        const inZone = cPrice >= Math.min(primaryIndicators.fvgZone.bottom, primaryIndicators.fvgZone.top) &&
                       cPrice <= Math.max(primaryIndicators.fvgZone.bottom, primaryIndicators.fvgZone.top) * 1.01;
        fvgScore = inZone ? wFvg : wFvg * 0.5;
      }
      
      // 5. Exhaustion
      let exhScore = 0;
      if (primaryIndicators.exhaustion?.detected && primaryIndicators.exhaustion.direction === direction) {
        exhScore = wExh;
      }
      
      score = bosScore + mtfScore + sweepScore + fvgScore + exhScore;`;

content = content.replace(scoreTarget, scoreReplacement);

fs.writeFileSync('server/quant-engine.ts', content);

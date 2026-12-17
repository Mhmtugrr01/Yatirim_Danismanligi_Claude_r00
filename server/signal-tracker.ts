import { getSignalsStore, saveSignals, formatDurationTr, updateLiveState, addRotationEvents } from './signal-db';
import { fetchLiveTicker24h, getLiveAssetCandles, getUsdTryRate } from './market-data';
import { D, formatDec } from './utils/math';
import { sendTelegramUpdate, sendTelegramTrimExit, sendTelegramPortfolioRotation } from './telegram';
import { detectClimaxCandle, evaluateDiagonalAndStructureStatus, calculateATR, evaluateMTF } from './quant-engine';
import { evaluateTrailingExit, evaluateReEntry, evaluateHTFThrottle } from './quant-engine.dpm';
import { autoReplenishCuratedTop10 } from './agents/curator-engine';
import yahoo from './yahoo-client';




let isTracking = false;

export async function runSignalLifecycleCheck() {
  if (isTracking) return;
  isTracking = true;

  try {
    const allSignals = getSignalsStore();
    
    // Deep clone so our mutations don't instantly modify the DB cache, allowing diff-based event generation
    const updatedSignals = JSON.parse(JSON.stringify(allSignals));
    
    const trackedSignals = updatedSignals.filter((s: any) => 
      s.status === 'ACTIVE' || 
      s.status === 'PENDING' || 
      s.status === 'HIT_T1' || 
      s.status === 'HIT_T2'
    );

    if (trackedSignals.length === 0) {
      isTracking = false;
      return;
    }

    let hasChanges = false;

    for (const signal of trackedSignals) {
      try {
        let currentPrice: number | null = null;

        if (signal.assetType === 'crypto') {
          const ticker = await fetchLiveTicker24h(signal.symbol);
          if (ticker) currentPrice = ticker.lastPrice;
        } else {
          try {
            let yahooSym = signal.symbol;
            if (signal.assetType === 'bist' && !yahooSym.endsWith('.IS')) {
              yahooSym = `${yahooSym}.IS`;
            } else if (signal.assetType === 'commodity') {
              if (yahooSym === 'XAUUSD') yahooSym = 'GC=F';
              else if (yahooSym === 'XAGUSD') yahooSym = 'SI=F';
              else if (yahooSym === 'BRENT') yahooSym = 'BZ=F';
            }
            const quote: any = await yahoo.quote(yahooSym, {}, { validateResult: false });
            if (quote && quote.regularMarketPrice) {
              currentPrice = quote.regularMarketPrice;
            }
          } catch {
            // Keep prior
          }
        }

        if (!currentPrice || currentPrice <= 0) continue;

        const liveUsdTry = await getUsdTryRate();
        const benchmarkEntryPrice = signal.initialPrice || signal.entryZone.currentPrice;
        signal.initialPrice = benchmarkEntryPrice;
        signal.currentPrice = currentPrice;
        signal.currentUsdTryRate = liveUsdTry;
        if (!signal.initialUsdTryRate) {
          signal.initialUsdTryRate = liveUsdTry;
        }
        signal.elapsedActiveTimeStr = formatDurationTr(signal.createdAt, signal.closedAt);

        const isLong = signal.direction === 'LONG';
        const cPrice = D(currentPrice);
        const bPrice = D(benchmarkEntryPrice);
        
        const changePct = isLong
          ? cPrice.minus(bPrice).div(bPrice).mul(100)
          : bPrice.minus(cPrice).div(bPrice).mul(100);

        signal.currentReturn = formatDec(changePct);
        hasChanges = true;

        // Phase 1.2 & Phase 2 (Bölüm 12.2): Check PENDING validity
        if (signal.status === 'PENDING') {
          let enteredZone = false;
          let missedEntry = false;
          let invalidationReason = '';

          if (isLong) {
            if (currentPrice <= signal.entryZone.max && currentPrice >= signal.entryZone.min) {
              enteredZone = true;
            } else if (currentPrice >= signal.targets.t1.price) {
              missedEntry = true;
              invalidationReason = 'Fırsat Kaçtı (Giriş Yapılmadan T1 Hedefine Ulaşıldı)';
            } else if (currentPrice <= signal.invalidationLevel) {
              missedEntry = true;
              invalidationReason = 'Yapı Bozuldu (FVG Dolduruldu ve Geçersizlik Seviyesi İhlal Edildi)';
            }
          } else { // SHORT
            if (currentPrice >= signal.entryZone.min && currentPrice <= signal.entryZone.max) {
              enteredZone = true;
            } else if (currentPrice <= signal.targets.t1.price) {
              missedEntry = true;
              invalidationReason = 'Fırsat Kaçtı (Giriş Yapılmadan T1 Hedefine Ulaşıldı)';
            } else if (currentPrice >= signal.invalidationLevel) {
              missedEntry = true;
              invalidationReason = 'Yapı Bozuldu (FVG Dolduruldu ve Geçersizlik Seviyesi İhlal Edildi)';
            }
          }

          if (missedEntry) {
            signal.status = 'INVALIDATED';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            signal.realizedRR = 0; // Missed opportunity, no loss or gain
            signal.invalidationReason = invalidationReason;
            hasChanges = true;
            console.log(`[Signal Tracker] ⚠️ ${signal.symbol} PENDING -> INVALIDATED (${invalidationReason})`);
          } else if (enteredZone) {
            signal.status = 'ACTIVE';
            signal.initialPrice = currentPrice; // Set actual entry price to the moment it became active
            signal.activatedAt = Date.now(); // Track when it became active for time-stops
            hasChanges = true;
            sendTelegramUpdate(signal, 'ACTIVATED');
            console.log(`[Signal Tracker] 🚀 ${signal.symbol} PENDING -> ACTIVE (Fiyat FVG giriş bölgesine girdi)`);
          }
          continue; // Skip target checks if still PENDING
        }

        // Phase 2.1: Time-stop (Zaman-aşımı)
        // Base timeframe is 4H. Expected resolution in 15-20 candles = 60-80 hours.
        // If it stays ACTIVE without hitting T1 for > 84 hours (3.5 days), we force-close (TRIM/SWAP).
        const activeTime = Date.now() - (signal.activatedAt || signal.createdAt);
        const hoursActive = activeTime / (1000 * 60 * 60);
        
        if (hoursActive > 84 && signal.status === 'ACTIVE') {
          signal.status = 'INVALIDATED';
          signal.closedAt = Date.now();
          signal.exitPrice = currentPrice;
          signal.exitUsdTryRate = liveUsdTry;
          // Realized RR is whatever small gain or loss we have right now
          const rRisk = Math.abs(benchmarkEntryPrice - signal.invalidationLevel);
          const pnl = isLong ? currentPrice - benchmarkEntryPrice : benchmarkEntryPrice - currentPrice;
          signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : 0;
          signal.holdingDurationHours = Math.round(hoursActive);
          hasChanges = true;
          sendTelegramTrimExit(signal.symbol, 'EXIT', 'Momentum söndü, 84 saat boyunca T1 hedefine ulaşılamadığı için Zaman-Aşımı (Time-Stop) uygulandı.', currentPrice);
          console.log(`[Signal Tracker] ⏱️ ${signal.symbol} TIME-STOP TETİKLENDİ (Momentum söndü, 84 saattir T1'e ulaşamadı).`);
          continue;
        }

        // Criteria-loss invalidation: if price reclaims the broken structure, the thesis is gone.
        const bosLevel = signal.visual_data?.bos?.level;
        if (signal.status === 'ACTIVE' && typeof bosLevel === 'number' && bosLevel > 0) {
          const buffer = 0.002;
          const structureLost =
            signal.direction === 'LONG'
              ? currentPrice < bosLevel * (1 - buffer)
              : currentPrice > bosLevel * (1 + buffer);
          if (structureLost) {
            signal.status = 'CLOSED_BY_REVERSAL';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            const rRisk = Math.abs(benchmarkEntryPrice - signal.invalidationLevel);
            const pnl = signal.direction === 'LONG'
              ? currentPrice - benchmarkEntryPrice
              : benchmarkEntryPrice - currentPrice;
            signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : 0;
            signal.holdingDurationHours = Math.max(1, Math.round((Date.now() - signal.createdAt) / 3600000));
            signal.exitReason = `Yapı bozuldu: kırılım seviyesi ${bosLevel} geri alındı (kriter kaybı).`;
            signal.invalidationReason = signal.exitReason;
            hasChanges = true;
            sendTelegramTrimExit(signal.symbol, 'EXIT', signal.exitReason, currentPrice);
            console.log(`[Signal Tracker] 🚨 ${signal.symbol} CLOSED_BY_REVERSAL (${signal.exitReason})`);
            continue;
          }
        }

        let realAtr = 0;
        let fetchedH4Candles = false;
        let h4Candles: any[] = [];

        try {
          const assetDef = { 
            symbol: signal.symbol, 
            assetType: signal.assetType 
          } as any;
          h4Candles = await getLiveAssetCandles(assetDef, '4h', 500);
          if (h4Candles && h4Candles.length > 20) {
            fetchedH4Candles = true;
            const calculatedAtr = calculateATR(h4Candles, 14);
            if (calculatedAtr > 0) {
              realAtr = calculatedAtr;
            }
          }
        } catch (err) {
          console.error(`[Signal Tracker] Error fetching candles for ATR/TRIM for ${signal.symbol}:`, err);
        }

        // Phase 2.1: Dynamic ATR & Triple Comparative Trailing (Bölüm 26 & 12.3)
        const distToT1 = Math.abs(signal.targets.t1.price - benchmarkEntryPrice);
        const currentMove = isLong ? (currentPrice - benchmarkEntryPrice) : (benchmarkEntryPrice - currentPrice);
        if (realAtr <= 0 && fetchedH4Candles && h4Candles.length > 14) {
          realAtr = calculateATR(h4Candles, 14);
        }
        // Strict FAZ 11 Rule: No synthetic price*0.02 fallback permitted. If ATR cannot be determined,
        // dynamic ATR trailing is safely bypassed in favor of structural pivot trailing.

        // 3-Aşamalı Dinamik Çıkış Stratejisi (Kullanıcı Kuralı):
        // 1. Aşama: Anlık Kırılım (Trim / Ağırlık Azalt)
        // 2. Aşama: 15m Kapalı Mum (%50 Satış)
        // 3. Aşama: 1h Kapalı Mum (%100 Tam Satış - Pozisyon Kapatılır & Re-Entry Takibi Başlar)
        // CASCADE / THROTTLE KURALI: Fiyat HTF majör seviyesine 1.5x ATR mesafedeyse sahte tetiklemeyi önlemek için TRIM_THROTTLE devreye girer.
        if ((signal.status === 'ACTIVE' || signal.status === 'HIT_T1') && fetchedH4Candles) {
          try {
            const m15Candles = await getLiveAssetCandles({ symbol: signal.symbol, assetType: signal.assetType } as any, '15m', 1500);
            const h1Candles = await getLiveAssetCandles({ symbol: signal.symbol, assetType: signal.assetType } as any, '1h', 1000);

            if (m15Candles && h1Candles && m15Candles.length > 20 && h1Candles.length > 20) {
              // HTF Throttle Proximity Check (1.5x ATR)
              const htfReferenceLevel = isLong ? signal.targets.t1.price : signal.invalidationLevel;
              const throttleCheck = evaluateHTFThrottle(currentPrice, htfReferenceLevel, realAtr);
              
              const exitAnalysis = evaluateTrailingExit(signal.direction, h1Candles, m15Candles, []);

              if (throttleCheck.throttle && exitAnalysis.shouldReduceWeight && !exitAnalysis.shouldSell100) {
                if (signal.exitStage !== 'TRIM_THROTTLE') {
                  signal.exitStage = 'TRIM_THROTTLE';
                  signal.trimThrottle = true;
                  signal.trimThrottleReason = `Fiyat HTF majör seviyesine ${throttleCheck.distanceInATR.toFixed(2)}x ATR mesafede (< 1.5x ATR). Sahte kademeli çıkış engellendi (TRIM_THROTTLE).`;
                  hasChanges = true;
                  console.log(`[Signal Tracker] 🛡️ ${signal.symbol} TRIM_THROTTLE DEVREDE: ${signal.trimThrottleReason}`);
                }
              } else if (exitAnalysis.shouldSell100) {
                signal.status = 'CLOSED';
                signal.closedAt = Date.now();
                signal.exitPrice = currentPrice;
                signal.exitUsdTryRate = liveUsdTry;
                const rRisk = Math.abs(benchmarkEntryPrice - signal.invalidationLevel);
                const pnl = isLong ? currentPrice - benchmarkEntryPrice : benchmarkEntryPrice - currentPrice;
                signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : 0;
                signal.holdingDurationHours = Math.round(hoursActive);
                signal.exitReason = exitAnalysis.reason;
                signal.needsReEntryTracking = true;
                signal.trimThrottle = false;
                hasChanges = true;

                sendTelegramTrimExit(signal.symbol, 'STAGE_3_FULL_EXIT', exitAnalysis.reason, currentPrice);
                console.log(`[Signal Tracker] 🚨 ${signal.symbol} AŞAMA 3: TAM ÇIKIŞ (${exitAnalysis.reason}). RE-ENTRY TAKİBİ BAŞLATILDI.`);
                continue;
              } else if (exitAnalysis.shouldSell50) {
                if (signal.exitStage !== 'STAGE_2') {
                  signal.exitStage = 'STAGE_2';
                  signal.trimNotified = true;
                  signal.trimThrottle = false;
                  hasChanges = true;

                  if (exitAnalysis.lineLevel) {
                    if (isLong) {
                       signal.invalidationLevel = formatDec(Math.max(signal.invalidationLevel, exitAnalysis.lineLevel));
                    } else {
                       signal.invalidationLevel = formatDec(Math.min(signal.invalidationLevel, exitAnalysis.lineLevel));
                    }
                  }
                  sendTelegramTrimExit(signal.symbol, 'STAGE_2_HALF_EXIT', exitAnalysis.reason, currentPrice);
                  console.log(`[Signal Tracker] 🛑 ${signal.symbol} AŞAMA 2: %50 SATIŞ (${exitAnalysis.reason}).`);
                }
              } else if (exitAnalysis.shouldReduceWeight) {
                if (!signal.exitStage) {
                  signal.exitStage = 'STAGE_1';
                  signal.trimNotified = true;
                  signal.trimThrottle = false;
                  hasChanges = true;
                  signal.invalidationLevel = formatDec(Math.max(signal.invalidationLevel, currentPrice - (1.0 * realAtr)));
                  sendTelegramTrimExit(signal.symbol, 'STAGE_1_TRIM', exitAnalysis.rationaleTr, currentPrice);
                  console.log(`[Signal Tracker] ⚠️ ${signal.symbol} AŞAMA 1: ANLIK KIRILIM İLE TRIM (AĞIRLIK AZALTMA).`);
                }
              }
            }
          } catch (err) {
            console.error(`[Signal Tracker] Error calculating 3-stage exit for ${signal.symbol}:`, err);
          }
        }

        // Section 12.4: TRIM Decision & Climax Reversal Logic
        if ((signal.status === 'ACTIVE' || signal.status === 'HIT_T1' || signal.status === 'HIT_T2') && fetchedH4Candles) {
          const climaxResult = detectClimaxCandle(h4Candles, 20);
          const structureStatus = evaluateDiagonalAndStructureStatus(h4Candles, signal.direction);

          if (structureStatus.actionRecommendation === 'FULL_REVERSAL_EXIT') {
            signal.status = 'CLOSED_BY_REVERSAL';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            const rRisk = Math.abs(benchmarkEntryPrice - signal.invalidationLevel);
            const pnl = isLong ? currentPrice - benchmarkEntryPrice : benchmarkEntryPrice - currentPrice;
            signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : 0;
            signal.holdingDurationHours = Math.round(hoursActive);
            hasChanges = true;
            sendTelegramTrimExit(signal.symbol, 'EXIT', structureStatus.rationaleTr, currentPrice);
            console.log(`[Signal Tracker] 🚨 ${signal.symbol} FULL REVERSAL EXIT TETİKLENDİ.`);
            continue;
          } else {
            // Count supporting evidence (Bölüm 12.4 sayım kuralı)
            let evidenceCount = 0;
            let rationaleParts = [];
            if (climaxResult.detected) {
              evidenceCount++;
              rationaleParts.push('Klimaks Mumu Tespit Edildi (Anormal Hacim + Aşırı Uzama).');
            }
            if (structureStatus.isDiagonalBroken) {
              evidenceCount++;
              rationaleParts.push(structureStatus.rationaleTr);
            }
            
            if (evidenceCount >= 2 && !signal.trimNotified) {
               const rationale = rationaleParts.join(' ');
               sendTelegramTrimExit(signal.symbol, 'TRIM', rationale, currentPrice);
               signal.trimNotified = true;
               hasChanges = true;
               console.log(`[Signal Tracker] ⚠️ ${signal.symbol} TRIM ÖNERİSİ ÜRETİLDİ (${evidenceCount} kanıt).`);
            }
          }
        }

        // Phase 1.1 & 2.1 & 26: Check invalidation & targets for ACTIVE / HIT_T1 / HIT_T2
        if (isLong) {
          if (currentPrice <= signal.invalidationLevel) {
            signal.status = 'SL_HIT';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            const rRisk = Math.abs(benchmarkEntryPrice - (signal.previousValues?.invalidationLevel || signal.invalidationLevel));
            const pnl = currentPrice - benchmarkEntryPrice;
            signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : -1.0;
            if (signal.realizedRR < -1.0) signal.realizedRR = -1.0; // Cap loss at -1R
            signal.holdingDurationHours = Math.max(1, Math.round(hoursActive));
            hasChanges = true;
            sendTelegramUpdate(signal, 'SL_HIT');
            console.log(`[Signal Tracker] 🛑 ${signal.symbol} LONG SL_HIT @ ${currentPrice} (Realized RR: ${signal.realizedRR}R)`);
          } else if (currentPrice >= signal.targets.t3.price && signal.status !== 'HIT_T3') {
            signal.status = 'HIT_T3';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            signal.realizedRR = signal.targets.t3.rr;
            signal.holdingDurationHours = Math.max(1, Math.round(hoursActive));
            hasChanges = true;
            sendTelegramUpdate(signal, 'HIT_T3');
          } else if (currentPrice >= signal.targets.t2.price) {
            if (signal.status !== 'HIT_T2') {
              signal.status = 'HIT_T2';
              signal.realizedRR = signal.targets.t2.rr;
              hasChanges = true;
              sendTelegramUpdate(signal, 'HIT_T2');
            }
            // Triple Trailing Ratchet: T1 structural level, ATR dynamic distance, or Breakeven
            const atrTrail = realAtr > 0 ? (currentPrice - (2.2 * realAtr)) : 0;
            const structuralTrail = signal.targets.t1.price;
            const newTrailingSL = Math.max(signal.invalidationLevel, structuralTrail, atrTrail, benchmarkEntryPrice);
            if (newTrailingSL > signal.invalidationLevel) {
              signal.invalidationLevel = formatDec(newTrailingSL);
              hasChanges = true;
            }
          } else if (currentPrice >= signal.targets.t1.price) {
            if (signal.status === 'ACTIVE') {
              signal.status = 'HIT_T1';
              signal.realizedRR = signal.targets.t1.rr;
              hasChanges = true;
              sendTelegramUpdate(signal, 'HIT_T1');
            }
            // Section 26: T1 Breakeven Lock & Monotonic Ratchet
            const atrTrail = realAtr > 0 ? (currentPrice - (2.5 * realAtr)) : 0;
            const newTrailingSL = Math.max(signal.invalidationLevel, benchmarkEntryPrice, atrTrail);
            if (newTrailingSL > signal.invalidationLevel) {
              signal.invalidationLevel = formatDec(newTrailingSL);
              hasChanges = true;
            }
          } else if (signal.status === 'ACTIVE' && currentMove > (distToT1 * 0.65)) {
            // Early Breakeven Trailing when >65% on way to T1
            if (signal.invalidationLevel < benchmarkEntryPrice) {
              signal.invalidationLevel = benchmarkEntryPrice;
              hasChanges = true;
            }
          }
        } else {
          // SHORT Direction
          if (currentPrice >= signal.invalidationLevel) {
            signal.status = 'SL_HIT';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            const rRisk = Math.abs((signal.previousValues?.invalidationLevel || signal.invalidationLevel) - benchmarkEntryPrice);
            const pnl = benchmarkEntryPrice - currentPrice;
            signal.realizedRR = rRisk > 0 ? formatDec(D(pnl).div(rRisk)) : -1.0;
            if (signal.realizedRR < -1.0) signal.realizedRR = -1.0; // Cap loss at -1R
            signal.holdingDurationHours = Math.max(1, Math.round(hoursActive));
            hasChanges = true;
            sendTelegramUpdate(signal, 'SL_HIT');
            console.log(`[Signal Tracker] 🛑 ${signal.symbol} SHORT SL_HIT @ ${currentPrice} (Realized RR: ${signal.realizedRR}R)`);
          } else if (currentPrice <= signal.targets.t3.price && signal.status !== 'HIT_T3') {
            signal.status = 'HIT_T3';
            signal.closedAt = Date.now();
            signal.exitPrice = currentPrice;
            signal.exitUsdTryRate = liveUsdTry;
            signal.realizedRR = signal.targets.t3.rr;
            signal.holdingDurationHours = Math.max(1, Math.round(hoursActive));
            hasChanges = true;
            sendTelegramUpdate(signal, 'HIT_T3');
          } else if (currentPrice <= signal.targets.t2.price) {
            if (signal.status !== 'HIT_T2') {
              signal.status = 'HIT_T2';
              signal.realizedRR = signal.targets.t2.rr;
              hasChanges = true;
              sendTelegramUpdate(signal, 'HIT_T2');
            }
            const atrTrail = realAtr > 0 ? (currentPrice + (2.2 * realAtr)) : Infinity;
            const structuralTrail = signal.targets.t1.price;
            const newTrailingSL = Math.min(signal.invalidationLevel, structuralTrail, atrTrail, benchmarkEntryPrice);
            if (newTrailingSL < signal.invalidationLevel && newTrailingSL > 0) {
              signal.invalidationLevel = formatDec(newTrailingSL);
              hasChanges = true;
            }
          } else if (currentPrice <= signal.targets.t1.price) {
            if (signal.status === 'ACTIVE') {
              signal.status = 'HIT_T1';
              signal.realizedRR = signal.targets.t1.rr;
              hasChanges = true;
              sendTelegramUpdate(signal, 'HIT_T1');
            }
            const atrTrail = realAtr > 0 ? (currentPrice + (2.5 * realAtr)) : Infinity;
            const newTrailingSL = Math.min(signal.invalidationLevel, benchmarkEntryPrice, atrTrail);
            if (newTrailingSL < signal.invalidationLevel && newTrailingSL > 0) {
              signal.invalidationLevel = formatDec(newTrailingSL);
              hasChanges = true;
            }
          } else if (signal.status === 'ACTIVE' && currentMove > (distToT1 * 0.65)) {
            if (signal.invalidationLevel > benchmarkEntryPrice) {
              signal.invalidationLevel = benchmarkEntryPrice;
              hasChanges = true;
            }
          }
        }
      } catch (signalErr) {
        console.error(`[Signal Tracker] Error processing single signal ${signal.symbol}:`, signalErr);
      }
    }

    // Re-Entry (Yeniden Giriş) Takip Motoru:
    // Aşama 3 ile tam çıkış yapılan pozisyonlar için yeni trend çizgisi kırılımı takibi
    const reEntryCandidates = updatedSignals.filter((s: any) => 
      s.needsReEntryTracking === true && (s.status === 'CLOSED' || s.status === 'CLOSED_BY_REVERSAL')
    );

    for (const reSig of reEntryCandidates) {
      try {
        const isOriginalLong = reSig.direction === 'LONG';
        const assetDef = { symbol: reSig.symbol, assetType: reSig.assetType } as any;
        const [w, d, h4, h1, m15] = await Promise.all([
          getLiveAssetCandles(assetDef, '1w', 250),
          getLiveAssetCandles(assetDef, '1d', 500),
          getLiveAssetCandles(assetDef, '4h', 500),
          getLiveAssetCandles(assetDef, '1h', 1000),
          getLiveAssetCandles(assetDef, '15m', 1500)
        ]);
        
        if (w && d && h4 && h1 && m15 && h1.length > 25) {
          const mtf = evaluateMTF(w, d.slice(-60), h4, h1, m15);
          const setupStatus = isOriginalLong ? (mtf.h4Setup.direction === 'LONG' ? 'LONG' : 'NEUTRAL') : (mtf.h4Setup.direction === 'SHORT' ? 'SHORT' : 'NEUTRAL');
          
          if (setupStatus === reSig.direction) {
            const currentPrice = h1[h1.length - 1].close;
            reSig.needsReEntryTracking = false;
            reSig.reEntryTriggeredAt = Date.now();
            reSig.reEntryPrice = currentPrice;
            hasChanges = true;

            const rationaleText = `Aşama 3 tam çıkış sonrası MTF Taraması (1W, 1D, 4H, 1H, 15M) ile düşen trend kırılımı ve makro uyuşmazlıklar teyit edildi. Pozisyona Yeniden Giriş (Re-Entry) onaylandı.`;
            sendTelegramTrimExit(reSig.symbol, 'RE_ENTRY', rationaleText, currentPrice);
            console.log(`[Signal Tracker] 🔄 ${reSig.symbol} RE-ENTRY TEYİTLENDİ (@ ${currentPrice}).`);
          }
        }
      } catch (reErr) {
        console.error(`[Signal Tracker] Error checking re-entry for ${reSig.symbol}:`, reErr);
      }
    }

    if (hasChanges) {
      await saveSignals(updatedSignals);

      // MODÜL 1: Oto-İkame (Auto-Replenish) ve Canlı Rebalance Tetikleyici
      // Top 10'daki bir fırsat geçersiz olmuşsa veya kota boşluğu varsa, anında yedekten ikame et!
      try {
        const currentStore = getSignalsStore();
        const replenishResult = autoReplenishCuratedTop10(currentStore);
        if (replenishResult.promotedSignals.length > 0) {
          console.log(`[Signal Tracker] 🚀 Oto-İkame Tetiklendi: ${replenishResult.promotedSignals.length} adet yeni fırsat Top 10 Model Portföye terfi etti.`);
          addRotationEvents(replenishResult.rotationEvents);
          await saveSignals(replenishResult.updatedSignals);

          // Telegram bildirimleri
          for (const rot of replenishResult.rotationEvents) {
            const promoted = replenishResult.promotedSignals.find(s => s.symbol === rot.newSymbol);
            if (promoted) {
              sendTelegramPortfolioRotation(
                { symbol: rot.evictedSymbol, curatorScore: rot.evictedScore } as any,
                promoted,
                rot.reason,
                +(rot.scoreDelta / 10).toFixed(2)
              );
            }
          }

          // Portföy sermaye dağılımını canlı olarak anında yeniden dengele
          const { rebalanceLivePortfolio } = await import('./agents/portfolio-manager');
          await rebalanceLivePortfolio();
        }
      } catch (replenishErr) {
        console.error('[Signal Tracker] Auto-replenish error:', replenishErr);
      }
    }
  } catch (err) {
    console.error('[Signal Tracker] Error during lifecycle check:', err);
  } finally {
    isTracking = false;
  }
}

export function startSignalTracker() {
  console.log('⚡ [Signal Tracker] Background lifecycle price monitor initialized (initial delay 3s).');
  setTimeout(runSignalLifecycleCheck, 3000);

  console.log('⚡ [Live Ticker] High-frequency lightweight price updater started (25s interval).');
  setInterval(runLightweightPriceTicker, 25000);
}

let isTickerRunning = false;

async function runLightweightPriceTicker() {
  if (isTickerRunning) return;
  isTickerRunning = true;
  
  try {
    const allSignals = getSignalsStore();
    const activeOrPending = allSignals.filter(s => s.status === 'ACTIVE' || s.status === 'PENDING');
    
    if (activeOrPending.length === 0) {
      isTickerRunning = false;
      return;
    }

    // Try getting USD/TRY once
    let liveUsdTry = 0;
    try {
      liveUsdTry = await getUsdTryRate();
    } catch {}

    const promises = activeOrPending.map(async (signal) => {
      let currentPrice = 0;
      if (signal.assetType === 'crypto') {
         try {
           const tick = await fetchLiveTicker24h(signal.symbol);
           if (tick && tick.lastPrice > 0) currentPrice = tick.lastPrice;
         } catch {}
      } else {
         try {
            let yahooSym = signal.symbol;
            if (signal.assetType === 'bist') {
              if (!yahooSym.endsWith('.IS')) yahooSym = yahooSym + '.IS';
            } else if (signal.assetType === 'commodity') {
              if (yahooSym === 'XAUUSD') yahooSym = 'GC=F';
              else if (yahooSym === 'XAGUSD') yahooSym = 'SI=F';
              else if (yahooSym === 'BRENT') yahooSym = 'BZ=F';
            }
            const quote: any = await yahoo.quote(yahooSym, {}, { validateResult: false });
            if (quote && quote.regularMarketPrice) currentPrice = quote.regularMarketPrice;
         } catch {}
      }
      
      if (currentPrice > 0) {
        const benchmarkEntryPrice = signal.initialPrice || signal.entryZone.currentPrice;
        const isLong = signal.direction === 'LONG';
        const cPrice = D(currentPrice);
        const bPrice = D(benchmarkEntryPrice);
        const changePct = isLong
          ? cPrice.minus(bPrice).div(bPrice).mul(100)
          : bPrice.minus(cPrice).div(bPrice).mul(100);
          
        updateLiveState(signal.id, {
          currentPrice,
          currentReturn: formatDec(changePct),
          ...(liveUsdTry > 0 ? { currentUsdTryRate: liveUsdTry } : {})
        });
      }
    });

    await Promise.all(promises);
  } catch (err) {
    // Silent fail for lightweight ticker
  } finally {
    isTickerRunning = false;
  }
}



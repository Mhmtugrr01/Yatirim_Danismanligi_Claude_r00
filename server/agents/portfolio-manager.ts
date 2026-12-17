import { GoogleGenAI } from '@google/genai';
import { SignalOpportunity, CapitalAllocationReport, PortfolioAllocation } from '../types';
import { getPerformanceMetrics, getSignalsStore } from '../signal-db';
import { getMacroSnapshot } from '../market-data';
import { getAllMarketRegimes } from './market-regime-agent';
import { D, formatDec } from '../utils/math';
import { calculateSignalPnL } from '../utils/pnl-calculator';
import { DataIntegrityError, optionalFinite, requireFinite } from '../utils/integrity';

let genAIInstance: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI | null {
  if (!genAIInstance && process.env.GEMINI_API_KEY) {
    try {
      genAIInstance = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });
    } catch {
      genAIInstance = null;
    }
  }
  return genAIInstance;
}

// ============================================================================
// OLYMPUS R01 MİMARİSİ: FAZ 0 (Decimal Math & Çift Tavanlı USD Normalize)
// ============================================================================
const BASE_RISK_PERCENT = D('1.0'); 

// Faz 0.5: İki Ayrı, Bağımsız Sermaye Tavanı Kontrolü
const MAX_NOTIONAL_PERCENT = D('25.0'); // Tek bir varlığa tahsis edilen sermaye tavanı %25
const MAX_RISK_PER_CLUSTER_PERCENT = D('25.0'); // Küme başına toplam risk tavanı (Risk bütçesinin %25'i)
const MAX_TOTAL_RISK_BUDGET_PERCENT = D('15.0');

// Drawdown Eşikleri (Zirveden Düşüş)
const DD_HALT_ENTRIES = D('15.0'); 
const DD_REVIEW_MODE = D('25.0'); 

const FRICTION_R_THRESHOLDS: Record<string, ReturnType<typeof D>> = {
  'crypto': D('0.4'), 
  'us_stock': D('0.6'),
  'bist': D('1.2'), 
  'commodity': D('0.5')
};

// Faz 0.4: Taban Para Birimi Tanımı (BIST için USDTRY Normalize)
import yahoo from '../yahoo-client';
import { fetchLiveTicker24h, fetchWithBackoff, getUsdTryRate } from '../market-data';

let cachedUSDTRY = D('36.45');
let lastUSDTRYFetch = 0;

async function refreshUSDTRYRate() {
  const now = Date.now();
  if (now - lastUSDTRYFetch > 300 * 1000) { // 5 min cache
    try {
      const liveRate = await getUsdTryRate();
      if (liveRate > 20 && liveRate < 60) {
        cachedUSDTRY = D(liveRate);
        lastUSDTRYFetch = now;
        console.log(`[Portfolio Manager] Canlı USD/TRY Kuru Güncellendi: ${cachedUSDTRY.toString()}`);
      }
    } catch {
      console.log(`[Portfolio Manager] USD/TRY kuru önbellekten korundu: ${cachedUSDTRY.toString()}`);
    }
  }
}

const getUSDTRYRate = () => cachedUSDTRY;

function normalizeToUSD(amount: number | ReturnType<typeof D>, assetType: string): ReturnType<typeof D> {
  const decAmount = D(amount);
  if (assetType === 'bist') {
    return decAmount.div(getUSDTRYRate());
  }
  return decAmount;
}

export async function determineCapitalAllocation(
  newOpportunities: SignalOpportunity[],
  activeSignals: SignalOpportunity[],
  accountCapital?: number
): Promise<CapitalAllocationReport> {
  await refreshUSDTRYRate();
  
  const timestamp = Date.now();

  // --------------------------------------------------------------------------
  // GÖREV 3: Sermaye Tahsisinin 10 Varlığa Kilitlenmesi (Top 10 Curated List Lock)
  // --------------------------------------------------------------------------
  // Kesinlikle TÜM taranan sinyallere (35-40 adet) değil, YALNIZCA VE YALNIZCA
  // curatedList (Top 10 / isCuratedTop10 === true) içindeki varlıklara sermaye tahsis edilir.
  // Portföy sermayesi ($10,000) 35-40 farklı sinyale bölünüp kuşa dönmez (%1-%2 sermaye yerine);
  // her bir elit pozisyon %8 - %15 arasında anlamlı, etkili, profesyonel bir portföy ağırlığı alır.
  const curatedNewPool = newOpportunities
    .filter(op => op.isCuratedTop10 === true || (op.curatorRank !== undefined && op.curatorRank <= 10));
  
  const rankScore = (op: SignalOpportunity): number => {
    const curator = optionalFinite(op.curatorScore);
    if (curator !== null) return curator;
    const overall = optionalFinite(op.overallScore);
    if (overall !== null) return overall;
    throw new DataIntegrityError(
      `${op.symbol} curatorScore/overallScore eksik; sıralamaya giremez`
    );
  };
  const rankableNewOpportunities = newOpportunities.filter(
    (op) => optionalFinite(op.curatorScore) !== null || optionalFinite(op.overallScore) !== null
  );

  const eligibleNewOpportunities = (curatedNewPool.length > 0
    ? curatedNewPool
    : rankableNewOpportunities.sort((a, b) => rankScore(b) - rankScore(a))
  ).slice(0, 10);

  const eligibleActiveSignals = activeSignals
    .filter(s => s.isCuratedTop10 !== false)
    .slice(0, 10);
  
  // --------------------------------------------------------------------------
  // 1. ZİRVEDEN İTİBAREN DRAWDOWN (HIGH-WATER MARK) DEVRE KESİCİSİ
  // --------------------------------------------------------------------------
  const allSignals = getSignalsStore();
  const closedSignals = allSignals.filter(s => optionalFinite(s.closedAt) !== null);

  closedSignals.sort(
    (a, b) =>
      requireFinite(a.closedAt, 'closedAt') - requireFinite(b.closedAt, 'closedAt')
  );

  let currentEquityR = D(0);
  let peakEquityR = D(0);

  for (const s of closedSignals) {
    const pnl = calculateSignalPnL(s);
    currentEquityR = currentEquityR.plus(D(pnl.rMultiple));
    if (currentEquityR.gt(peakEquityR)) peakEquityR = currentEquityR;
  }

  let unrealizedR = D(0);
  let totalLongRiskPct = D(0);
  let totalShortRiskPct = D(0);
  for (const active of eligibleActiveSignals) {
    if (active.direction === 'LONG') totalLongRiskPct = totalLongRiskPct.plus(BASE_RISK_PERCENT);
    if (active.direction === 'SHORT') totalShortRiskPct = totalShortRiskPct.plus(BASE_RISK_PERCENT);
    if (active.status === 'PENDING') continue; // Not entered yet
    const pnl = calculateSignalPnL(active);
    unrealizedR = unrealizedR.plus(D(pnl.rMultiple));
  }

  const totalCurrentEquityR = currentEquityR.plus(unrealizedR);
  
  let drawdownR = peakEquityR.minus(totalCurrentEquityR);
  if (drawdownR.lt(0)) drawdownR = D(0);
  
  const currentDrawdownPercent = drawdownR.mul(BASE_RISK_PERCENT);
  
  let cbStatus: 'NORMAL' | 'HALTED_NEW_ENTRIES' | 'REVIEW_MODE' = 'NORMAL';
  const regimes = await getAllMarketRegimes();
  
  // Enforce Max 70% single-direction risk
  const MAX_SINGLE_DIRECTION_RISK = MAX_TOTAL_RISK_BUDGET_PERCENT.mul(0.7);
  
  if (currentDrawdownPercent.gte(DD_REVIEW_MODE)) cbStatus = 'REVIEW_MODE';
  else if (currentDrawdownPercent.gte(DD_HALT_ENTRIES)) cbStatus = 'HALTED_NEW_ENTRIES';

  // --------------------------------------------------------------------------
  // 2. MAKRO REJİM BANTLARI (Zorunlu Kademeler)
  // --------------------------------------------------------------------------
  const macro = await getMacroSnapshot();
  let cashBand = '15% - 30%';
  let recommendedCash = D('22.5');
  let isPanicPhase = false;
  
  const isEuphoria = (macro.vix.value < 15 && eligibleActiveSignals.length > 5);
  const isBearMarket = (macro.dxy.trend === 'BULLISH' && macro.vix.value > 25);
  
  if (macro.vix.value > 35) {
    cashBand = '40% - 70%';
    recommendedCash = D('55');
    isPanicPhase = true;
  } else if (isBearMarket) {
    cashBand = '60% - 80%';
    recommendedCash = D('70');
  } else if (isEuphoria) {
    cashBand = '30% - 50%';
    recommendedCash = D('40');
  }

  const actions: PortfolioAllocation[] = [];
  const clusterRiskMap = new Map<string, ReturnType<typeof D>>();

  // --------------------------------------------------------------------------
  // 3. AKTİF POZİSYONLARIN YÖNETİMİ & ACI EŞİKLİ SWAP MOTORU
  // --------------------------------------------------------------------------
  for (const active of eligibleActiveSignals) {
    const clusterId = active.clusterThemeId || active.assetType;
    const frictionRThreshold = FRICTION_R_THRESHOLDS[active.assetType] || D('1.0');
    
    const entry = normalizeToUSD(active.initialPrice || active.entryZone.currentPrice, active.assetType);
    const target = normalizeToUSD(active.targets.t3.price, active.assetType);
    const stop = normalizeToUSD(active.invalidationLevel, active.assetType);
    const current = normalizeToUSD(active.currentPrice || (active.initialPrice || active.entryZone.currentPrice), active.assetType);
    
    const riskDist = entry.minus(stop).abs();
    const rewardDist = active.direction === 'LONG' ? target.minus(current) : current.minus(target);
    
    let remainingR = D(0);
    if (riskDist.gt(0) && rewardDist.gt(0)) {
      remainingR = rewardDist.div(riskDist);
    }

    // WINNER PROTECTION (Kazanan Pozisyon Koruma Kalkanı):
    // T1/T2/T3 vurmuş pozisyonlar kârını realize etmiş ve stopunu başabaşa çekmiştir.
    // ASLA yeni bir sinyal için feda edilemez / swap yapılamaz.
    const isProtectedWinningTrade = ['HIT_T1', 'HIT_T2', 'HIT_T3'].includes(active.status) || active.isProtectedWinningTrade === true;

    // Sadece momentumunu kaybetmiş, time-stop sınırındaki veya stopa yaklaşmış zayıf pozisyonlar SWAP adayı olabilir
    const hoursHeld = active.holdingDurationHours || 0;
    const isWeakOrTimeStopped = hoursHeld > 48 || remainingR.lt(0.8) || (active.currentReturn !== undefined && active.currentReturn < 0);
    const isEligibleForSwap = !isProtectedWinningTrade && isWeakOrTimeStopped;

    let bestSwapCandidate: SignalOpportunity | null = null;
    let expectedAlphaR = D(0);

    if (isEligibleForSwap) {
      for (const newOp of eligibleNewOpportunities) {
        if (newOp.assetType !== active.assetType) continue; 
        
        // Küme korelasyon tavanı kontrolü: Yeni adayın kümesi portföy risk tavanını aşmamalıdır
        const newOpClusterId = newOp.clusterThemeId || newOp.assetType;
        const currentClusterRisk = clusterRiskMap.get(newOpClusterId) || D(0);
        const maxRiskForThisCluster = MAX_TOTAL_RISK_BUDGET_PERCENT.mul(MAX_RISK_PER_CLUSTER_PERCENT).div(100);
        if (currentClusterRisk.gte(maxRiskForThisCluster) && newOpClusterId !== clusterId) {
          continue; // Küme risk tavanı dolu
        }

        const newEntry = normalizeToUSD(newOp.entryZone.currentPrice, newOp.assetType);
        const newStop = normalizeToUSD(newOp.invalidationLevel, newOp.assetType);
        const newTarget = normalizeToUSD(newOp.targets.t3.price, newOp.assetType);
        
        const newRiskDist = newEntry.minus(newStop).abs();
        const newRewardDist = newOp.direction === 'LONG' ? newTarget.minus(newEntry) : newEntry.minus(newTarget);
        const newR = newRiskDist.gt(0) ? newRewardDist.div(newRiskDist) : D(0);
        
        const alphaR = newR.minus(remainingR);
        if (alphaR.gt(frictionRThreshold) && alphaR.gt(expectedAlphaR)) {
          bestSwapCandidate = newOp;
          expectedAlphaR = alphaR;
        }
      }
    }

    const { riskPct, notionalPct, stopDistPct } = calculateSizing(active, isPanicPhase);
    
    clusterRiskMap.set(clusterId, (clusterRiskMap.get(clusterId) || D(0)).plus(riskPct));

    // Phase 2.3: TRIM Support Evidence Counting
    // If position has been held for > 48 hours (momentum decaying) OR trailing stop is very tight
    const isMomentumDecaying = hoursHeld > 48 || remainingR.lt(0.5);
    
    let supportEvidenceCount = 0;
    if (active.quantDetails?.divergenceType === 'BEARISH' && active.direction === 'LONG') supportEvidenceCount++;
    if (active.quantDetails?.volumeSurgeRatio && active.quantDetails.volumeSurgeRatio < 0.8) supportEvidenceCount++; // Relative strength decay proxy
    if (active.macroConfirmation?.warningFlag) supportEvidenceCount++;

    if (isMomentumDecaying && cbStatus === 'NORMAL' && !bestSwapCandidate) {
      if (supportEvidenceCount >= 2) {
        actions.push({
          symbol: active.symbol,
          action: 'REDUCE',
          targetAllocationPercent: formatDec(D(notionalPct).div(2)), // Trim half
          notionalAllocationPercent: formatDec(notionalPct),
          riskAmountPercent: formatDec(riskPct),
          stopDistancePercent: formatDec(stopDistPct),
          rationale: `YÜKSEK GÜVENLİ TRIM: Birincil zayıflama (Momentum sönümlenmesi) + ${supportEvidenceCount} destekleyici kanıt (Göreli güç/Hacim düşüşü). Kısmi kâr alımı önerilir.`
        });
        continue;
      } else if (supportEvidenceCount === 1) {
        actions.push({
          symbol: active.symbol,
          action: 'REDUCE',
          targetAllocationPercent: formatDec(D(notionalPct).mul('0.75')), // Trim 25%
          notionalAllocationPercent: formatDec(notionalPct),
          riskAmountPercent: formatDec(riskPct),
          stopDistancePercent: formatDec(stopDistPct),
          rationale: `DÜŞÜK GÜVENLİ TRIM: Birincil zayıflama var ancak sadece 1 destekleyici kanıt mevcut. Riski hafifçe azalt.`
        });
        continue;
      }
    }

    if (bestSwapCandidate && cbStatus === 'NORMAL') {
      actions.push({
        symbol: active.symbol,
        action: 'SWAP_PROPOSED',
        targetAllocationPercent: 0,
        notionalAllocationPercent: formatDec(notionalPct),
        riskAmountPercent: formatDec(riskPct),
        stopDistancePercent: formatDec(stopDistPct),
        rationale: `Kalan potansiyel R daraldı. ${bestSwapCandidate.symbol} kodlu varlıkta net +${formatDec(expectedAlphaR)}R ekstra asimetri tespit edildi (Sürtünme eşiği: ${formatDec(frictionRThreshold)}R aşıldı).`,
        swapTargetSymbol: bestSwapCandidate.symbol,
        expectedAlpha: formatDec(expectedAlphaR)
      });
    } else {
      actions.push({
        symbol: active.symbol,
        action: 'HOLD',
        targetAllocationPercent: formatDec(notionalPct),
        notionalAllocationPercent: formatDec(notionalPct),
        riskAmountPercent: formatDec(riskPct),
        stopDistancePercent: formatDec(stopDistPct),
        rationale: `Mevcut matematiksel potansiyel korunuyor. Hedefe uzaklık ve R matrisi geçerli.`
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. YENİ FIRSATLAR VE BAĞIMSIZ 2 TAVAN İHLAL KONTROLÜ (Faz 0.5)
  // --------------------------------------------------------------------------
  if (cbStatus === 'NORMAL') {
    for (const newOp of eligibleNewOpportunities) {
      const regimeInfo = regimes[newOp.assetType];
      let { riskPct, notionalPct, stopDistPct, mult } = calculateSizing(newOp, isPanicPhase, true, regimeInfo ? regimeInfo.regimeSizeMultiplier : 1.0);
      
      if (newOp.direction === 'LONG' && totalLongRiskPct.plus(riskPct).gt(MAX_SINGLE_DIRECTION_RISK)) {
        continue;
      }
      if (newOp.direction === 'SHORT' && totalShortRiskPct.plus(riskPct).gt(MAX_SINGLE_DIRECTION_RISK)) {
        continue;
      }

      if (mult.eq(0)) continue; 

      const clusterId = newOp.clusterThemeId || newOp.assetType;
      const currentClusterRisk = clusterRiskMap.get(clusterId) || D(0);
      
      // CEILING 2: KÜME RİSK TAVANI KONTROLÜ (Bağımsız %25 Risk Tavanı)
      const maxRiskForThisCluster = MAX_TOTAL_RISK_BUDGET_PERCENT.mul(MAX_RISK_PER_CLUSTER_PERCENT).div(100);
      const projectedClusterRisk = currentClusterRisk.plus(riskPct);
      
      if (projectedClusterRisk.gt(maxRiskForThisCluster)) {
        continue; // Küme riski tavanı aşıldı, bu fırsat izole ediliyor.
      }

      const isSwapTarget = actions.some(a => a.swapTargetSymbol === newOp.symbol);
      let rationaleText = `Matematiksel giriş onaylandı. Risk: %${formatDec(riskPct)}, Hacim (Notional): %${formatDec(notionalPct)}. `;
      
      if (isPanicPhase) {
        rationaleText += `Panik Rejimi Devrede: Risk 3'e bölünerek 1. Tranşe kademeli giriş uygulandı.`;
      } else {
        rationaleText += `Küme Korelasyon Riski (%${formatDec(projectedClusterRisk)}) tavanın altında.`;
      }
      
      actions.push({
        symbol: newOp.symbol,
        action: isSwapTarget ? 'INCREASE' : 'ENTER',
        targetAllocationPercent: formatDec(notionalPct),
        notionalAllocationPercent: formatDec(notionalPct),
        riskAmountPercent: formatDec(riskPct),
        stopDistancePercent: formatDec(stopDistPct),
        rationale: rationaleText
      });
      
      clusterRiskMap.set(clusterId, projectedClusterRisk);
      if (newOp.direction === 'LONG') totalLongRiskPct = totalLongRiskPct.plus(riskPct);
      if (newOp.direction === 'SHORT') totalShortRiskPct = totalShortRiskPct.plus(riskPct);
    }
  }

  // --- 5. HEDGE-FUND GRADE PORTFOLIO NORMALIZATION (PRO-RATA SCALING) ---
  let totalIdealNotional = D(0);
  for (const a of actions) {
    totalIdealNotional = totalIdealNotional.plus(a.notionalAllocationPercent);
  }

  const maxDeployableCapital = D(100).minus(recommendedCash);
  let actualDeployedCapital = totalIdealNotional;

  if (totalIdealNotional.gt(maxDeployableCapital)) {
    const scaleFactor = maxDeployableCapital.div(totalIdealNotional);
    for (const a of actions) {
      const scaledNotional = D(a.notionalAllocationPercent).mul(scaleFactor);
      a.notionalAllocationPercent = formatDec(scaledNotional);
      a.targetAllocationPercent = formatDec(scaledNotional);
      a.riskAmountPercent = formatDec(D(a.riskAmountPercent).mul(scaleFactor));
      if (!a.rationale.includes('Fraksiyonel Ölçekleme')) {
         a.rationale += ` [Portföy Tavanı Aşıldığı İçin Fraksiyonel Ölçekleme: x${formatDec(scaleFactor)}]`;
      }
    }
    actualDeployedCapital = maxDeployableCapital;
  } else {
    recommendedCash = D(100).minus(actualDeployedCapital);
  }

  // Calculate allocatedAmountDollars ONLY if accountCapital is explicitly provided and positive.
  // Never fabricate a fake $10,000 capital.
  const hasRealCapital = typeof accountCapital === 'number' && !isNaN(accountCapital) && accountCapital > 0;
  for (const a of actions) {
    if (hasRealCapital) {
      a.allocatedAmountDollars = formatDec(D(a.notionalAllocationPercent).mul(accountCapital!).div(100));
    } else {
      a.allocatedAmountDollars = undefined;
    }
  }

  const baseReport: CapitalAllocationReport = {
    timestamp,
    recommendedCashReservePercent: formatDec(recommendedCash),
    recommendedCashBand: cashBand,
    circuitBreakerStatus: cbStatus,
    currentDrawdownPercent: formatDec(currentDrawdownPercent),
    rebalanceActions: actions,
    executiveSummary: generateDeterministicSummary(cbStatus, formatDec(currentDrawdownPercent), cashBand),
    accountCapital: hasRealCapital ? accountCapital : undefined
  };

  return baseReport;
}

// --------------------------------------------------------------------------
// YARDIMCI MATEMATİK FONKSİYONLARI (DECIMAL.JS İLE)
// --------------------------------------------------------------------------
export function calculateSizing(op: SignalOpportunity, isPanicPhase: boolean, isNewEntry: boolean = false, regimeSizeMultiplier = 1.0) {
  const score = requireFinite(op.overallScore, 'overallScore');
  let mult = D(0);
  
  // Section 17.3 Skor Çarpanı (Dar Aralık)
  // Skor 90-100: taban risk × 1.25 (A+ Sınıfı)
  // Skor 75-89: taban risk × 1.0 (A Sınıfı)
  // Skor 65-74: taban risk × 0.75 (Geçer Eşik)
  // Skor < 65: 0 (Asgari geçer eşiğin altı elenir)
  if (score >= 90) mult = D('1.25');
  else if (score >= 75) mult = D('1.0');
  else if (score >= 65) mult = D('0.75');
  else mult = D('0');

  // Bölüm 16.5 Asimetrik Süreç: Yeni girenler küçük boyutla (standart riskin %50'si) girer
  if (isNewEntry) {
    mult = mult.mul('0.5'); 
  }
  
  let riskPct = BASE_RISK_PERCENT.mul(mult);
  
  if (isPanicPhase) {
    riskPct = riskPct.div(3.0); // Bölüm 16.5 & 18.2 Rejim Bazlı Kademeli Giriş (Tranşe)
  }

  // USD Normalized Calculations
  const entry = normalizeToUSD(op.entryZone.currentPrice, op.assetType);
  const stop = normalizeToUSD(op.invalidationLevel, op.assetType);
  
  let stopDistPct = entry.minus(stop).abs().div(entry).mul(100);
  if (stopDistPct.lt('0.1')) stopDistPct = D('0.1'); 
  
  riskPct = riskPct.mul(regimeSizeMultiplier);

  // Bölüm 17.1 & Bölüm 20: Volatilite Ayarlı Risk Paritesi (ATR / Stop Mesafesi)
  // Notional = (Toplam Sermaye × Risk Yüzdesi × Skor Çarpanı) / Stop Mesafesi (%)
  // Yüksek oynaklıkta daha az sermaye, stabil varlıkta daha çok sermaye.
  let notionalPct = riskPct.div(stopDistPct.div(100));
  
  // Bölüm 11.6 & Bölüm 17.4: Mutlak Notional Tavanı (Maks %25)
  if (notionalPct.gt(MAX_NOTIONAL_PERCENT)) {
    notionalPct = MAX_NOTIONAL_PERCENT;
  }

  return { riskPct, notionalPct, stopDistPct, mult };
}

function generateDeterministicSummary(cbStatus: string, drawdown: number, cashBand: string): string {
  if (cbStatus === 'REVIEW_MODE') {
    return `KUSURSUZ İFLAS KORUMA (REVIEW) MODU AKTİF. Portföy High-Water Mark (Zirve) seviyesinden %${drawdown} drawdown yedi. Tüm yeni risk iştahı KİLİTLENDİ.`;
  }
  if (cbStatus === 'HALTED_NEW_ENTRIES') {
    return `DEVRE KESİCİ (HALT) AKTİF. Drawdown seviyesi %${drawdown}. Sistemin yeni hacim açması geçici olarak engellendi. Açık pozisyonlar mekanik olarak yönetiliyor.`;
  }
  return `R01 Sermaye Tahsisi Kusursuz Çalıştı. Rejim Bandı: ${cashBand}. Küme Risk Tavanları (Maks %25 R-Bütçesi) ve Fraksiyonel Notional Boyutlandırma (Max %25) kuralları milimetrik olarak uygulandı.`;
}

/**
 * Section 22: Asynchronous Instant Live Portfolio Rebalance Engine
 * Reads persistent event-sourced ledger without requiring a full heavy market scan.
 */
export async function rebalanceLivePortfolio(accountCapital?: number): Promise<CapitalAllocationReport> {
  const allSignals = getSignalsStore();
  const activeSignals = allSignals.filter(s => (s.status === 'ACTIVE' || s.status === 'HIT_T1' || s.status === 'HIT_T2') && s.isCuratedTop10 !== false).slice(0, 10);
  const pendingSignals = allSignals.filter(s => s.status === 'PENDING' && s.isCuratedTop10 === true).slice(0, 10);

  const report = await determineCapitalAllocation(pendingSignals, activeSignals, accountCapital);
  return report;
}



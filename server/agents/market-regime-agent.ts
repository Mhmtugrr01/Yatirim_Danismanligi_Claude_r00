import { MarketRegimeClassification, MarketRegimeStage, AssetType, Candle } from '../types';
import { getMacroSnapshot, fetchLiveTicker24h, fetchWithBackoff, globalMarketBreadth, getLiveAssetCandles, AssetDefinition } from '../market-data';
import { calculateRSI, evaluateTechnicalSetup } from '../quant-engine';
import yahoo from '../yahoo-client';
import { sendTelegramCustomMessage } from '../telegram';

let cachedRegimes: Record<AssetType, MarketRegimeClassification> | null = null;
let lastRegimeFetch = 0;
let previousRegimeStages: Record<AssetType, MarketRegimeStage> | null = null;

function getBenchmarkDefinition(assetType: AssetType): AssetDefinition {
  switch (assetType) {
    case 'crypto':
      return { symbol: 'BTC-USD', binanceSymbol: 'BTCUSDT', name: 'Bitcoin (BTC)', assetType: 'crypto', basePrice: 64000, dailyVolumeMillions: 1500, sectorOrCategory: 'Crypto Benchmark' };
    case 'us_stock':
      return { symbol: 'SPY', name: 'S&P 500 ETF (SPY)', assetType: 'us_stock', basePrice: 560, dailyVolumeMillions: 25000, sectorOrCategory: 'US Stock Benchmark' };
    case 'bist':
      return { symbol: 'THYAO', name: 'THY (BIST Likit Lider)', assetType: 'bist', basePrice: 310, dailyVolumeMillions: 150, sectorOrCategory: 'BIST Benchmark' };
    case 'commodity':
      return { symbol: 'XAUUSD', name: 'Ons Altın (XAUUSD)', assetType: 'commodity', basePrice: 2500, dailyVolumeMillions: 10000, sectorOrCategory: 'Commodity Benchmark' };
  }
}

async function getMtfContext(symbol: string, assetType: AssetType, binanceSymbol?: string) {
  const asset: AssetDefinition = { symbol, name: symbol, assetType, binanceSymbol, basePrice: 100, dailyVolumeMillions: 100, sectorOrCategory: 'General' };
  
  const [h1, h4, d1, w1] = await Promise.all([
    getLiveAssetCandles(asset, '1h', 1000).catch(() => []),
    getLiveAssetCandles(asset, '4h', 500).catch(() => []),
    getLiveAssetCandles(asset, '1d', 500).catch(() => []),
    getLiveAssetCandles(asset, '1w', 250).catch(() => []),
  ]);

  const getRSIArray = (candles: any[]) => {
    if (!candles || candles.length < 15) return [];
    return calculateRSI(candles, 14);
  };

  const getRSI = (rsiArr: number[]) => {
    if (!rsiArr || rsiArr.length === 0) return 'N/A';
    return rsiArr[rsiArr.length - 1].toFixed(1);
  };

  const getTrend = (candles: any[]) => { 
     if (!candles || candles.length < 2) return 'N/A';
     const last = candles[candles.length - 1];
     const prev = candles[candles.length - 2];
     return last.close > prev.close ? 'YÜKSELİŞ' : 'DÜŞÜŞ';
  };

  const checkRsiOverboughtContinuity = (rsiArr: number[], threshold = 70, minCandles = 5) => {
    if (rsiArr.length < minCandles) return false;
    for (let i = rsiArr.length - minCandles; i < rsiArr.length; i++) {
       if (rsiArr[i] < threshold) return false;
    }
    return true;
  };

  const checkBearishDivergence = (candles: any[], rsiArr: number[]) => {
    if (candles.length < 25 || rsiArr.length < 25) return false;
    
    // Mathematical Swing Pivot Detection for Bearish Divergence
    // Higher High in Price accompanied by Lower High in Momentum (RSI)
    const pivotHighIndices: number[] = [];
    const len = Math.min(candles.length, rsiArr.length);
    for (let i = 2; i < len - 2; i++) {
      if (
        candles[i].high >= candles[i - 1].high &&
        candles[i].high >= candles[i - 2].high &&
        candles[i].high >= candles[i + 1].high &&
        candles[i].high >= candles[i + 2].high
      ) {
        pivotHighIndices.push(i);
      }
    }

    if (pivotHighIndices.length < 2) return false;

    // Compare the last two distinct pivot highs
    const lastPivotIdx = pivotHighIndices[pivotHighIndices.length - 1];
    const prevPivotIdx = pivotHighIndices[pivotHighIndices.length - 2];

    const priceHigherHigh = candles[lastPivotIdx].high > candles[prevPivotIdx].high * 1.002;
    const rsiLowerHigh = rsiArr[lastPivotIdx] < rsiArr[prevPivotIdx] - 1.5;

    return priceHigherHigh && rsiLowerHigh;
  };

  const h1RsiArr = getRSIArray(h1);
  const h4RsiArr = getRSIArray(h4);
  const d1RsiArr = getRSIArray(d1);
  const w1RsiArr = getRSIArray(w1);

  return {
    '1H': { rsi: getRSI(h1RsiArr), trend: getTrend(h1), rsiArr: h1RsiArr, candles: h1 },
    '4H': { rsi: getRSI(h4RsiArr), trend: getTrend(h4), rsiArr: h4RsiArr, candles: h4 },
    '1D': { rsi: getRSI(d1RsiArr), trend: getTrend(d1), rsiArr: d1RsiArr, candles: d1 },
    '1W': { rsi: getRSI(w1RsiArr), trend: getTrend(w1), rsiArr: w1RsiArr, candles: w1 },
    checkRsiOverboughtContinuity,
    checkBearishDivergence
  };
}

// ============================================================================
// H4 INTRADAY DPM TRIGGER EVALUATION (Bölüm 12.3 & 12.4)
// NOT: H4 asla bağımsız bir Genel Portföy Rejimi ilan etmez!
// H4'ün görevi DPM için anlık Trailing Stop, Trim ve Swap tetiklerini üretmektir.
// ============================================================================
export interface H4IntradayDpmSignal {
  action: 'TIGHTEN_TRAILING_STOP' | 'TRIGGER_TRIM' | 'FREEZE_NEW_LONGS' | 'NORMAL_MONITORING';
  actionTitleTr: string;
  rationale: string;
  rsiH4: number;
  isBreakdown: boolean;
}

export function resolveCurrentRsi(rsiArr: number[]): number | null {
  if (!Array.isArray(rsiArr) || rsiArr.length === 0) return null;
  const value = rsiArr[rsiArr.length - 1];
  return Number.isFinite(value) ? value : null;
}

export function evaluateH4IntradayDpm(h4Candles: Candle[], d1RegimeStage: MarketRegimeStage): H4IntradayDpmSignal {
  if (!h4Candles || h4Candles.length < 15) {
    return {
      action: 'NORMAL_MONITORING',
      actionTitleTr: 'Normal Takip',
      rationale: 'Yetersiz H4 verisi, normal izleme aktif.',
      rsiH4: 50,
      isBreakdown: false
    };
  }

  const rsiArr = calculateRSI(h4Candles, 14);
  const resolvedRsi = resolveCurrentRsi(rsiArr);
  if (resolvedRsi === null) {
    return {
      action: 'NORMAL_MONITORING',
      actionTitleTr: 'Normal Takip',
      rationale: 'RSI hesaplanamadı (N/A); sentetik 50 değeri kullanılmadı, sinyal üretilmedi.',
      rsiH4: 0,
      isBreakdown: false
    };
  }
  const currentRsi = resolvedRsi;
  const lastCandle = h4Candles[h4Candles.length - 1];
  const prevCandles = h4Candles.slice(-10, -1);
  const lowestRecent = Math.min(...prevCandles.map(c => c.low));
  
  // H4 mum gövdesi son swing low altına sarktı mı? (Yerel yapısal kırılım)
  const isBreakdown = lastCandle.close < lowestRecent;

  if (isBreakdown || currentRsi < 45) {
    return {
      action: 'TIGHTEN_TRAILING_STOP',
      actionTitleTr: 'DPM Tetiklendi: Trailing Stop Sıkılaştırıldı & Kısmi Kâr Al (TRIM)',
      rationale: `4H RSI (${currentRsi.toFixed(1)}) geriledi ve intraday zayıflama oluştu. Açık LONG pozisyon stopları en yakın yapısal desteğe çekildi.`,
      rsiH4: currentRsi,
      isBreakdown: true
    };
  }

  if (d1RegimeStage === 'GEC_BOGA_DIKKAT' || d1RegimeStage === 'ZIRVE_TERSINE_DONUS') {
    return {
      action: 'FREEZE_NEW_LONGS',
      actionTitleTr: 'DPM: Yeni Alımlar Kısıtlandı (0.5x Sizing), Kâr Koruma Modu',
      rationale: `Günlük makro rejim (${d1RegimeStage}) öfori/aşırı ısınma gösteriyor. Yeni pozisyon alımları sınırlandı.`,
      rsiH4: currentRsi,
      isBreakdown: false
    };
  }

  return {
    action: 'NORMAL_MONITORING',
    actionTitleTr: 'Normal Takip (DPM Pasif)',
    rationale: 'H4 grafiğinde anormal bir kırılım yok.',
    rsiH4: currentRsi,
    isBreakdown: false
  };
}

export async function evaluateMarketRegime(assetType: AssetType): Promise<MarketRegimeClassification> {
  const macro = await getMacroSnapshot();
  const benchmarkDef = getBenchmarkDefinition(assetType);
  
  // Varlığa özgü benchmark verisi (Crypto: BTC, US Stock: SPY, BIST: THYAO, Commodity: XAUUSD)
  const h4Candles = await getLiveAssetCandles(benchmarkDef, '4h', 500).catch(() => []);
  const d1Candles = await getLiveAssetCandles(benchmarkDef, '1d', 500).catch(() => []);
  
  const d1RSI = d1Candles.length >= 15 ? calculateRSI(d1Candles, 14) : [];
  const currentD1Rsi = d1RSI.length > 0 ? d1RSI[d1RSI.length - 1] : 50;

  // GERÇEK VERİ: VIX 10 Günlük Ortalama & Sıçrama Tespiti
  const vixDef: AssetDefinition = { symbol: '^VIX', name: 'VIX', assetType: 'us_stock', basePrice: 15, dailyVolumeMillions: 100, sectorOrCategory: 'Index' };
  const vixCandles = await getLiveAssetCandles(vixDef, '1d', 500).catch(() => []);
  let vix10dSMA = 0;
  let currentVix = macro.vix.value;
  let isVixDataMissing = false;
  let vixRoc10 = 0;
  let vixAcceleration = 0;
  if (vixCandles && vixCandles.length >= 25) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
    
    // R03 Sec 11.1: Ikinci Turev (Ivme)
    const vixT0 = currentVix;
    const vixT10 = vixCandles[vixCandles.length - 11].close;
    const vixT20 = vixCandles[vixCandles.length - 21].close;
    
    vixRoc10 = ((vixT0 - vixT10) / vixT10) * 100;
    const vixPrevRoc10 = ((vixT10 - vixT20) / vixT20) * 100;
    vixAcceleration = vixRoc10 - vixPrevRoc10;
  } else if (vixCandles && vixCandles.length >= 10) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
  } else {
    isVixDataMissing = true;
  }
  const vixSpiked = (vix10dSMA > 0 && currentVix > vix10dSMA * 1.20) || (vixRoc10 > 15 && vixAcceleration > 10);

  // GERÇEK VERİ: DXY 10 Günlük Değişim, ROC(10) & İkinci Türev (İvme) Tespiti (R03 Section 11.1)
  const dxyDef: AssetDefinition = { symbol: 'DX-Y.NYB', name: 'DXY', assetType: 'us_stock', basePrice: 100, dailyVolumeMillions: 100, sectorOrCategory: 'Currency' };
  const dxyCandles = await getLiveAssetCandles(dxyDef, '1d', 500).catch(() => []);
  let dxySpiked = false;
  let dxyChangePct = 0;
  let dxyRoc10 = 0;
  let dxyAcceleration = 0;
  let isDxyDataMissing = false;
  if (dxyCandles && dxyCandles.length >= 25) {
    const currentDxy = dxyCandles[dxyCandles.length - 1].close;
    const dxyT10 = dxyCandles[dxyCandles.length - 11].close;
    const dxyT20 = dxyCandles[dxyCandles.length - 21].close;

    dxyRoc10 = ((currentDxy - dxyT10) / dxyT10) * 100;
    const dxyPrevRoc10 = ((dxyT10 - dxyT20) / dxyT20) * 100;
    dxyAcceleration = dxyRoc10 - dxyPrevRoc10;
    dxyChangePct = dxyRoc10;

    // Sıçrama / İvmelenme Tespiti (ROC > 1.5% ve pozitif ivme)
    if (dxyRoc10 > 1.5 && dxyAcceleration > 0.5) {
      dxySpiked = true;
    }
  } else if (dxyCandles && dxyCandles.length >= 5) {
    const dxy5DaysAgo = dxyCandles[dxyCandles.length - 5].close;
    const currentDxy = dxyCandles[dxyCandles.length - 1].close;
    dxyChangePct = ((currentDxy - dxy5DaysAgo) / dxy5DaysAgo) * 100;
    if (dxyChangePct > 1.5) {
      dxySpiked = true;
    }
  } else {
    isDxyDataMissing = true;
  }

  // Piyasa Genişliği (50 EMA üzeri hisse/kripto yüzdesi)
  const breadthPct = globalMarketBreadth[assetType] ?? 50;

  // Teknik Göstergeler & Ortalama Hesaplamaları
  const currentPrice = d1Candles.length > 0 ? d1Candles[d1Candles.length - 1].close : 0;
  const sma50Slice = d1Candles.slice(-50);
  const sma50 = sma50Slice.length > 0 ? sma50Slice.reduce((s, c) => s + c.close, 0) / sma50Slice.length : currentPrice;
  const sma200Slice = d1Candles.slice(-80);
  const sma200 = sma200Slice.length > 0 ? sma200Slice.reduce((s, c) => s + c.close, 0) / sma200Slice.length : sma50;
  
  const isAboveSMA50 = currentPrice >= sma50;
  const isAboveSMA200 = currentPrice >= sma200;

  const technicalD1 = d1Candles.length >= 30 ? evaluateTechnicalSetup(d1Candles) : null;
  const technicalH4 = h4Candles.length >= 30 ? evaluateTechnicalSetup(h4Candles) : null;

  // RSI Sürekliliği (Son 5 mum 68+ veya 35-)
  const recentD1RSI = d1RSI.slice(-5);
  const rsiOverboughtSustained = recentD1RSI.length === 5 && recentD1RSI.every(r => r >= 68);
  const rsiOversoldSustained = recentD1RSI.length === 5 && (recentD1RSI.every(r => r <= 35) || (currentD1Rsi < 35 && recentD1RSI.some(r => r <= 30)));

  let classification: MarketRegimeStage = 'TESTERE_YATAY';
  let stageTitleTr = 'Testere / Yatay Piyasa';
  let rationaleLines: string[] = [];
  let regimeSizeMultiplier = 0.75;
  let cashBand = '%30-50 (Yatay Piyasa - Seçici İşlem)';
  let recommendedCashPercent = 40;
  let score = 60;
  let proactiveTrimTrigger = false;
  let shortScoreBonus = 0;
  let longAllowed = true;
  let shortAllowed = true;
  let macroHealth: 'BULLISH' | 'NEUTRAL' | 'BEARISH' = 'NEUTRAL';
  let volatilityRisk: 'LOW' | 'ELEVATED' | 'PANIC' = 'LOW';
  
  // 4-Cell Matrix Classification
  let matrixVolClass: 'HIGH' | 'LOW' = 'LOW';
  let matrixTrendClass: 'TREND' | 'RANGE' = 'TREND';
  
  if (d1Candles.length > 50) {
    const atrs = [];
    for(let i=1; i<d1Candles.length; i++) {
       atrs.push(d1Candles[i].high - d1Candles[i].low);
    }
    const currentAtr = atrs.slice(-14).reduce((a,b)=>a+b,0)/14;
    const avgAtr = atrs.slice(-50).reduce((a,b)=>a+b,0)/50;
    matrixVolClass = currentAtr > avgAtr * 1.1 ? 'HIGH' : 'LOW';
    
    // Trend/Range based on SMA spacing
    const trendStrength = Math.abs(sma50 - sma200) / sma200;
    matrixTrendClass = trendStrength > 0.03 ? 'TREND' : 'RANGE';
  }

  // Veri Şeffaflığı Uyarısı (Madde 2)
  if (isVixDataMissing || isDxyDataMissing || d1Candles.length < 20) {
    rationaleLines.push(`⚠️ [VERİ ŞEFFAFLIĞI UYARISI]: ${isVixDataMissing ? 'VIX ' : ''}${isDxyDataMissing ? 'DXY ' : ''}${d1Candles.length < 20 ? 'Benchmark ' : ''}verisi sınırlı. Analiz mevcut verilerle gerçekleştirildi.`);
  }

  // ====================================================================================
  // 7 AŞAMALI MASTER REJİM DEĞERLENDİRMESİ (Bölüm 25.2 & Bölüm 18)
  // ====================================================================================

  // 1. AYI / DÜŞÜŞ (AYI_DUSUS) — Kapitülasyon veya Genel Yapısal Düşüş Trendi
  const isCapitulation = (vixSpiked || dxySpiked) && breadthPct < 30;
  const isStructuralBear = !isAboveSMA50 && currentPrice < sma200 && breadthPct < 35 && currentD1Rsi < 45;
  
  if (isCapitulation || isStructuralBear) {
    classification = 'AYI_DUSUS';
    stageTitleTr = 'Ayı Piyasası / Düşüş Trendi';
    regimeSizeMultiplier = 0.33;
    cashBand = '%60-80 (Ayı Piyasası - Maksimum Nakit)';
    recommendedCashPercent = 70;
    score = 35;
    shortScoreBonus = 20;
    proactiveTrimTrigger = true;
    macroHealth = 'BEARISH';
    volatilityRisk = vixSpiked ? 'PANIC' : 'ELEVATED';

    rationaleLines.push(`AYI_DUSUS Kriterleri Onaylandı:`);
    if (isCapitulation) {
      rationaleLines.push(`- Kapitülasyon Riski: VIX/DXY makro baskısı ile piyasa genişliği kritik (%${breadthPct} < 30).`);
    } else {
      rationaleLines.push(`- Fiyat 50/200 SMA altında ($${currentPrice.toFixed(2)} < SMA50 $${sma50.toFixed(2)} / SMA200 $${sma200.toFixed(2)}).`);
      rationaleLines.push(`- Piyasa Genişliği zayıf (%${breadthPct} < 35) ve Günlük RSI düşüş trendinde (${currentD1Rsi.toFixed(1)} < 45).`);
    }
  }
  // 2. GEÇ BOĞA / DİKKAT (GEC_BOGA_DIKKAT) — Öfori & Kırılgan Yükseliş
  else if (rsiOverboughtSustained && (breadthPct < 40 || vixSpiked || dxySpiked)) {
    classification = 'GEC_BOGA_DIKKAT';
    stageTitleTr = 'Geç Boğa / Aşırı Isınma & Dikkat';
    regimeSizeMultiplier = 0.5;
    cashBand = '%30-50 (Öfori - Kâr Al / Risk Azalt)';
    recommendedCashPercent = 40;
    score = 55;
    proactiveTrimTrigger = true;
    macroHealth = 'NEUTRAL';
    volatilityRisk = vixSpiked ? 'ELEVATED' : 'LOW';

    rationaleLines.push(`GEC_BOGA_DIKKAT (Öfori / Kırılgan Yükseliş) Kriterleri Onaylandı:`);
    rationaleLines.push(`- Günlük RSI 68 üzerinde uzun süreli (5+ mum) aşırı ısınma (RSI: ${currentD1Rsi.toFixed(1)}).`);
    if (breadthPct < 40) rationaleLines.push(`- Piyasa Genişliğinde negatif ayrışma/diverjans (%${breadthPct} < 40).`);
    if (vixSpiked) rationaleLines.push(`- Makro Baskı: VIX (${currentVix.toFixed(2)}) 10 günlük ortalamasının %20 üzerinde.`);
  }
  // 3. ZİRVE / TERSİNE DÖNÜŞ (ZIRVE_TERSINE_DONUS) — Tepe Yapı Kırılımı (Bearish CHOCH / Sweep)
  else if (
    (technicalD1?.structureBreak.type === 'BEARISH_CHOCH' || 
     technicalH4?.structureBreak.type === 'BEARISH_CHOCH' || 
     technicalD1?.rsiDivergence.type.includes('BEARISH') || 
     technicalD1?.liquiditySweep.type === 'BEARISH_SWEEP') &&
    (breadthPct < 45 || currentD1Rsi < 50 || vixSpiked)
  ) {
    classification = 'ZIRVE_TERSINE_DONUS';
    stageTitleTr = 'Zirve / Yapısal Tersine Dönüş';
    regimeSizeMultiplier = 0.5;
    cashBand = '%40-60 (Zirve Dönüşü - Defansif)';
    recommendedCashPercent = 50;
    score = 45;
    proactiveTrimTrigger = true;
    macroHealth = 'BEARISH';
    volatilityRisk = 'ELEVATED';

    rationaleLines.push(`ZIRVE_TERSINE_DONUS Kriterleri Onaylandı:`);
    if (technicalD1?.structureBreak.type === 'BEARISH_CHOCH' || technicalH4?.structureBreak.type === 'BEARISH_CHOCH') {
      rationaleLines.push(`- Üst zaman diliminde tepe yapısal kırılımı (Bearish CHOCH) gerçekleşti.`);
    }
    if (technicalD1?.rsiDivergence.type.includes('BEARISH')) {
      const divLabel = technicalD1.rsiDivergence.type === 'HIDDEN_BEARISH' ? 'Gizli Negatif RSI Uyumsuzluğu' : 'Net Negatif RSI Uyumsuzluğu (Bearish Divergence)';
      rationaleLines.push(`- Günlük grafikte ${divLabel} tespit edildi.`);
    }
    if (technicalD1?.liquiditySweep.type === 'BEARISH_SWEEP') {
      rationaleLines.push(`- Zirve likidite süpürmesi (Bearish Sweep) sonrası fiyat geri çekiliyor.`);
    }
    rationaleLines.push(`- Piyasa Genişliği zayıflıyor (%${breadthPct}).`);
  }
  // 4. DİP / TOPARLANMA (DIP_TOPARLANMA) — rsiOversoldSustained & Dip Sweep / Bullish CHOCH
  else if (
    rsiOversoldSustained || 
    (currentD1Rsi <= 38 && (
      technicalD1?.liquiditySweep.type === 'BULLISH_SWEEP' || 
      technicalD1?.structureBreak.type === 'BULLISH_CHOCH' || 
      technicalD1?.rsiDivergence.type.includes('BULLISH') || 
      technicalH4?.structureBreak.type === 'BULLISH_CHOCH'
    ))
  ) {
    classification = 'DIP_TOPARLANMA';
    stageTitleTr = 'Dip / Aşırı Satım Toparlanması';
    regimeSizeMultiplier = 0.75;
    cashBand = '%25-40 (Kademeli Tranşe Girişi)';
    recommendedCashPercent = 35;
    score = 70;
    macroHealth = 'NEUTRAL';
    volatilityRisk = 'LOW';

    rationaleLines.push(`DIP_TOPARLANMA Kriterleri Onaylandı:`);
    if (rsiOversoldSustained) {
      rationaleLines.push(`- rsiOversoldSustained Aktif: Günlük RSI ardışık 5 bar boyunca aşırı satım bölgesinde (RSI: ${currentD1Rsi.toFixed(1)}).`);
    } else {
      rationaleLines.push(`- Günlük RSI dipten dönüşte (${currentD1Rsi.toFixed(1)} <= 38).`);
    }
    if (technicalD1?.liquiditySweep.type === 'BULLISH_SWEEP') {
      rationaleLines.push(`- Dip likidite süpürmesi (Bullish Sweep) gerçekleşti; kurumsal alıcılar devreye girdi.`);
    }
    if (technicalD1?.structureBreak.type === 'BULLISH_CHOCH' || technicalH4?.structureBreak.type === 'BULLISH_CHOCH') {
      rationaleLines.push(`- Yerel dip üzerinde pozitif yapı kırılımı (Bullish CHOCH) teyit edildi.`);
    }
    if (technicalD1?.rsiDivergence.type.includes('BULLISH')) {
      const divLabel = technicalD1.rsiDivergence.type === 'HIDDEN_BULLISH' ? 'Gizli Pozitif RSI Uyumsuzluğu' : 'Pozitif RSI Uyumsuzluğu (Bullish Divergence)';
      rationaleLines.push(`- ${divLabel} yükseliş dönüşünü destekliyor.`);
    }
  }
  // 5. ORTA BOĞA (ORTA_BOGA) — Güçlü Trend & Yüksek Genişlik
  else if (
    isAboveSMA50 && 
    isAboveSMA200 && 
    breadthPct >= 55 && 
    currentD1Rsi >= 50 && 
    currentD1Rsi < 68 && 
    !rsiOverboughtSustained && 
    !vixSpiked
  ) {
    classification = 'ORTA_BOGA';
    stageTitleTr = 'Orta Boğa / Güçlü Trend Genişlemesi';
    regimeSizeMultiplier = 1.25;
    cashBand = '%15-25 (Tam Risk-On / Trend Takibi)';
    recommendedCashPercent = 20;
    score = 90;
    macroHealth = 'BULLISH';
    volatilityRisk = 'LOW';

    rationaleLines.push(`ORTA_BOGA (Güçlü Trend Genişlemesi) Kriterleri Onaylandı:`);
    rationaleLines.push(`- Fiyat 50 & 200 SMA üzerinde güçlü ($${currentPrice.toFixed(2)} > SMA50 $${sma50.toFixed(2)} & SMA200 $${sma200.toFixed(2)}).`);
    rationaleLines.push(`- Piyasa Genişliği yüksek (%${breadthPct} >= 55) ve katılım geniş.`);
    rationaleLines.push(`- Günlük RSI (${currentD1Rsi.toFixed(1)}) 50-68 bandında dengeli yükseliş momentumunda (Aşırı ısınma yok).`);
    rationaleLines.push(`- VIX (${currentVix.toFixed(2)}) ve DXY makro baskısı stabil.`);
  }
  // 6. ERKEN BOĞA (ERKEN_BOGA) — Yeni Kırılım / Yükseliş Başlangıcı
  else if (
    (isAboveSMA50 || (d1Candles.length >= 2 && d1Candles[d1Candles.length - 1].close > d1Candles[d1Candles.length - 2].close)) && 
    breadthPct >= 45 && 
    breadthPct < 60 && 
    currentD1Rsi >= 45 && 
    currentD1Rsi < 65 && 
    (technicalD1?.structureBreak.type === 'BULLISH_CHOCH' || 
     technicalD1?.structureBreak.type === 'BULLISH_BOS' || 
     technicalH4?.structureBreak.type === 'BULLISH_CHOCH' || 
     (isAboveSMA50 && !vixSpiked && !dxySpiked))
  ) {
    classification = 'ERKEN_BOGA';
    stageTitleTr = 'Erken Boğa / Yükseliş Başlangıcı';
    regimeSizeMultiplier = 1.0;
    cashBand = '%15-30 (Risk-On)';
    recommendedCashPercent = 25;
    score = 80;
    macroHealth = 'BULLISH';
    volatilityRisk = 'LOW';

    rationaleLines.push(`ERKEN_BOGA Kriterleri Onaylandı:`);
    rationaleLines.push(`- Fiyat 50 SMA üzerinde toparlanmada ($${currentPrice.toFixed(2)} vs SMA50 $${sma50.toFixed(2)}).`);
    rationaleLines.push(`- Piyasa Genişliği yükselişe geçiyor (%${breadthPct}).`);
    rationaleLines.push(`- Momentum RSI (${currentD1Rsi.toFixed(1)}) pozitif eşiği aştı.`);
    rationaleLines.push(`- Makro volatilite (VIX: ${currentVix.toFixed(2)}) sakin.`);
  }
  // 7. TESTERE / YATAY (TESTERE_YATAY) — Pozitif hiçbir trend kriterine net uymadığında DÜRÜST VARSAYILAN
  else {
    classification = 'TESTERE_YATAY';
    stageTitleTr = 'Testere / Yatay Kararsız Bant';
    regimeSizeMultiplier = 0.75;
    cashBand = '%30-50 (Yatay Piyasa - Seçici İşlem)';
    recommendedCashPercent = 40;
    score = 60;
    macroHealth = 'NEUTRAL';
    volatilityRisk = 'LOW';

    rationaleLines.push(`TESTERE_YATAY (Kararsız Bant) Kriterleri:`);
    rationaleLines.push(`- Fiyat ve momentum net bir boğa veya ayı trendi teyit etmiyor (Belirsiz/Yatay aralık).`);
    rationaleLines.push(`- Günlük RSI: ${currentD1Rsi.toFixed(1)} (40-60 nötr bandında).`);
    rationaleLines.push(`- Benchmark Fiyatı: $${currentPrice.toFixed(2)} (SMA50: $${sma50.toFixed(2)}, SMA200: $${sma200.toFixed(2)}).`);
    rationaleLines.push(`- Piyasa Genişliği: %${breadthPct}. Seçici risk yönetimi ve dar stoplu işlemler önerilir.`);
  }

  return {
    assetClass: assetType,
    stage: classification,
    stageTitleTr,
    recommendedCashBand: cashBand,
    recommendedCashPercent,
    longAllowed,
    shortAllowed,
    score,
    regimeSizeMultiplier,
    shortScoreBonus,
    proactiveTrimTrigger,
    factors: {
      macroHealth,
      volatilityRisk,
      marketBreadth: breadthPct,
      trendSMA200: isAboveSMA200 ? 'ABOVE' : 'BELOW',
      momentumRsi: Math.round(currentD1Rsi)
    },
    executiveRationaleTr: rationaleLines.join('\n'),
    rationale: rationaleLines,
    timestamp: Date.now()
  } as MarketRegimeClassification;
}

export async function getAllMarketRegimes(): Promise<Record<AssetType, MarketRegimeClassification>> {
  const now = Date.now();
  if (cachedRegimes && (now - lastRegimeFetch) < 300 * 1000) {
    return cachedRegimes;
  }
  const [crypto, us_stock, bist, commodity] = await Promise.all([
    evaluateMarketRegime('crypto'),
    evaluateMarketRegime('us_stock'),
    evaluateMarketRegime('bist'),
    evaluateMarketRegime('commodity')
  ]);
  cachedRegimes = { crypto, us_stock, bist, commodity };
  lastRegimeFetch = now;
  return cachedRegimes;
}

export async function checkAndNotifyRegimeTransitions(): Promise<{
  transitionsDetected: boolean;
  changedClasses: string[];
}> {
  const currentRegimes = await getAllMarketRegimes();
  const assetClasses: AssetType[] = ['crypto', 'us_stock', 'bist', 'commodity'];
  const changedClasses: string[] = [];
  if (!previousRegimeStages) {
    previousRegimeStages = {
      crypto: currentRegimes.crypto.stage,
      us_stock: currentRegimes.us_stock.stage,
      bist: currentRegimes.bist.stage,
      commodity: currentRegimes.commodity.stage
    };
    return { transitionsDetected: false, changedClasses: [] };
  }
  for (const ac of assetClasses) {
    const prev = previousRegimeStages[ac];
    const curr = currentRegimes[ac];
    if (prev && prev !== curr.stage) {
      changedClasses.push(ac);
      console.log(`[Regime Monitor] 🚨 ${ac.toUpperCase()} Rejim Değişikliği: ${prev} -> ${curr.stage}`);
      const classLabel = ac === 'crypto' ? '🌐 KRİPTO PİYASASI' :
        ac === 'us_stock' ? '🇺🇸 ABD BORSALARI (S&P 500 / NASDAQ)' :
        ac === 'bist' ? '🇹🇷 BORSA İSTANBUL (BIST 100)' : '🥇 ONS ALTIN & EMTİA';
      const alertMsg = `🏛️ *OLYMPUS | PİYASA REJİMİ DEĞİŞİKLİĞİ* 🏛️

` +
        `*Varlık Sınıfı*: ${classLabel}
` +
        `*Önceki Evre*: \`${prev}\`
` +
        `*YENİ EVRE*: *${curr.stageTitleTr}* (\`${curr.stage}\`)

` +
        `📊 *Yeni Nakit Bandı*: *${curr.recommendedCashBand}* (Tavsiye: %${curr.recommendedCashPercent})
` +
        `🛡️ *İşlem İzni*: Long: ${curr.longAllowed ? '✅ Açık' : '❌ Kısıtlı'} | Short: ${curr.shortAllowed ? '✅ Açık' : '❌ Kısıtlı'}
` +
        `⚖️ *Rejim Skoru*: ${curr.score}/100

` +
        `🔍 *Gerekçe & Analiz*: ${curr.executiveRationaleTr}

` +
        `⚠️ _Bölüm 18 gereği: Rejim nakit bandı sermaye tavanını yönetir; mevcut açık pozisyonlar stop kurallarına göre korunur._`;
      await sendTelegramCustomMessage(alertMsg);
      previousRegimeStages[ac] = curr.stage;
    }
  }
  return {
    transitionsDetected: changedClasses.length > 0,
    changedClasses
  };
}

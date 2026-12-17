/**
 * CANONICAL PIVOT ENGINE (KANONİK PİVOT MOTORU)
 * FAZ 4 — Pure Deterministic Causal Pivot Detection Engine
 * 
 * KRİTİK KURAL VE KISITLAMALAR:
 * 1. Fraktal parametreleri config'te sabitlenir (varsayılan: 3 sol + 3 sağ).
 * 2. Pivot, yalnız sağ taraftaki gerekli barlar kapanıp onu doğruladığında dışarı verilir.
 * 3. Pivot zamanı ile "bilindiği an" ayrıdır; algoritma henüz bilinmeyen bir pivotu kullanamaz.
 * 4. Kapanmamış bar yok sayılır.
 * 5. Yapısal genlik yalnız adaydan önce bilinen onaylı karşıt pivot ve ATR verisinden hesaplanır;
 *    gelecekteki ham pivotlar veya tüm geleceğin yüzdelik dağılımı kullanılmaz.
 * 6. Derece ataması nedensel (causal) ve önek-kararlı (prefix-stable) olur: aynı geçmiş veri
 *    önekine daha fazla bar eklendiğinde geçmiş pivotların kimliği/derecesi/genliği değişmez.
 * 7. Veri eksikse hiçbir uydurma yapılmaz: ATR yetersiz veya OHLC geçersizse
 *    DATA_INSUFFICIENT_HISTORY / INVALID_PIVOT_INPUT döner. Sabit ATR=1, sentetik pivot yasaktır.
 * 8. Çıktı deterministik sıralıdır; kimlik üretimi çakışmasızdır.
 */

import { Candle } from '../types';
import {
  Timeframe,
  ConfirmedPivot,
  CanonicalCandle,
  CanonicalPivotConfig,
  CanonicalPivotResult,
  CanonicalPivotSuccess,
  CanonicalPivotFailure,
  isCanonicalCandleUnclosed
} from './types';

export const DEFAULT_CANONICAL_PIVOT_CONFIG: CanonicalPivotConfig = {
  version: '1.0.0',
  leftBars: 3,
  rightBars: 3,
  atrPeriod: 14,
  minCandlesRequired: 21, // 14 ATR + 3 Left + 3 Right + 1
  outsideBarResolution: 'INTRADAY_DIRECTION',
  degreeThresholds: {
    minorMaxAtr: 2.0,
    intermediateMaxAtr: 4.0
  }
};

/**
 * Mum serisinin matematiksel ve kronolojik bütünlüğünü doğrular.
 * Hiçbir sentetik onarma veya mock veri üretimi yapmaz.
 */
export function validateCandleIntegrityForPivot(
  candles: readonly CanonicalCandle[] | readonly Candle[] | Candle[],
  config: CanonicalPivotConfig = DEFAULT_CANONICAL_PIVOT_CONFIG
): { isValid: boolean; failure?: CanonicalPivotFailure } {
  if (!candles || !Array.isArray(candles) || candles.length < config.minCandlesRequired) {
    return {
      isValid: false,
      failure: {
        success: false,
        errorCode: 'DATA_INSUFFICIENT_HISTORY',
        errorMessage: `Yetersiz mum geçmişi: En az ${config.minCandlesRequired} kapalı mum gereklidir (Alınan: ${candles?.length || 0}).`,
        details: {
          requiredBars: config.minCandlesRequired,
          actualBars: candles?.length || 0,
          invalidIndex: -1,
          reason: 'MIN_CANDLES_REQUIRED_NOT_MET'
        }
      }
    };
  }

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      !Number.isFinite(c.volume)
    ) {
      return {
        isValid: false,
        failure: {
          success: false,
          errorCode: 'INVALID_PIVOT_INPUT',
          errorMessage: `Geçersiz mum verisi: İndeks ${i} üzerinde NaN veya sonsuz değer saptandı.`,
          details: {
            requiredBars: config.minCandlesRequired,
            actualBars: candles.length,
            invalidIndex: i,
            reason: 'NON_FINITE_CANDLE_FIELD'
          }
        }
      };
    }

    if (c.open <= 0 || c.high <= 0 || c.low <= 0 || c.close <= 0 || c.volume < 0) {
      return {
        isValid: false,
        failure: {
          success: false,
          errorCode: 'INVALID_PIVOT_INPUT',
          errorMessage: `Geçersiz fiyat veya hacim: İndeks ${i} sıfır veya negatif fiyat/hacim içeriyor.`,
          details: {
            requiredBars: config.minCandlesRequired,
            actualBars: candles.length,
            invalidIndex: i,
            reason: 'NON_POSITIVE_PRICE_OR_VOLUME'
          }
        }
      };
    }

    if (c.high < c.low || c.high < c.open || c.high < c.close || c.low > c.open || c.low > c.close) {
      return {
        isValid: false,
        failure: {
          success: false,
          errorCode: 'INVALID_PIVOT_INPUT',
          errorMessage: `Tutarsız OHLC geometrisi: İndeks ${i} üzerinde High < Low veya Open/Close sınır dışı.`,
          details: {
            requiredBars: config.minCandlesRequired,
            actualBars: candles.length,
            invalidIndex: i,
            reason: 'GEOMETRIC_OHLC_INCONSISTENCY'
          }
        }
      };
    }

    if (i > 0 && c.time <= candles[i - 1].time) {
      return {
        isValid: false,
        failure: {
          success: false,
          errorCode: 'INVALID_PIVOT_INPUT',
          errorMessage: `Kronolojik sıra bozukluğu: İndeks ${i} zamanı (${c.time}) önceki mumdan (${candles[i - 1].time}) küçük veya eşit.`,
          details: {
            requiredBars: config.minCandlesRequired,
            actualBars: candles.length,
            invalidIndex: i,
            reason: 'CHRONOLOGICAL_TIME_INVERSION'
          }
        }
      };
    }
  }

  return { isValid: true };
}

/**
 * Nedensel (Causal) Wilder's ATR serisini hesaplar.
 * Bar k için hesaplanan değer yalnızca 0..k arasındaki geçmiş barları kullanır.
 * Geleceğe bakış (lookahead) kesinlikle yasaktır.
 */
export function calculateCausalAtrSeries(
  candles: readonly CanonicalCandle[] | readonly Candle[] | Candle[],
  period: number = 14
): number[] {
  const n = candles.length;
  if (n === 0) return [];

  const tr: number[] = new Array(n);
  tr[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < n; i++) {
    const hl = candles[i].high - candles[i].low;
    const hc = Math.abs(candles[i].high - candles[i - 1].close);
    const lc = Math.abs(candles[i].low - candles[i - 1].close);
    tr[i] = Math.max(hl, hc, lc);
  }

  const atr: number[] = new Array(n);
  let runningSum = 0;

  for (let i = 0; i < n; i++) {
    runningSum += tr[i];
    if (i < period) {
      // Başlangıç döneminde kümülatif ortalama
      atr[i] = runningSum / (i + 1);
    } else if (i === period) {
      // Wilder ilk tohum
      atr[i] = runningSum / period;
    } else {
      // Wilder smoothing: (öncekiATR * (period - 1) + TR) / period
      atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
    }
  }

  return atr;
}

/**
 * Ana Kanonik Pivot Çıkarım Motoru
 * Verilen mum serisi üzerinde yalnızca kapanmış barları değerlendirerek
 * nedensel, önek-kararlı ve deterministik onaylı pivotları üretir.
 */
export function findCanonicalPivots(
  rawCandles: readonly CanonicalCandle[] | readonly Candle[] | Candle[],
  symbol: string,
  timeframe: Timeframe,
  userConfig?: Partial<CanonicalPivotConfig>
): CanonicalPivotResult {
  const config: CanonicalPivotConfig = {
    ...DEFAULT_CANONICAL_PIVOT_CONFIG,
    ...userConfig,
    degreeThresholds: {
      ...DEFAULT_CANONICAL_PIVOT_CONFIG.degreeThresholds,
      ...userConfig?.degreeThresholds
    }
  };

  // Kapanmamış son barı filtrele (eğer bayrak verilmişse, tip güvenli - sıfır 'as any')
  let candles = rawCandles;
  if (candles.length > 0 && isCanonicalCandleUnclosed(candles[candles.length - 1])) {
    candles = candles.slice(0, candles.length - 1);
  }

  // Bütünlük denetimi
  const validation = validateCandleIntegrityForPivot(candles, config);
  if (!validation.isValid && validation.failure) {
    return validation.failure;
  }

  const n = candles.length;
  const atrSeries = calculateCausalAtrSeries(candles, config.atrPeriod);
  const confirmedPivots: ConfirmedPivot[] = [];

  const left = config.leftBars;
  const right = config.rightBars;

  // İnceleme aralığı: sol barlar geride, sağ barlar ileride olmalı
  // i indeksi pivotun oluştuğu mum
  // i + right indeksi pivotun kapandığı/onaylandığı bar
  for (let i = left; i <= n - 1 - right; i++) {
    const confirmationIndex = i + right;
    const confirmationTime = candles[confirmationIndex].time;
    const pivotTime = candles[i].time;
    const currentHigh = candles[i].high;
    const currentLow = candles[i].low;

    // 1. HIGH PIVOT KONTROLÜ
    let isHigh = true;
    for (let l = 1; l <= left; l++) {
      if (currentHigh <= candles[i - l].high) {
        isHigh = false;
        break;
      }
    }
    if (isHigh) {
      for (let r = 1; r <= right; r++) {
        if (currentHigh < candles[i + r].high) {
          isHigh = false;
          break;
        }
      }
    }

    // 2. LOW PIVOT KONTROLÜ
    let isLow = true;
    for (let l = 1; l <= left; l++) {
      if (currentLow >= candles[i - l].low) {
        isLow = false;
        break;
      }
    }
    if (isLow) {
      for (let r = 1; r <= right; r++) {
        if (currentLow > candles[i + r].low) {
          isLow = false;
          break;
        }
      }
    }

    // Helper to evaluate and register a HIGH pivot
    const processHigh = (isOutsideBar: boolean) => {
      // Causal Karşıt Pivot Arama:
      // Yalnızca şu ana kadar ONAYLANMIŞ ve bu mumdan KESİNLİKLE ÖNCE gelen (pivotIndex < i) karşıt pivotlar
      const priorOpposites = confirmedPivots.filter(
        p => p.direction === 'LOW' && p.pivotIndex < i && p.confirmationIndex <= confirmationIndex
      );

      let prevOppositePrice: number;
      if (priorOpposites.length > 0) {
        prevOppositePrice = priorOpposites[priorOpposites.length - 1].price;
      } else {
        // İlk pivot için nedensel geçmiş aralığın (0..i) en düşük seviyesi
        let minSoFar = candles[0].low;
        for (let k = 1; k <= i; k++) {
          if (candles[k].low < minSoFar) minSoFar = candles[k].low;
        }
        prevOppositePrice = minSoFar;
      }

      const amplitude = Math.abs(currentHigh - prevOppositePrice);
      const currentAtr = atrSeries[i];
      if (!currentAtr || currentAtr <= 0 || !Number.isFinite(currentAtr)) {
        throw new Error(`[FATAL GEOMETRY ERROR] Invalid or non-positive ATR (${currentAtr}) at bar ${i}. Synthetic fallbacks (1e-6) are strictly forbidden.`);
      }
      const atrNormalizedAmplitude = Number((amplitude / currentAtr).toFixed(4));

      let degree = 1;
      if (atrNormalizedAmplitude >= config.degreeThresholds.intermediateMaxAtr) {
        degree = 3;
      } else if (atrNormalizedAmplitude >= config.degreeThresholds.minorMaxAtr) {
        degree = 2;
      }

      const id = `piv-${symbol.replace(/[\/\:\.]/g, '')}-${timeframe}-HIGH-${pivotTime}`;

      confirmedPivots.push({
        id,
        symbol,
        timeframe,
        direction: 'HIGH',
        pivotTime,
        pivotIndex: i,
        confirmationTime,
        confirmationIndex,
        price: currentHigh,
        atrNormalizedAmplitude,
        degree,
        evidenceSource: isOutsideBar 
          ? `CANONICAL_FRACTAL_L${left}_R${right}_OUTSIDE_BAR` 
          : `CANONICAL_FRACTAL_L${left}_R${right}`
      });
    };

    // Helper to evaluate and register a LOW pivot
    const processLow = (isOutsideBar: boolean) => {
      // Causal Karşıt Pivot Arama:
      // Yalnızca şu ana kadar ONAYLANMIŞ ve bu mumdan KESİNLİKLE ÖNCE gelen (pivotIndex < i) karşıt pivotlar
      const priorOpposites = confirmedPivots.filter(
        p => p.direction === 'HIGH' && p.pivotIndex < i && p.confirmationIndex <= confirmationIndex
      );

      let prevOppositePrice: number;
      if (priorOpposites.length > 0) {
        prevOppositePrice = priorOpposites[priorOpposites.length - 1].price;
      } else {
        // İlk pivot için nedensel geçmiş aralığın (0..i) en yüksek seviyesi
        let maxSoFar = candles[0].high;
        for (let k = 1; k <= i; k++) {
          if (candles[k].high > maxSoFar) maxSoFar = candles[k].high;
        }
        prevOppositePrice = maxSoFar;
      }

      const amplitude = Math.abs(currentLow - prevOppositePrice);
      const currentAtr = atrSeries[i];
      if (!currentAtr || currentAtr <= 0 || !Number.isFinite(currentAtr)) {
        throw new Error(`[FATAL GEOMETRY ERROR] Invalid or non-positive ATR (${currentAtr}) at bar ${i}. Synthetic fallbacks (1e-6) are strictly forbidden.`);
      }
      const atrNormalizedAmplitude = Number((amplitude / currentAtr).toFixed(4));

      let degree = 1;
      if (atrNormalizedAmplitude >= config.degreeThresholds.intermediateMaxAtr) {
        degree = 3;
      } else if (atrNormalizedAmplitude >= config.degreeThresholds.minorMaxAtr) {
        degree = 2;
      }

      const id = `piv-${symbol.replace(/[\/\:\.]/g, '')}-${timeframe}-LOW-${pivotTime}`;

      confirmedPivots.push({
        id,
        symbol,
        timeframe,
        direction: 'LOW',
        pivotTime,
        pivotIndex: i,
        confirmationTime,
        confirmationIndex,
        price: currentLow,
        atrNormalizedAmplitude,
        degree,
        evidenceSource: isOutsideBar 
          ? `CANONICAL_FRACTAL_L${left}_R${right}_OUTSIDE_BAR` 
          : `CANONICAL_FRACTAL_L${left}_R${right}`
      });
    };

    const isOutsideBar = isHigh && isLow;

    if (isOutsideBar) {
      // Dış Çubuk (Outside Bar): Hem High hem Low fraktal zirvesi
      // Deterministik öncelik ve ayrıştırma kuralı:
      const isBullishBar = candles[i].close >= candles[i].open;
      if (config.outsideBarResolution === 'INTRADAY_DIRECTION') {
        if (isBullishBar) {
          // Açılış -> Dip -> Zirve -> Kapanış sırası: Önce LOW, sonra HIGH
          processLow(true);
          processHigh(true);
        } else {
          // Açılış -> Zirve -> Dip -> Kapanış sırası: Önce HIGH, sonra LOW
          processHigh(true);
          processLow(true);
        }
      } else if (config.outsideBarResolution === 'LOW_FIRST') {
        processLow(true);
        processHigh(true);
      } else {
        processHigh(true);
        processLow(true);
      }
    } else if (isHigh) {
      processHigh(false);
    } else if (isLow) {
      processLow(false);
    }
  }

  // Deterministik sıralama: pivotIndex artan, aynı mumda ise intraday yön kuralı
  confirmedPivots.sort((a, b) => {
    if (a.pivotIndex !== b.pivotIndex) return a.pivotIndex - b.pivotIndex;
    const c = candles[a.pivotIndex];
    const isBullish = c ? c.close >= c.open : false;
    if (config.outsideBarResolution === 'INTRADAY_DIRECTION') {
      if (isBullish) {
        return a.direction === 'LOW' ? -1 : 1;
      } else {
        return a.direction === 'HIGH' ? -1 : 1;
      }
    } else if (config.outsideBarResolution === 'LOW_FIRST') {
      return a.direction === 'LOW' ? -1 : 1;
    }
    return a.direction === 'HIGH' ? -1 : 1;
  });

  const successResult: CanonicalPivotSuccess = {
    success: true,
    pivots: confirmedPivots,
    atrSeries,
    configVersion: config.version,
    evaluatedCandleCount: rawCandles.length,
    closedCandleCount: candles.length
  };

  return successResult;
}

/**
 * Belirli bir kronolojik kesim noktasında (cutoffIndex) bilinen pivotları döndürür.
 * Simülasyon ve replay testleri için kullanılır.
 * 
 * KURAL: Bir pivotun onaylanma indeksi (confirmationIndex = pivotIndex + rightBars),
 * cutoffIndex'ten büyükse, o pivot henüz BİLİNEMEZ ve listeye dahil EDİLEMEZ.
 */
export function extractPivotsKnownAtCutoff(
  candles: Candle[],
  symbol: string,
  timeframe: Timeframe,
  cutoffIndex: number,
  userConfig?: Partial<CanonicalPivotConfig>
): CanonicalPivotResult {
  if (cutoffIndex < 0 || cutoffIndex >= candles.length) {
    return {
      success: false,
      errorCode: 'INVALID_PIVOT_INPUT',
      errorMessage: `Geçersiz cutoffIndex: ${cutoffIndex}. Seri boyutu: ${candles.length}.`,
      details: {
        requiredBars: 1,
        actualBars: candles.length,
        invalidIndex: cutoffIndex,
        reason: 'CUTOFF_INDEX_OUT_OF_BOUNDS'
      }
    };
  }

  // Yalnızca cutoffIndex'e kadar olan barlar verilir
  const visibleCandles = candles.slice(0, cutoffIndex + 1);
  return findCanonicalPivots(visibleCandles, symbol, timeframe, userConfig);
}

/**
 * CANONICAL DIŞ-ZARF (OUTER-ENVELOPE) GEOMETRİSİ MOTORU
 * FAZ 5 — Pure Deterministic Canonical Outer Envelope Engine
 * 
 * KRİTİK GÖREV VE PRENSİPLER:
 * 1. Faz 4'ün kanonik pivot çekirdeğini tüketir (findCanonicalPivots). İkinci bir pivot matematiği yazılmaz.
 * 2. Üretim kararını henüz yönetmez (test/gölge modunda çalışır).
 * 3. Ölçek tek config tablosundan belirlenir:
 *    - 15m, 1h, 4h: Doğrusal (Linear)
 *    - 1d, 1w: Logaritmik (Logarithmic)
 *    Çağıran taraflar bu ölçeği ezemez.
 * 4. Çizgi yalnız onaylı kanonik pivotlardan kurulur. Sentetik pivot, sahte çıpa/kenar,
 *    ATR fallback'i veya rastgele seçim kesinlikle yasaktır.
 * 5. İnşa ufku (construction horizon) ile tespit ufku (detection horizon) cerrahi olarak ayrılır:
 *    Çizginin mum-kesmeme doğrulaması yalnız inşa ufkuna kadar yapılır. Test edilen güncel veya
 *    olası-kırılım mumu doğrulamaya dahil edilmez (aksi halde gerçek bir kırılım kendi kendini geçersiz kılar).
 * 6. Mum-kesmeme toleransı açık, testli config değerleridir (gövde için 0.05%, fitil için 0.30%).
 *    Daha çok çizgi çıkarmak için gevşetilemez.
 * 7. Aday çizgilerden yalnız dizideki ilk N'inin seçilmesi kesinlikle yasaktır. Tüm aday çiftler
 *    taranır, geçerli çizgiler deterministik kalite sıralamasına tabi tutulur; hesaplama tavanı
 *    yalnızca sıralama sonrasında uygulanır.
 * 8. Sıfır any, sıfır mock, %100 determinizm.
 */

import {
  Timeframe,
  ScaleMode,
  OuterEnvelopeDirection,
  OuterEnvelopeLine,
  OuterEnvelopeConfig,
  OuterEnvelopeOptions,
  EnvelopeBreakoutType,
  CandleEnvelopeIntersection,
  EnvelopeLifecycleResult,
  OuterEnvelopeNoClipProof,
  OuterEnvelopeResult,
  OuterEnvelopeSuccess,
  OuterEnvelopeFailure,
  ConfirmedPivot,
  CanonicalCandle,
  getScaleModeForTimeframe,
} from './types';
import { findCanonicalPivots } from './canonical-pivot';

export const DEFAULT_OUTER_ENVELOPE_CONFIG: OuterEnvelopeConfig = {
  version: 'FAZ_5_V1.1',
  bodyTolerancePct: 0.0005, // 0.05%
  wickTolerancePct: 0.0030, // 0.30%
  touchTolerancePct: 0.0015, // 0.15% (çizgiye teğet kabul edilme mesafesi)
  minTouches: 3,
  qualityBonusTouches: 3,
  minBarsBetweenPivots: 2,
  maxBarsBetweenPivots: 500,
  minAnchorProminenceBars: 10,
  maxSlopeThreshold: 100000,
  requireExtremeAnchor: true,
};

/**
 * Bir çizginin belirli bir bar indeksindeki teorik fiyat seviyesini hesaplar.
 * Doğrusal ve Logaritmik ölçek matematiği katı formüllerle işletilir.
 */
export function calculateLinePriceAt(
  scale: ScaleMode,
  slope: number,
  intercept: number,
  candleIndex: number
): number {
  if (scale === 'LINEAR') {
    return slope * candleIndex + intercept;
  } else {
    // Logaritmik ölçek: ln(P) = slope * x + intercept => P = exp(slope * x + intercept)
    return Math.exp(slope * candleIndex + intercept);
  }
}

/**
 * Pivot nesnesinin kanonik kurallara uygunluğunu ve onaylı olduğunu doğrular.
 * Sentetik, sahte veya onaylanmamış pivotları anında eler.
 */
export function isAuthenticConfirmedPivot(pivot: unknown): pivot is ConfirmedPivot {
  if (!pivot || typeof pivot !== 'object') return false;
  const p = pivot as Record<string, unknown>;

  if (typeof p.id !== 'string' || !p.id.startsWith('piv-')) return false;
  if (typeof p.symbol !== 'string' || p.symbol.length === 0) return false;
  if (typeof p.timeframe !== 'string') return false;
  if (p.direction !== 'HIGH' && p.direction !== 'LOW') return false;
  if (typeof p.pivotTime !== 'number' || p.pivotTime <= 0) return false;
  if (typeof p.pivotIndex !== 'number' || p.pivotIndex < 0) return false;
  if (typeof p.confirmationTime !== 'number' || p.confirmationTime <= 0) return false;
  if (typeof p.confirmationIndex !== 'number' || p.confirmationIndex <= p.pivotIndex) return false;
  if (typeof p.price !== 'number' || p.price <= 0 || !Number.isFinite(p.price)) return false;
  if (typeof p.atrNormalizedAmplitude !== 'number' || !Number.isFinite(p.atrNormalizedAmplitude)) return false;
  if (typeof p.degree !== 'number' || ![1, 2, 3].includes(p.degree)) return false;
  if (typeof p.evidenceSource !== 'string' || !p.evidenceSource.startsWith('CANONICAL_FRACTAL_')) return false;

  return true;
}

/**
 * Belirli bir çıpa ve kenar pivotu arasında mum-kesmeme (No-Clip) kanıtını doğrular.
 * 
 * İNŞA UFKU VE TESPİT UFKU AYRIMI:
 * - İnşa ufku (construction horizon): startIndex (çıpa barı) ile endIndex (kenar pivotun onaylandığı bar veya belirtilen sınır).
 * - detectionHorizonExcludedIndex: Eğer belirtilmişse (örneğin güncel kırılım mumu), bu bar
 *   kesinlikle no-clip değerlendirmesinden hariç tutulur!
 */
export function verifyOuterEnvelopeNoClip(
  candles: readonly CanonicalCandle[],
  scale: ScaleMode,
  slope: number,
  intercept: number,
  direction: OuterEnvelopeDirection,
  startIndex: number,
  endIndex: number,
  config: OuterEnvelopeConfig,
  detectionHorizonExcludedIndex: number = -1
): OuterEnvelopeNoClipProof {
  let maxBodyPenetrationPct = 0;
  let maxWickPenetrationPct = 0;
  let evaluatedBarCount = 0;
  let violationCount = 0;

  const safeStart = Math.max(0, startIndex);
  const safeEnd = Math.min(candles.length - 1, endIndex);

  for (let i = safeStart; i <= safeEnd; i++) {
    // Tespit ufkundaki test/kırılım mumu inşa ufkuna dahil edilmez
    if (i === detectionHorizonExcludedIndex) {
      continue;
    }

    const candle = candles[i];
    const linePrice = calculateLinePriceAt(scale, slope, intercept, i);
    evaluatedBarCount++;

    if (direction === 'RESISTANCE') {
      // Direnç çizgisi tepelerin üstünde olmalıdır: Fiyat çizgiyi YUKARI yönde delmemelidir.
      const bodyTop = Math.max(candle.open, candle.close);
      const wickTop = candle.high;

      // Gövde ihlali kontrolü: bodyTop > linePrice * (1 + bodyTolerancePct)
      if (bodyTop > linePrice) {
        const bodyPenPct = (bodyTop - linePrice) / linePrice;
        if (bodyPenPct > maxBodyPenetrationPct) {
          maxBodyPenetrationPct = bodyPenPct;
        }
        if (bodyPenPct > config.bodyTolerancePct) {
          violationCount++;
        }
      }

      // Fitil ihlali kontrolü: wickTop > linePrice * (1 + wickTolerancePct)
      if (wickTop > linePrice) {
        const wickPenPct = (wickTop - linePrice) / linePrice;
        if (wickPenPct > maxWickPenetrationPct) {
          maxWickPenetrationPct = wickPenPct;
        }
        if (wickPenPct > config.wickTolerancePct) {
          violationCount++;
        }
      }
    } else {
      // Destek çizgisi diplerin altında olmalıdır: Fiyat çizgiyi AŞAĞI yönde delmemelidir.
      const bodyBottom = Math.min(candle.open, candle.close);
      const wickBottom = candle.low;

      // Gövde ihlali kontrolü: bodyBottom < linePrice * (1 - bodyTolerancePct)
      if (bodyBottom < linePrice) {
        const bodyPenPct = (linePrice - bodyBottom) / linePrice;
        if (bodyPenPct > maxBodyPenetrationPct) {
          maxBodyPenetrationPct = bodyPenPct;
        }
        if (bodyPenPct > config.bodyTolerancePct) {
          violationCount++;
        }
      }

      // Fitil ihlali kontrolü: wickBottom < linePrice * (1 - wickTolerancePct)
      if (wickBottom < linePrice) {
        const wickPenPct = (linePrice - wickBottom) / linePrice;
        if (wickPenPct > maxWickPenetrationPct) {
          maxWickPenetrationPct = wickPenPct;
        }
        if (wickPenPct > config.wickTolerancePct) {
          violationCount++;
        }
      }
    }
  }

  const isValid = violationCount === 0;

  return {
    isValid,
    maxBodyPenetrationPct,
    maxWickPenetrationPct,
    evaluatedBarCount,
    violationCount,
    constructionHorizonStartIndex: safeStart,
    constructionHorizonEndIndex: safeEnd,
    detectionHorizonExcludedIndex,
  };
}

/**
 * İki geçerli dış-zarf çizgisini deterministik kalite önceliğine göre karşılaştırır.
 * Sıralama basamakları (Hiçbir rastlantısallık veya ilk-N kestirmesi yoktur):
 * 1. Dokunuş adedi (touchCount >= 3 bonus alır, azalan)
 * 2. Bileşik yapısal derece (degree, azalan)
 * 3. Dokunuş kalite skoru (touchQualityScore, azalan)
 * 4. Çizginin inşa tazeliği (constructionEndTime, azalan)
 * 5. Dış teğet eğim yatıklığı:
 *    - Direnç için en yatık (maksimum eğim değeri)
 *    - Destek için en yatık (minimum eğim değeri)
 * 6. Kenar pivot indeksi (edgePivot.pivotIndex, azalan)
 * 7. Çizgi kimliği (id, alfabetik artan deterministik son tie-breaker)
 */
export function compareOuterEnvelopeLines(a: OuterEnvelopeLine, b: OuterEnvelopeLine): number {
  // 1. Dokunuş adedi azalan (3+ dokunuş öncelikli)
  if (b.touchCount !== a.touchCount) {
    return b.touchCount - a.touchCount;
  }

  // 2. Derece azalan
  if (b.degree !== a.degree) {
    return b.degree - a.degree;
  }

  // 3. Dokunuş kalite skoru azalan
  if (Math.abs(b.touchQualityScore - a.touchQualityScore) > 1e-6) {
    return b.touchQualityScore - a.touchQualityScore;
  }

  // 4. Tazelik azalan
  if (b.constructionEndTime !== a.constructionEndTime) {
    return b.constructionEndTime - a.constructionEndTime;
  }

  // Yön ayrıştırması (V8 TimSort anti-simetri kanunu):
  // Farklı yönlerdeki çizgiler (RESISTANCE vs SUPPORT) asla asimetrik eğim formülüne sokulamaz.
  if (a.direction !== b.direction) {
    return a.direction.localeCompare(b.direction);
  }

  // 5. Teğet eğim yatıklığı (Dirençte en yatık = en yüksek eğim; Destekte en yatık = en düşük eğim)
  if (a.direction === 'RESISTANCE') {
    if (Math.abs(b.slope - a.slope) > 1e-9) {
      return b.slope - a.slope;
    }
  } else {
    if (Math.abs(b.slope - a.slope) > 1e-9) {
      return a.slope - b.slope;
    }
  }

  // 6. Kenar pivot indeksi azalan
  if (b.edgePivot.pivotIndex !== a.edgePivot.pivotIndex) {
    return b.edgePivot.pivotIndex - a.edgePivot.pivotIndex;
  }

  // 7. Deterministik ID alfabetik artan
  return a.id.localeCompare(b.id);
}

/**
 * Çizgi için dokunuş yapan pivotları tespit eder ve dokunuş kalite skorunu hesaplar.
 */
function evaluateLineTouches(
  anchor: ConfirmedPivot,
  edge: ConfirmedPivot,
  allPivots: readonly ConfirmedPivot[],
  scale: ScaleMode,
  slope: number,
  intercept: number,
  horizonEndIndex: number,
  touchTolerancePct: number
): { touchCount: number; touchPivotIds: string[]; touchQualityScore: number; degree: number } {
  const touchPivotIds: string[] = [anchor.id, edge.id];
  let touchDistanceSumPct = 0;

  for (const p of allPivots) {
    if (p.id === anchor.id || p.id === edge.id) continue;
    if (p.direction !== anchor.direction) continue;
    if (p.pivotIndex < anchor.pivotIndex || p.pivotIndex > horizonEndIndex) continue;

    const linePrice = calculateLinePriceAt(scale, slope, intercept, p.pivotIndex);
    const distPct = Math.abs(p.price - linePrice) / linePrice;

    if (distPct <= touchTolerancePct) {
      touchPivotIds.push(p.id);
      touchDistanceSumPct += distPct;
    }
  }

  const touchCount = touchPivotIds.length;
  const avgTouchDistPct = touchCount > 2 ? touchDistanceSumPct / (touchCount - 2) : 0;

  // Kalite skoru bileşenleri:
  // - Temel dokunuş puanı (2 dokunuş = 50, 3 dokunuş = 80, 4+ dokunuş = 95)
  let touchBaseScore = 50;
  if (touchCount === 3) touchBaseScore = 80;
  else if (touchCount >= 4) touchBaseScore = 95;

  // - Hassasiyet puanı: Ortalama sapma ne kadar küçükse o kadar bonus
  const precisionBonus = Math.max(0, 10 * (1 - avgTouchDistPct / touchTolerancePct));

  // - Çıpa ve kenar derece katkısı: (anchor.degree + edge.degree) * 5 (maks 30)
  const degreeBonus = (anchor.degree + edge.degree) * 5;

  const touchQualityScore = Number((touchBaseScore + precisionBonus + degreeBonus).toFixed(4));

  // Bileşik derece hesaplama:
  let degree = Math.min(3, Math.round((anchor.degree + edge.degree) / 2));
  if (touchCount >= 3) {
    degree = Math.min(3, degree + 1);
  }

  return {
    touchCount,
    touchPivotIds,
    touchQualityScore,
    degree,
  };
}

/**
 * Verilen bir dış-zarf çizgisi (OuterEnvelopeLine) ve tekil bir mum (CanonicalCandle)
 * arasındaki kesişim, kırılım ve delme (breakout / pierce) durumunu deterministik olarak hesaplar.
 * 
 * Saf (pure) matematiksel fonksiyondur:
 * - Direnç çizgisi:
 *     - Mum gövdesi (open veya close) çizginin üstündeyse: isBodyBreakout = true, breakoutType = 'BODY_CONFIRMED_BREAKOUT'.
 *     - Sadece üst fitil (high) çizgiyi aşmış, gövde altında kalmışsa: isWickOnlyPierce = true, breakoutType = 'WICK_ONLY_PIERCE'.
 *     - Fitilin çizgiyi fiilen aşması: isWickCrossed = true (gövde kırsın ya da kırmasın).
 * - Destek çizgisi:
 *     - Mum gövdesi (open veya close) çizginin altındaysa: isBodyBreakout = true, breakoutType = 'BODY_CONFIRMED_BREAKOUT'.
 *     - Sadece alt fitil (low) çizgiyi delmiş, gövde üstünde kalmışsa: isWickOnlyPierce = true, breakoutType = 'WICK_ONLY_PIERCE'.
 *     - Fitilin çizgiyi fiilen aşması: isWickCrossed = true (gövde kırsın ya da kırmasın).
 * - isWickPierce alanı geriye dönük tam uyumluluk amacıyla isWickOnlyPierce ile eşdeğerdir.
 * - Delme yüzdesi (penetrationPct): İhlal/delme derinliğinin çizgi fiyatına oranı.
 */
export function evaluateCandleEnvelopeIntersection(
  line: OuterEnvelopeLine,
  candle: CanonicalCandle,
  candleIndex: number
): CandleEnvelopeIntersection {
  const linePrice = calculateLinePriceAt(line.scale, line.slope, line.intercept, candleIndex);
  const bodyTop = Math.max(candle.open, candle.close);
  const bodyBottom = Math.min(candle.open, candle.close);
  const wickTop = candle.high;
  const wickBottom = candle.low;

  let isBodyBreakout = false;
  let isWickCrossed = false;
  let isWickOnlyPierce = false;
  let breakoutType: EnvelopeBreakoutType = 'NONE';
  let breakoutDirection: 'UPWARD' | 'DOWNWARD' | 'NONE' = 'NONE';
  let penetrationPct = 0;

  if (line.direction === 'RESISTANCE') {
    // Direnç çizgisi yukarı yönlü kırılım/delme kontrolü
    if (wickTop > linePrice) {
      isWickCrossed = true;
    }
    if (bodyTop > linePrice) {
      isBodyBreakout = true;
      breakoutType = 'BODY_CONFIRMED_BREAKOUT';
      breakoutDirection = 'UPWARD';
      penetrationPct = (bodyTop - linePrice) / linePrice;
    } else if (isWickCrossed) {
      isWickOnlyPierce = true;
      breakoutType = 'WICK_ONLY_PIERCE';
      breakoutDirection = 'UPWARD';
      penetrationPct = (wickTop - linePrice) / linePrice;
    }
  } else {
    // Destek çizgisi aşağı yönlü kırılım/delme kontrolü
    if (wickBottom < linePrice) {
      isWickCrossed = true;
    }
    if (bodyBottom < linePrice) {
      isBodyBreakout = true;
      breakoutType = 'BODY_CONFIRMED_BREAKOUT';
      breakoutDirection = 'DOWNWARD';
      penetrationPct = (linePrice - bodyBottom) / linePrice;
    } else if (isWickCrossed) {
      isWickOnlyPierce = true;
      breakoutType = 'WICK_ONLY_PIERCE';
      breakoutDirection = 'DOWNWARD';
      penetrationPct = (linePrice - wickBottom) / linePrice;
    }
  }

  return {
    lineId: line.id,
    candleIndex,
    candleTime: candle.time,
    linePriceAtCandle: linePrice,
    isBodyBreakout,
    isWickCrossed,
    isWickOnlyPierce,
    isWickPierce: isWickOnlyPierce, // geriye dönük uyumluluk
    breakoutType,
    breakoutDirection,
    penetrationPct: Number(penetrationPct.toFixed(6)),
  };
}

/**
 * CANONICAL DIŞ-ZARF YAŞAM DÖNGÜSÜ TARAMA MOTORU
 * 
 * Verilen bir dış-zarf çizgisinin inşa ufkundan sonraki (constructionEndIndex + 1)
 * veya belirtilen başlangıç barından itibaren güncel bara kadar kırılıp kırılmadığını
 * ve ilk kırılım anını deterministik olarak analiz eder.
 * 
 * Faz 6 SMC Kırılım & Likidite Sweep motoru bu fonksiyonu doğrudan tüketir.
 */
export function scanEnvelopeBreakoutLifecycle(
  line: OuterEnvelopeLine,
  candles: readonly CanonicalCandle[],
  startBarIndex?: number
): EnvelopeLifecycleResult {
  const startIndex = Math.max(
    0,
    startBarIndex !== undefined ? startBarIndex : line.constructionEndIndex + 1
  );

  let firstBreakoutIndex: number | null = null;
  let firstBreakoutTime: number | null = null;
  let firstBreakoutType: EnvelopeBreakoutType = 'NONE';
  let lastIntersection: CandleEnvelopeIntersection | null = null;
  const breakoutIntersections: CandleEnvelopeIntersection[] = [];

  for (let i = startIndex; i < candles.length; i++) {
    const candle = candles[i];
    const intersection = evaluateCandleEnvelopeIntersection(line, candle, i);

    if (intersection.isBodyBreakout || intersection.isWickOnlyPierce) {
      breakoutIntersections.push(intersection);

      if (firstBreakoutIndex === null) {
        firstBreakoutIndex = i;
        firstBreakoutTime = candle.time;
        firstBreakoutType = intersection.breakoutType;
      }
    }
    lastIntersection = intersection;
  }

  const isBroken = firstBreakoutIndex !== null;

  return {
    isBroken,
    firstBreakoutIndex,
    firstBreakoutTime,
    firstBreakoutType,
    lastIntersection,
    breakoutIntersections,
  };
}

/**
 * CANONICAL DIŞ-ZARF ARAMA VE KURULUM MOTORU
 * 
 * Verilen mum serisi ve zaman dilimi için dış-zarf teğet çizgilerini eksiksiz tespit eder.
 */
export function findCanonicalOuterEnvelopes(params: {
  symbol: string;
  timeframe: Timeframe;
  candles: readonly CanonicalCandle[];
  pivots?: readonly ConfirmedPivot[];
  config?: Partial<OuterEnvelopeConfig>;
  detectionHorizonExcludedIndex?: number;
  direction?: OuterEnvelopeDirection;
  options?: OuterEnvelopeOptions;
}): OuterEnvelopeResult {
  const { symbol, timeframe, candles, options } = params;
  const resolvedProminence = params.config?.minAnchorProminenceBars !== undefined
    ? params.config.minAnchorProminenceBars
    : (params.config?.anchorMinProminenceBars !== undefined
      ? params.config.anchorMinProminenceBars
      : DEFAULT_OUTER_ENVELOPE_CONFIG.minAnchorProminenceBars);

  const config: OuterEnvelopeConfig = {
    ...DEFAULT_OUTER_ENVELOPE_CONFIG,
    ...(params.config || {}),
    minAnchorProminenceBars: resolvedProminence,
    requireExtremeAnchor: params.config?.requireExtremeAnchor !== undefined
      ? params.config.requireExtremeAnchor
      : (DEFAULT_OUTER_ENVELOPE_CONFIG.requireExtremeAnchor ?? true),
  };

  // 1. Ölçek Modu Zorlaması: Zaman dilimi eşlemesi tek config tablosundan alınır; ezilemez.
  const scale = getScaleModeForTimeframe(timeframe);

  // 2. Bar sayısı ve nedensel dilimleme kontrolü (Causal replay guard)
  let effectiveCandles = candles;
  if (options?.asOfBarIndex !== undefined) {
    const asOf = Math.floor(options.asOfBarIndex);
    if (asOf < 0) {
      return {
        success: false,
        errorCode: 'INVALID_INPUT',
        errorMessage: `asOfBarIndex negatif olamaz: ${asOf}`,
        details: {
          symbol,
          timeframe,
          actualPivots: 0,
          reason: 'NEGATIVE_AS_OF_BAR_INDEX',
        },
      };
    }
    // Asla gelecekteki barlar doğrulamaya sızamaz: [0, asOf] aralığı
    effectiveCandles = candles.slice(0, Math.min(candles.length, asOf + 1));
  }

  if (!effectiveCandles || effectiveCandles.length < 10) {
    return {
      success: false,
      errorCode: 'INSUFFICIENT_BARS',
      errorMessage: `Dış-zarf geometrisi için en az 10 bar gereklidir. Mevcut bar: ${effectiveCandles?.length || 0}`,
      details: {
        symbol,
        timeframe,
        actualPivots: 0,
        reason: 'INSUFFICIENT_CANDLE_COUNT',
      },
    };
  }

  // 3. Kanonik Pivotları Çek veya Doğrula
  let confirmedPivots: readonly ConfirmedPivot[];
  if (params.pivots) {
    // Çağıran tarafın verdiği pivotları doğrula: Sentetik pivot kesinlikle yasaktır!
    for (const p of params.pivots) {
      if (!isAuthenticConfirmedPivot(p)) {
        const pivotIdStr = (typeof p === 'object' && p !== null && 'id' in p && typeof (p as { id: unknown }).id === 'string')
          ? (p as { id: string }).id
          : 'UNKNOWN';
        return {
          success: false,
          errorCode: 'INVALID_INPUT',
          errorMessage: `Sahte veya onaysız pivot tespit edildi. Çizgi yalnız onaylı kanonik pivotlardan kurulabilir. Pivot ID: ${pivotIdStr}`,
          details: {
            symbol,
            timeframe,
            actualPivots: params.pivots.length,
            reason: 'SYNTHETIC_OR_UNCONFIRMED_PIVOT_REJECTED',
          },
        };
      }
    }
    // options.asOfBarIndex varsa yalnızca o ana kadar onaylanmış pivotlar seçilir
    if (options?.asOfBarIndex !== undefined) {
      confirmedPivots = params.pivots.filter(p => p.confirmationIndex <= options.asOfBarIndex!);
    } else {
      confirmedPivots = params.pivots;
    }
  } else {
    // Faz 4 kanonik pivot motorunu doğrudan tüket (effectiveCandles, symbol, timeframe)
    const pivotResult = findCanonicalPivots(effectiveCandles, symbol, timeframe);
    if (pivotResult.success === false) {
      const fail = pivotResult;
      return {
        success: false,
        errorCode: 'NO_CONFIRMED_PIVOTS',
        errorMessage: `Kanonik pivot motoru pivot üretemedi: ${fail.errorMessage}`,
        details: {
          symbol,
          timeframe,
          actualPivots: 0,
          reason: fail.errorCode,
        },
      };
    }
    if (options?.asOfBarIndex !== undefined) {
      confirmedPivots = pivotResult.pivots.filter(p => p.confirmationIndex <= options.asOfBarIndex!);
    } else {
      confirmedPivots = pivotResult.pivots;
    }
  }

  if (confirmedPivots.length < 2) {
    return {
      success: false,
      errorCode: 'NO_CONFIRMED_PIVOTS',
      errorMessage: `En az 2 onaylı pivot gereklidir. Bulunan pivot adedi: ${confirmedPivots.length}`,
      details: {
        symbol,
        timeframe,
        actualPivots: confirmedPivots.length,
        reason: 'INSUFFICIENT_CONFIRMED_PIVOTS',
      },
    };
  }

  // 4. Yön Filtresi: RESISTANCE, SUPPORT veya Her İkisi
  const directionsToEvaluate: OuterEnvelopeDirection[] = params.direction
    ? [params.direction]
    : ['RESISTANCE', 'SUPPORT'];

  const candidateLines: OuterEnvelopeLine[] = [];
  let totalCandidatePairs = 0;

  for (const dir of directionsToEvaluate) {
    const targetPivotDirection = dir === 'RESISTANCE' ? 'HIGH' : 'LOW';
    const directionPivots = confirmedPivots.filter(p => p.direction === targetPivotDirection);

    if (directionPivots.length < 2) continue;

    // Tüm Çıpa (Anchor) - Kenar (Edge) çiftlerini incele (İLK-N KESTİRMESİ YASAKTIR)
    for (let aIdx = 0; aIdx < directionPivots.length - 1; aIdx++) {
      const anchor = directionPivots[aIdx];

      // ÇIPA (ANCHOR) BELİRGİNLİK KONTROLÜ (minAnchorProminenceBars):
      // Çıpanın solundaki pencere boyunca kendisinden daha uç fiyat olamaz.
      const prominenceLookback = config.minAnchorProminenceBars;
      const leftStart = Math.max(0, anchor.pivotIndex - prominenceLookback);
      let isProminentAnchor = true;

      if (dir === 'RESISTANCE') {
        for (let b = leftStart; b < anchor.pivotIndex; b++) {
          if (effectiveCandles[b].high > anchor.price * (1 + config.wickTolerancePct)) {
            isProminentAnchor = false;
            break;
          }
        }
      } else {
        for (let b = leftStart; b < anchor.pivotIndex; b++) {
          if (effectiveCandles[b].low < anchor.price * (1 - config.wickTolerancePct)) {
            isProminentAnchor = false;
            break;
          }
        }
      }

      if (!isProminentAnchor) {
        continue;
      }

      for (let eIdx = aIdx + 1; eIdx < directionPivots.length; eIdx++) {
        const edge = directionPivots[eIdx];
        totalCandidatePairs++;

        const barDistance = edge.pivotIndex - anchor.pivotIndex;
        if (barDistance < config.minBarsBetweenPivots || barDistance > config.maxBarsBetweenPivots) {
          continue;
        }

        // Fiyat değerleri
        const y1 = anchor.price;
        const y2 = edge.price;
        const x1 = anchor.pivotIndex;
        const x2 = edge.pivotIndex;

        let slope: number;
        let intercept: number;

        if (scale === 'LINEAR') {
          slope = (y2 - y1) / (x2 - x1);
          intercept = y1 - slope * x1;
        } else {
          // Logaritmik: Y = ln(P)
          if (y1 <= 0 || y2 <= 0) continue;
          const logY1 = Math.log(y1);
          const logY2 = Math.log(y2);
          slope = (logY2 - logY1) / (x2 - x1);
          intercept = logY1 - slope * x1;
        }

        // Logaritmik / Doğrusal Eğim Matematiksel Güvenlik Kontrolleri
        if (!Number.isFinite(slope) || !Number.isFinite(intercept)) {
          continue;
        }
        if (Math.abs(slope) > config.maxSlopeThreshold) {
          continue;
        }
        if (options?.maxSlopeAngleRad !== undefined && options.maxSlopeAngleRad > 0) {
          if (Math.abs(Math.atan(slope)) > options.maxSlopeAngleRad) {
            continue;
          }
        }

        // SMC Prensibi: Çıpa sonrasındaki hiçbir mum çıpayı aşamaz.
        // requireExtremeAnchor konfigüre edilebilir (varsayılan: true).
        if (config.requireExtremeAnchor !== false) {
          let anchorExceeded = false;
          const checkHorizonEnd = Math.min(
            effectiveCandles.length - 1,
            params.detectionHorizonExcludedIndex !== undefined && params.detectionHorizonExcludedIndex >= 0
              ? params.detectionHorizonExcludedIndex - 1
              : edge.confirmationIndex
          );

          if (dir === 'RESISTANCE') {
            for (let b = anchor.pivotIndex + 1; b <= checkHorizonEnd; b++) {
              if (effectiveCandles[b].high > anchor.price * (1 + config.wickTolerancePct)) {
                anchorExceeded = true;
                break;
              }
            }
          } else {
            for (let b = anchor.pivotIndex + 1; b <= checkHorizonEnd; b++) {
              if (effectiveCandles[b].low < anchor.price * (1 - config.wickTolerancePct)) {
                anchorExceeded = true;
                break;
              }
            }
          }

          if (anchorExceeded) {
            continue;
          }
        }

        // İnşa Ufku Bitiş İndeksi: Kenar pivotun onaylandığı bar
        const constructionEndIndex = Math.min(effectiveCandles.length - 1, edge.confirmationIndex);
        const constructionEndTime = effectiveCandles[constructionEndIndex].time;

        // No-Clip doğrulaması (İnşa ufku boyunca; tespit ufku hariç tutulur)
        const noClipProof = verifyOuterEnvelopeNoClip(
          effectiveCandles,
          scale,
          slope,
          intercept,
          dir,
          anchor.pivotIndex,
          constructionEndIndex,
          config,
          params.detectionHorizonExcludedIndex
        );

        if (!noClipProof.isValid) {
          continue;
        }

        // Dokunuş analizi ve kalite derecelendirmesi
        const touchEval = evaluateLineTouches(
          anchor,
          edge,
          confirmedPivots,
          scale,
          slope,
          intercept,
          constructionEndIndex,
          config.touchTolerancePct
        );

        if (touchEval.touchCount < (config.minTouches ?? 3)) {
          continue;
        }

        const lineId = `oel-${symbol}-${timeframe}-${dir}-${anchor.id}-${edge.id}`;

        candidateLines.push({
          id: lineId,
          symbol,
          timeframe,
          direction: dir,
          anchorPivotId: anchor.id,
          edgePivotId: edge.id,
          scale,
          slope,
          intercept,
          anchorPivot: anchor,
          edgePivot: edge,
          constructionEndIndex,
          constructionEndTime,
          degree: touchEval.degree,
          touchCount: touchEval.touchCount,
          touchPivotIds: touchEval.touchPivotIds,
          touchQualityScore: touchEval.touchQualityScore,
          noClipProof,
          configVersion: config.version,
        });
      }
    }
  }

  if (candidateLines.length === 0) {
    return {
      success: false,
      errorCode: 'NO_VALID_LINES_FOUND',
      errorMessage: `Kriterleri ve mum-kesmeme kurallarını karşılayan hiçbir geçerli dış-zarf çizgisi bulunamadı. Değerlendirilen çift: ${totalCandidatePairs}`,
      details: {
        symbol,
        timeframe,
        actualPivots: confirmedPivots.length,
        reason: 'ALL_CANDIDATE_PAIRS_FAILED_NOCLIP_OR_ANCHOR_RULES',
      },
    };
  }

  // 5. Deterministik Sıralama (Hiçbir rastlantısallık veya ilk-N kestirmesi olmaksızın)
  candidateLines.sort(compareOuterEnvelopeLines);

  return {
    success: true,
    lines: candidateLines,
    scale,
    timeframe,
    symbol,
    totalCandidatePairs,
    validLineCount: candidateLines.length,
    configVersion: config.version,
  };
}

export const findOuterEnvelopes = findCanonicalOuterEnvelopes;

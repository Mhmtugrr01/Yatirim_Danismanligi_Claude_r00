import { Candle } from './types';

/**
 * FAZ 2 — DETERMINİSTİK MUM DOĞRULAMA VE KAPANMIŞ BAR MOTORU
 * Her bar kesin olarak denetlenir:
 * 1. Fiyatlar > 0, hacim >= 0, sonlu sayılar.
 * 2. high >= max(open, close), low <= min(open, close), high >= low.
 * 3. Zaman damgaları kesin artan (strict monotonic ascending), tekrar yok.
 * 4. Geçersiz bar sessizce normalize edilmez; tipli INVALID_CANDLE ile reddedilir.
 * 5. Kapanmamış (açık) son bar filtrelenir; yalnız kapanmış barlar karar verisine girer.
 */

export type CandleValidationErrorType = 
  | 'INVALID_CANDLE'
  | 'DATA_UNAVAILABLE'
  | 'DATA_INSUFFICIENT_HISTORY'
  | 'TIMEFRAME_MISMATCH';

export class CandleValidationError extends Error {
  public readonly errorType: CandleValidationErrorType;
  public readonly details?: string;

  constructor(errorType: CandleValidationErrorType, message: string, details?: string) {
    super(message);
    this.name = 'CandleValidationError';
    this.errorType = errorType;
    this.details = details;
  }
}

export function validateSingleCandle(c: Candle, prevTime?: number): { valid: boolean; error?: CandleValidationErrorType; message?: string } {
  if (!c || typeof c !== 'object') {
    return { valid: false, error: 'INVALID_CANDLE', message: 'Mum nesnesi tanımsız veya geçersiz' };
  }

  // Sonlu sayı denetimi
  if (!Number.isFinite(c.time) || !Number.isFinite(c.open) || !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) || !Number.isFinite(c.close) || !Number.isFinite(c.volume)) {
    return { valid: false, error: 'INVALID_CANDLE', message: `Mum alanları sonlu sayı değil (time=${c.time}, o=${c.open}, h=${c.high}, l=${c.low}, c=${c.close}, v=${c.volume})` };
  }

  // Fiyatlar > 0, Hacim >= 0
  if (c.open <= 0 || c.high <= 0 || c.low <= 0 || c.close <= 0) {
    return { valid: false, error: 'INVALID_CANDLE', message: `Mum fiyatları sıfır veya negatif olamaz (o=${c.open}, h=${c.high}, l=${c.low}, c=${c.close})` };
  }

  if (c.volume < 0) {
    return { valid: false, error: 'INVALID_CANDLE', message: `Hacim negatif olamaz (v=${c.volume})` };
  }

  // high >= low
  if (c.high < c.low) {
    return { valid: false, error: 'INVALID_CANDLE', message: `High (${c.high}) < Low (${c.low}) geometrik imkânsızlık` };
  }

  // high >= max(open, close), low <= min(open, close)
  const maxBody = Math.max(c.open, c.close);
  const minBody = Math.min(c.open, c.close);

  if (c.high < maxBody) {
    return { valid: false, error: 'INVALID_CANDLE', message: `High (${c.high}) < max(open, close) (${maxBody})` };
  }

  if (c.low > minBody) {
    return { valid: false, error: 'INVALID_CANDLE', message: `Low (${c.low}) > min(open, close) (${minBody})` };
  }

  // Zaman damgaları kesin artan
  if (prevTime !== undefined && c.time <= prevTime) {
    return { valid: false, error: 'INVALID_CANDLE', message: `Zaman damgası kronolojik artan sırada değil veya mükerrer (${c.time} <= ${prevTime})` };
  }

  return { valid: true };
}

export function validateCandleSeries(candles: Candle[]): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0) {
    throw new CandleValidationError('DATA_UNAVAILABLE', 'Mum serisi boş veya geçersiz dizi.');
  }

  let prevTime: number | undefined = undefined;
  for (let i = 0; i < candles.length; i++) {
    const res = validateSingleCandle(candles[i], prevTime);
    if (!res.valid) {
      throw new CandleValidationError(
        res.error || 'INVALID_CANDLE',
        `Geçersiz mum tespit edildi (Bar ${i}): ${res.message}`,
        res.message
      );
    }
    prevTime = candles[i].time;
  }

  return candles;
}

export const TIMEFRAME_DURATIONS_MS: Record<string, number> = {
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '4h': 4 * 3600 * 1000,
  '1d': 24 * 3600 * 1000,
  '1w': 7 * 24 * 3600 * 1000
};

/**
 * Açık / henüz kapanmamış son mumu filtreler.
 * Kapanış zamanı şimdiki zamandan sonraysa o bar karar verisine ALINMAZ.
 */
export function filterOnlyClosedCandles(candles: Candle[], timeframe: string, nowMs: number = Date.now()): Candle[] {
  if (!candles || candles.length === 0) return [];
  const duration = TIMEFRAME_DURATIONS_MS[timeframe] || 60 * 60 * 1000;

  return candles.filter(c => {
    const estimatedCloseTime = c.time + duration;
    return estimatedCloseTime <= nowMs;
  });
}

/**
 * 1H mumlarından 4H mumlarını birleştirir.
 * Seans sınırları ve 4'lü tam bloklar aranır.
 * Eksik saatli (< 4 bar) veya henüz tamamlanmamış grup ASLA kapalı sayılmaz.
 */
export function aggregate1Hto4H(h1Candles: Candle[], nowMs: number = Date.now()): Candle[] {
  if (!h1Candles || h1Candles.length < 4) return [];

  const closedH1 = filterOnlyClosedCandles(h1Candles, '1h', nowMs);
  const aggregated: Candle[] = [];
  
  // UTC saatine göre 4H blokları: 00:00, 04:00, 08:00, 12:00, 16:00, 20:00
  let currentGroup: Candle[] = [];
  let currentBlockStart = -1;

  for (const c of closedH1) {
    const d = new Date(c.time);
    const hour = d.getUTCHours();
    const blockStartHour = Math.floor(hour / 4) * 4;
    
    d.setUTCHours(blockStartHour, 0, 0, 0);
    const blockStartTime = d.getTime();

    if (currentBlockStart === -1) {
      currentBlockStart = blockStartTime;
      currentGroup = [c];
    } else if (currentBlockStart === blockStartTime) {
      currentGroup.push(c);
    } else {
      // Önceki blok bitti: Tam 4 bar içeriyorsa ve blok tamamlandıysa ekle
      if (currentGroup.length === 4 && (currentBlockStart + 4 * 3600 * 1000 <= nowMs)) {
        aggregated.push({
          time: currentBlockStart,
          open: currentGroup[0].open,
          high: Math.max(...currentGroup.map(g => g.high)),
          low: Math.min(...currentGroup.map(g => g.low)),
          close: currentGroup[currentGroup.length - 1].close,
          volume: currentGroup.reduce((sum, g) => sum + g.volume, 0)
        });
      }
      currentBlockStart = blockStartTime;
      currentGroup = [c];
    }
  }

  // Son blok kontrolü: Eksik saat kapalı sayılmaz!
  if (currentGroup.length === 4 && (currentBlockStart + 4 * 3600 * 1000 <= nowMs)) {
    aggregated.push({
      time: currentBlockStart,
      open: currentGroup[0].open,
      high: Math.max(...currentGroup.map(g => g.high)),
      low: Math.min(...currentGroup.map(g => g.low)),
      close: currentGroup[currentGroup.length - 1].close,
      volume: currentGroup.reduce((sum, g) => sum + g.volume, 0)
    });
  }

  return aggregated;
}

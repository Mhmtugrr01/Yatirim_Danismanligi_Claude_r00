import { Candle } from '../server/types';
import crypto from 'crypto';

/**
 * OLYMPUS FAZ 1 — TEST MUMU VERİ SINIFLANDIRMA SÖZLEŞMESİ
 * Üç kesin kategori:
 * 1. CONSTRUCTED_MATH_ONLY: Matematiksel formüllerle üretilmiş deterministik birim test verisi.
 * 2. REAL_HISTORICAL_VERIFIED: Kaynağı, borsası, sembolü, tarih penceresi ve SHA256 checksum'ı dondurulmuş gerçek veri.
 * 3. LIVE_REAL_FEED: Canlı borsa API'sinden anlık çekilen veri (testin geçmesi için zorunlu olamaz).
 * 
 * KURAL: Hiçbir test, matematiksel/sentetik veriyi gerçek veya doğrulanmış tarihsel veri olarak etiketleyemez.
 */
export type CandleDataSourceCategory = 
  | 'CONSTRUCTED_MATH_ONLY'
  | 'REAL_HISTORICAL_VERIFIED'
  | 'LIVE_REAL_FEED';

export interface ClassifiedCandleSeries {
  category: CandleDataSourceCategory;
  symbol: string;
  timeframe: string;
  sourceExchange?: string;
  dateRange?: { start: string; end: string };
  checksum?: string;
  description: string;
  candles: Candle[];
}

export function computeCandlesChecksum(candles: Candle[]): string {
  const hash = crypto.createHash('sha256');
  for (const c of candles) {
    hash.update(`${c.time}:${c.open}:${c.high}:${c.low}:${c.close}:${c.volume}`);
  }
  return hash.digest('hex');
}

export function createConstructedMathCandles(
  symbol: string,
  timeframe: string,
  count: number,
  basePrice: number,
  generator: (index: number, prevClose: number) => { open: number; high: number; low: number; close: number; volume: number },
  description: string
): ClassifiedCandleSeries {
  const candles: Candle[] = [];
  let prevClose = basePrice;
  const baseTime = 1700000000000;
  const stepMs = timeframe === '15m' ? 15 * 60 * 1000 : timeframe === '1h' ? 3600 * 1000 : timeframe === '4h' ? 4 * 3600 * 1000 : 24 * 3600 * 1000;

  for (let i = 0; i < count; i++) {
    const ohlcv = generator(i, prevClose);
    candles.push({
      time: baseTime + i * stepMs,
      open: ohlcv.open,
      high: ohlcv.high,
      low: ohlcv.low,
      close: ohlcv.close,
      volume: ohlcv.volume
    });
    prevClose = ohlcv.close;
  }

  return {
    category: 'CONSTRUCTED_MATH_ONLY',
    symbol,
    timeframe,
    description,
    checksum: computeCandlesChecksum(candles),
    candles
  };
}

export function verifyClassifiedCandles(series: ClassifiedCandleSeries): { valid: boolean; error?: string } {
  if (series.category === 'REAL_HISTORICAL_VERIFIED') {
    if (!series.sourceExchange || !series.dateRange || !series.checksum) {
      return { valid: false, error: 'REAL_HISTORICAL_VERIFIED verisi sourceExchange, dateRange ve checksum içermek zorundadır.' };
    }
    const actualChecksum = computeCandlesChecksum(series.candles);
    if (actualChecksum !== series.checksum) {
      return { valid: false, error: `Checksum uyuşmazlığı! Beklenen: ${series.checksum}, Gerçek: ${actualChecksum}` };
    }
  }

  for (let i = 0; i < series.candles.length; i++) {
    const c = series.candles[i];
    if (c.open <= 0 || c.high <= 0 || c.low <= 0 || c.close <= 0 || c.volume < 0) {
      return { valid: false, error: `Bar ${i} negatif veya geçersiz fiyat içeriyor.` };
    }
    if (c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)) {
      return { valid: false, error: `Bar ${i} high/low tutarsızlığı: high=${c.high}, low=${c.low}, open=${c.open}, close=${c.close}` };
    }
    if (i > 0 && c.time <= series.candles[i - 1].time) {
      return { valid: false, error: `Bar ${i} zaman damgası kronolojik artan sırada değil: ${c.time} <= ${series.candles[i - 1].time}` };
    }
  }

  return { valid: true };
}

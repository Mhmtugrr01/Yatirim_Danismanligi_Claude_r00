import { Candle } from './types';

export interface DataQualityCheckResult {
  passed: boolean;
  rejectedReason?: string;
  anomalyType?: 'PRICE_SPIKE' | 'FROZEN_STALE_PRICE' | 'NEGATIVE_ZERO_PRICE_VOLUME' | 'INSUFFICIENT_HISTORY' | 'TIMESTAMP_DISORDER';
  details?: {
    anomalyBarIndex?: number;
    anomalyTime?: string;
    spikeRatio?: number;
    staleBarCount?: number;
  };
}

/**
 * Validates OHLCV candle arrays before feeding into Quant & Backtest Engines (Section 3)
 * Rejects price spikes, frozen API feeds, zero/negative prices, and corrupt timestamps.
 */
export function validateCandleQuality(
  candles: Candle[], 
  asset?: { symbol: string; name?: string; assetType?: string }
): DataQualityCheckResult {
  if (!candles || candles.length < 20) {
    return {
      passed: false,
      anomalyType: 'INSUFFICIENT_HISTORY',
      rejectedReason: `Yetersiz mum sayısı (${candles?.length || 0} < 20). Güvenilir SMC analizi için minimum 20 mum zorunludur.`
    };
  }

  let consecutiveIdenticalCloses = 1;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];

    // 1. Sıfır veya Negatif Fiyat/Hacim Kontrolü
    if (c.open <= 0 || c.high <= 0 || c.low <= 0 || c.close <= 0 || c.volume < 0) {
      return {
        passed: false,
        anomalyType: 'NEGATIVE_ZERO_PRICE_VOLUME',
        rejectedReason: `Bar #${i} (${new Date(c.time).toISOString()}) geçersiz sıfır/negatif fiyat veya negatif hacim içeriyor: O=${c.open}, H=${c.high}, L=${c.low}, C=${c.close}, V=${c.volume}`,
        details: { anomalyBarIndex: i, anomalyTime: new Date(c.time).toISOString() }
      };
    }

    // High/Low mantık kontrolü
    if (c.low > c.high || c.open > c.high || c.close > c.high || c.open < c.low || c.close < c.low) {
      return {
        passed: false,
        anomalyType: 'PRICE_SPIKE',
        rejectedReason: `Bar #${i} OHLC mantık hatası: Low (${c.low}) > High (${c.high}) veya Open/Close sınır dışında.`,
        details: { anomalyBarIndex: i, anomalyTime: new Date(c.time).toISOString() }
      };
    }

    // 2. Zaman Sıralaması (Kronolojik Bütünlük)
    if (i > 0) {
      const prev = candles[i - 1];
      if (c.time <= prev.time) {
        return {
          passed: false,
          anomalyType: 'TIMESTAMP_DISORDER',
          rejectedReason: `Zaman damgası sıra bozukluğu: Bar #${i} zamanı (${c.time}) önceki bar zamanından (${prev.time}) küçük/eşit.`,
          details: { anomalyBarIndex: i, anomalyTime: new Date(c.time).toISOString() }
        };
      }

      // 3. Fiyat Sıçraması / Veri Bozulması (Örn. tek bir barda %80+ oransız sıçrama - Flash crash / veri glitch)
      const prevClose = prev.close;
      const spikeRatio = Math.abs(c.close - prevClose) / prevClose;
      
      // Kriptoda %100, Hisse senetlerinde %50 tek bar sıçraması anormal glitch kabul edilir (eğer gap sonrası hemen dönüyorsa)
      const maxAllowedSpike = asset?.assetType === 'crypto' ? 1.0 : 0.50;
      if (spikeRatio > maxAllowedSpike) {
        // Kontrol: Eğer bu tek barlık anormallikse (i+1 barı tekrar normale dönüyorsa = bad tick)
        if (i < candles.length - 1) {
          const nextClose = candles[i + 1].close;
          const revertRatio = Math.abs(nextClose - prevClose) / prevClose;
          if (revertRatio < 0.15) {
            return {
              passed: false,
              anomalyType: 'PRICE_SPIKE',
              rejectedReason: `Bar #${i} (${new Date(c.time).toISOString()}) tek barlık yapay veri sıçraması (Bad Tick Glitch) tespit edildi: Önceki=${prevClose}, Bu=${c.close} (+%${(spikeRatio * 100).toFixed(1)}), Sonraki=${nextClose}`,
              details: { anomalyBarIndex: i, anomalyTime: new Date(c.time).toISOString(), spikeRatio }
            };
          }
        }
      }

      // 4. Donmuş / Bayat Veri Kontrolü (Aynı kapanış fiyatının 10 bar boyunca birebir aynı kalması)
      if (Math.abs(c.close - prevClose) < 1e-8 && Math.abs(c.high - c.low) < 1e-8) {
        consecutiveIdenticalCloses++;
        if (consecutiveIdenticalCloses >= 10) {
          return {
            passed: false,
            anomalyType: 'FROZEN_STALE_PRICE',
            rejectedReason: `Donmuş/Bayat API Verisi: ${asset?.symbol || 'Varlık'} için ardışık ${consecutiveIdenticalCloses} bar boyunca fiyat hiç değişmedi (${c.close}). API feed arızası.`,
            details: { anomalyBarIndex: i, anomalyTime: new Date(c.time).toISOString(), staleBarCount: consecutiveIdenticalCloses }
          };
        }
      } else {
        consecutiveIdenticalCloses = 1;
      }
    }
  }

  return { passed: true };
}

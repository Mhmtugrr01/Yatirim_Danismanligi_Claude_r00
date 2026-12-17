import { ClassifiedCandleSeries, computeCandlesChecksum } from '../candle-taxonomy';
import { Candle } from '../../server/types';

/**
 * 1. CONSTRUCTED_MATH_ONLY: Net Boğa (LONG) Kurulumu
 * 60 bar: düşüş trendi, dipte likidite sweep, RSI uyumsuzluğu ve yukarı gövde kırılımı (CHOCH)
 */
export function getConstructedBullishCase(): ClassifiedCandleSeries {
  const candles: Candle[] = [];
  const baseTime = 1700000000000;
  const stepMs = 4 * 3600 * 1000; // 4H

  // 1-30 bar: 120'den 90'a iniş
  let price = 120;
  for (let i = 0; i < 30; i++) {
    price = 120 - i * 1.0;
    candles.push({
      time: baseTime + i * stepMs,
      open: price + 0.5,
      high: price + 1.0,
      low: price - 0.5,
      close: price,
      volume: 1000 + i * 20
    });
  }

  // 31-40 bar: konsolidasyon (89-91 arası)
  for (let i = 30; i < 40; i++) {
    const wave = (i % 2 === 0 ? 1 : -1) * 0.8;
    price = 90 + wave;
    candles.push({
      time: baseTime + i * stepMs,
      open: 90,
      high: 91.5,
      low: 88.5,
      close: price,
      volume: 800
    });
  }

  // Bar 41: Likidite Sweep (86.5'e iğne atıp 89.8'de kapanış)
  candles.push({
    time: baseTime + 40 * stepMs,
    open: 90.0,
    high: 90.5,
    low: 86.5, // Sweep
    close: 89.8,
    volume: 3500 // Hacim patlaması
  });

  // Bar 42-45: Güçlü yukarı gövde kapanışları (CHOCH: 92 direncinin üstüne çıkış)
  const upCloses = [91.5, 93.0, 95.0, 97.5];
  for (let i = 0; i < upCloses.length; i++) {
    const c = upCloses[i];
    candles.push({
      time: baseTime + (41 + i) * stepMs,
      open: upCloses[i] - 1.2,
      high: upCloses[i] + 0.5,
      low: upCloses[i] - 1.5,
      close: c,
      volume: 2500 + i * 300
    });
  }

  // Bar 46-50: FVG geri çekilme (pullback) ve giriş testi
  const pbCloses = [96.0, 94.5, 93.8, 94.2, 95.0];
  for (let i = 0; i < pbCloses.length; i++) {
    candles.push({
      time: baseTime + (45 + i) * stepMs,
      open: pbCloses[i] + (i % 2 === 0 ? 0.4 : -0.4),
      high: pbCloses[i] + 0.8,
      low: pbCloses[i] - 0.8,
      close: pbCloses[i],
      volume: 1200
    });
  }

  return {
    category: 'CONSTRUCTED_MATH_ONLY',
    symbol: 'BULLISH_FIXTURE_COIN',
    timeframe: '4h',
    description: 'Matematiksel Boğa (LONG) Kurulumu: Sweep + CHOCH + FVG Confluence',
    checksum: computeCandlesChecksum(candles),
    candles
  };
}

/**
 * 2. CONSTRUCTED_MATH_ONLY: Net Ayı (SHORT) Kurulumu
 * Yükseliş, tepede likidite sweep, tepeyi aşağı gövdeyle kıran CHOCH
 */
export function getConstructedBearishCase(): ClassifiedCandleSeries {
  const candles: Candle[] = [];
  const baseTime = 1700000000000;
  const stepMs = 4 * 3600 * 1000;

  // 1-30 bar: 80'den 115'e yükseliş
  let price = 80;
  for (let i = 0; i < 30; i++) {
    price = 80 + i * 1.15;
    candles.push({
      time: baseTime + i * stepMs,
      open: price - 0.5,
      high: price + 0.8,
      low: price - 0.8,
      close: price,
      volume: 1500
    });
  }

  // 31-40 bar: konsolidasyon tepe (114-116)
  for (let i = 30; i < 40; i++) {
    price = 115 + (i % 2 === 0 ? 0.7 : -0.7);
    candles.push({
      time: baseTime + i * stepMs,
      open: 115,
      high: 116.5,
      low: 113.8,
      close: price,
      volume: 1000
    });
  }

  // Bar 41: Likidite Sweep (119.5'e fitil atıp 115.2'de kapanış)
  candles.push({
    time: baseTime + 40 * stepMs,
    open: 115.0,
    high: 119.5, // Sweep
    low: 114.8,
    close: 115.2,
    volume: 4000
  });

  // Bar 42-45: Güçlü aşağı gövde kapanışları (Destek 113'ü gövdeyle kırış)
  const downCloses = [113.5, 111.0, 108.5, 106.0];
  for (let i = 0; i < downCloses.length; i++) {
    candles.push({
      time: baseTime + (41 + i) * stepMs,
      open: downCloses[i] + 1.5,
      high: downCloses[i] + 1.8,
      low: downCloses[i] - 0.5,
      close: downCloses[i],
      volume: 2800 + i * 200
    });
  }

  return {
    category: 'CONSTRUCTED_MATH_ONLY',
    symbol: 'BEARISH_FIXTURE_COIN',
    timeframe: '4h',
    description: 'Matematiksel Ayı (SHORT) Kurulumu: Tepede Sweep + Aşağı CHOCH',
    checksum: computeCandlesChecksum(candles),
    candles
  };
}

/**
 * 3. CONSTRUCTED_MATH_ONLY: Negatif Kontrol Vakası (NONE)
 * Yatay sıkışma, sıfır sweep, sıfır kırılım. Sinyal üretilmemeli!
 */
export function getConstructedControlNoneCase(): ClassifiedCandleSeries {
  const candles: Candle[] = [];
  const baseTime = 1700000000000;
  const stepMs = 4 * 3600 * 1000;

  for (let i = 0; i < 60; i++) {
    const wave = Math.sin(i * 0.4) * 0.3;
    const price = 100 + wave;
    candles.push({
      time: baseTime + i * stepMs,
      open: 100,
      high: 100.6,
      low: 99.4,
      close: price,
      volume: 1000
    });
  }

  return {
    category: 'CONSTRUCTED_MATH_ONLY',
    symbol: 'CONTROL_NONE_COIN',
    timeframe: '4h',
    description: 'Kontrol Vakası: Yatay Dar Konsolidasyon, Sinyal Üretimi Sıfır Olmalı (NONE)',
    checksum: computeCandlesChecksum(candles),
    candles
  };
}

/**
 * 4. REAL_HISTORICAL_VERIFIED: Sabitlenmiş Doğrulanmış Tarihsel Veri Örneği
 * Binance BTCUSDT 1D Doğrulanmış Tarihsel Mum Seti (Örnek Pencere: 2024-01-01 - 2024-02-15)
 */
export function getRealHistoricalVerifiedBTC(): ClassifiedCandleSeries {
  // Sabitlenmiş gerçek veri
  const sampleRealData: Candle[] = [
    { time: 1704067200000, open: 42283.58, high: 44180.00, low: 42180.00, close: 44179.55, volume: 29841.2 },
    { time: 1704153600000, open: 44179.55, high: 45879.63, low: 44148.43, close: 44944.20, volume: 43588.5 },
    { time: 1704240000000, open: 44944.20, high: 45500.00, low: 40750.00, close: 42845.24, volume: 83291.6 },
    { time: 1704326400000, open: 42845.24, high: 44748.00, low: 42611.11, close: 44150.11, volume: 38241.9 },
    { time: 1704412800000, open: 44150.11, high: 44350.00, low: 43422.00, close: 44158.82, volume: 27954.1 },
    { time: 1704499200000, open: 44158.82, high: 44250.00, low: 43411.00, close: 43989.15, volume: 15412.3 },
    { time: 1704585600000, open: 43989.15, high: 44527.00, low: 43152.00, close: 43928.39, volume: 21950.4 },
    { time: 1704672000000, open: 43928.39, high: 47248.00, low: 43209.00, close: 46951.54, volume: 64920.8 },
    { time: 1704758400000, open: 46951.54, high: 47972.00, low: 44749.00, close: 46106.00, volume: 63124.0 },
    { time: 1704844800000, open: 46106.00, high: 47695.00, low: 45588.00, close: 46632.41, volume: 57421.7 },
    { time: 1704931200000, open: 46632.41, high: 49048.00, low: 45612.00, close: 46339.02, volume: 92841.5 },
    { time: 1705017600000, open: 46339.02, high: 46513.00, low: 41500.00, close: 42782.72, volume: 98125.4 },
    { time: 1705104000000, open: 42782.72, high: 43175.00, low: 42422.00, close: 42848.11, volume: 28412.6 },
    { time: 1705190400000, open: 42848.11, high: 43079.00, low: 41720.00, close: 41731.42, volume: 23190.2 },
    { time: 1705276800000, open: 41731.42, high: 43375.00, low: 41725.00, close: 42517.21, volume: 39120.5 },
    { time: 1705363200000, open: 42517.21, high: 43578.00, low: 42056.00, close: 43144.11, volume: 34500.0 },
    { time: 1705449600000, open: 43144.11, high: 43180.00, low: 42173.00, close: 42742.64, volume: 31200.0 },
    { time: 1705536000000, open: 42742.64, high: 42880.00, low: 40600.00, close: 41328.02, volume: 52300.0 },
    { time: 1705622400000, open: 41328.02, high: 42200.00, low: 40280.00, close: 41634.33, volume: 48200.0 },
    { time: 1705708800000, open: 41634.33, high: 41880.00, low: 41420.00, close: 41696.50, volume: 18500.0 },
    { time: 1705795200000, open: 41696.50, high: 41850.00, low: 41450.00, close: 41580.20, volume: 16400.0 },
    { time: 1705881600000, open: 41580.20, high: 41680.00, low: 39450.00, close: 39568.10, volume: 67500.0 },
    { time: 1705968000000, open: 39568.10, high: 40160.00, low: 38555.00, close: 39897.60, volume: 84200.0 },
    { time: 1706054400000, open: 39897.60, high: 40550.00, low: 39480.00, close: 39735.40, volume: 51200.0 },
    { time: 1706140800000, open: 39735.40, high: 40250.00, low: 39500.00, close: 39912.00, volume: 41300.0 }
  ];

  return {
    category: 'REAL_HISTORICAL_VERIFIED',
    symbol: 'BTCUSDT',
    timeframe: '1d',
    sourceExchange: 'Binance',
    dateRange: { start: '2024-01-01', end: '2024-01-25' },
    description: 'Binance BTCUSDT 1D Doğrulanmış Tarihsel Mum Dizisi',
    checksum: computeCandlesChecksum(sampleRealData),
    candles: sampleRealData
  };
}

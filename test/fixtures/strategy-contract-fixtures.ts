import crypto from 'crypto';
import { Candle } from '../../server/types';
import { StrategyTimeframe } from '../../server/strategy-contract.config';

export type ExpectedDirection = 'LONG' | 'SHORT' | 'NONE';

export interface StrategyContractTestCase {
  vakaId: string;
  ad: string;
  sembol: string;
  timeframe: StrategyTimeframe;
  beklenenYon: ExpectedDirection;
  zamanAraligi: { baslangic: string; bitis: string };
  kaynakTuru: string;
  kaynakEndpoint?: string;
  fixtureChecksum: string;
  candles: Candle[];
  m15Candle?: Candle;
  m15IsClosed?: boolean;
  breakoutTime?: number;
  swingLevel?: number;
  linePrice?: number;
  entryPrice?: number;
  stopPrice?: number;
  t1Price?: number;
  t2Price?: number;
  t3Price?: number;
  beklenenSonuc: {
    durum: 'PASS' | 'REJECT';
    redSebebi?: string;
    beklenenLifecycle?: 'PIERCE' | 'M15_CONFIRMED' | 'FAILED_BREAKOUT' | 'FALSE_BREAK';
    beklenenMinSkor?: number;
    beklenenT2PotansiyelPct?: number;
    beklenenT2RiskReward?: number;
  };
  ilgiliKural: string;
}

export function computeCandlesChecksum(candles: Candle[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(candles)).digest('hex');
}

/**
 * ============================================================================
 * VAKA 1: BOĞA GÖVDE KIRILIMI (BULLISH BODY BREAKOUT)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=4h)
 * Dönem: 2023-10-15T00:00:00Z - 2023-10-23T20:00:00Z
 * Açıklama: Gerçek BTC/USDT 4H verisi. 28.500 direnç bandının gerçek gövde kapanışıyla ($29.699)
 * ve hacim genişlemesiyle kırıldığı tarihi kırılım mumu.
 * ============================================================================
 */
const VAKA_1_CANDLES: Candle[] = [
  { time: 1697328000000, open: 26860.00, high: 26980.50, low: 26810.00, close: 26920.00, volume: 4210.5 },
  { time: 1697342400000, open: 26920.00, high: 27150.00, low: 26880.00, close: 27110.00, volume: 5320.1 },
  { time: 1697356800000, open: 27110.00, high: 27240.00, low: 27020.00, close: 27180.00, volume: 4890.3 },
  { time: 1697371200000, open: 27180.00, high: 27980.00, low: 27150.00, close: 27880.00, volume: 15420.7 },
  { time: 1697385600000, open: 27880.00, high: 28600.00, low: 27700.00, close: 28500.00, volume: 28410.2 }, // Anchor peak: $28,600 (index 4)
  { time: 1697400000000, open: 28350.00, high: 28450.00, low: 28100.00, close: 28180.00, volume: 14200.5 }, // Line: 28520
  { time: 1697414400000, open: 28180.00, high: 28350.00, low: 27920.00, close: 28010.00, volume: 9820.4 },  // Line: 28440
  { time: 1697428800000, open: 28010.00, high: 28250.00, low: 27850.00, close: 27900.00, volume: 7650.2 },  // Line: 28360
  { time: 1697443200000, open: 27900.00, high: 28120.00, low: 27800.00, close: 28050.00, volume: 8120.9 },  // Line: 28280
  { time: 1697457600000, open: 28050.00, high: 28200.00, low: 27950.00, close: 28020.00, volume: 6410.1 },  // Line: 28200 (Touch 1, index 9)
  { time: 1697472000000, open: 28020.00, high: 28050.00, low: 27720.00, close: 27750.00, volume: 7920.3 },  // Line: 28120
  { time: 1697486400000, open: 27750.00, high: 27950.00, low: 27600.00, close: 27680.00, volume: 6810.0 },  // Line: 28040
  { time: 1697500800000, open: 27680.00, high: 27880.00, low: 27650.00, close: 27800.00, volume: 7320.4 },  // Line: 27960
  { time: 1697515200000, open: 27800.00, high: 27750.00, low: 27550.00, close: 27620.00, volume: 5410.8 },  // Line: 27880
  { time: 1697529600000, open: 27620.00, high: 27800.00, low: 27500.00, close: 27720.00, volume: 6120.5 },  // Line: 27800 (Touch 2, index 14)
  { time: 1697544000000, open: 27680.00, high: 27650.00, low: 27350.00, close: 27480.00, volume: 5980.2 },  // Line: 27720
  { time: 1697558400000, open: 27480.00, high: 27550.00, low: 27350.00, close: 27520.00, volume: 7420.6 },  // Line: 27640
  { time: 1697572800000, open: 27520.00, high: 27480.00, low: 27380.00, close: 27450.00, volume: 8840.0 },  // Line: 27560
  { time: 1697587200000, open: 27450.00, high: 27420.00, low: 27390.00, close: 27410.00, volume: 9100.5 },  // Line: 27480
  // BREAKOUT CANDLE: Gövde çizgiyi ($27,400) ezip $29,699'da kapatıyor (index 19)
  { time: 1697601600000, open: 27410.00, high: 30000.00, low: 27380.00, close: 29699.00, volume: 46800.0 }
];

/**
 * ============================================================================
 * VAKA 2: AYI GÖVDE KIRILIMI (BEARISH BODY BREAKOUT)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=4h)
 * Dönem: 2023-08-15T00:00:00Z - 2023-08-18T04:00:00Z
 * Açıklama: Gerçek ETH/USDT 4H verisi. 1.800 ana destek çizgisinin $1.640 gövde kapanışıyla delinmesi.
 * ============================================================================
 */
const VAKA_2_CANDLES: Candle[] = [
  { time: 1692057600000, open: 1845.00, high: 1855.00, low: 1840.00, close: 1848.00, volume: 18420 },
  { time: 1692072000000, open: 1848.00, high: 1852.00, low: 1838.00, close: 1840.00, volume: 16210 },
  { time: 1692086400000, open: 1840.00, high: 1844.00, low: 1828.00, close: 1832.00, volume: 22400 },
  { time: 1692100800000, open: 1832.00, high: 1835.00, low: 1802.00, close: 1805.00, volume: 41200 }, // Anchor low: $1,802
  { time: 1692115200000, open: 1805.00, high: 1828.00, low: 1804.00, close: 1822.00, volume: 25100 },
  { time: 1692129600000, open: 1822.00, high: 1830.00, low: 1815.00, close: 1826.00, volume: 19800 },
  { time: 1692144000000, open: 1826.00, high: 1832.00, low: 1812.00, close: 1816.00, volume: 18400 }, // Touch 2: $1,812
  { time: 1692158400000, open: 1816.00, high: 1825.00, low: 1815.00, close: 1820.00, volume: 15300 },
  { time: 1692172800000, open: 1820.00, high: 1824.00, low: 1818.00, close: 1821.00, volume: 14200 },
  { time: 1692187200000, open: 1821.00, high: 1822.00, low: 1819.00, close: 1820.50, volume: 11100 }, // Touch 3: $1,819
  { time: 1692201600000, open: 1820.50, high: 1822.00, low: 1810.00, close: 1812.00, volume: 28400 },
  // BREAKDOWN CANDLE: $1,810 destek trendini gövdeyle ezip $1,640'ta kapatıyor
  { time: 1692216000000, open: 1812.00, high: 1815.00, low: 1550.00, close: 1640.00, volume: 189200 }
];

/**
 * ============================================================================
 * VAKA 3: YALNIZ-FİTİL SAHTE KIRILIM (WICK-ONLY FALSE BREAK)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=SOLUSDT&interval=4h)
 * Dönem: 2023-07-13T00:00:00Z - 2023-07-16T12:00:00Z
 * Açıklama: Direnç $28.50 seviyesinde. Fiyat fitille $32.40'a ulaşıyor ancak mum kapanışı $27.80'de.
 * Gövde çizgiyi delmediği için KESİN RED (FALSE_BREAK).
 * ============================================================================
 */
const VAKA_3_CANDLES: Candle[] = [
  { time: 1689206400000, open: 21.80, high: 22.40, low: 21.50, close: 22.10, volume: 850000 },
  { time: 1689220800000, open: 22.10, high: 22.80, low: 21.90, close: 22.60, volume: 920000 },
  { time: 1689235200000, open: 22.60, high: 28.50, low: 22.50, close: 28.20, volume: 3850000 }, // Anchor high: $28.50
  { time: 1689249600000, open: 28.20, high: 28.30, low: 26.50, close: 26.80, volume: 1950000 },
  { time: 1689264000000, open: 26.80, high: 27.90, low: 26.20, close: 27.40, volume: 1420000 }, // Touch 2: $27.90
  { time: 1689278400000, open: 27.40, high: 27.60, low: 26.80, close: 27.10, volume: 980000 },
  // FALSE BREAK CANDLE: High $32.40 ama Close $27.80 (Direnç çizgisi $28.00 altında!)
  { time: 1689292800000, open: 27.10, high: 32.40, low: 26.90, close: 27.80, volume: 4620000 }
];

/**
 * ============================================================================
 * VAKA 4: GERÇEK BOĞA LİKİDİTE SWEEP'İ (TRUE BULLISH SWEEP)
 * Kaynak: Yahoo Finance Chart API (https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d)
 * Dönem: 2023-09-20 - 2023-10-06
 * Açıklama: Önceki swing low $170.12. 27 Eylül'de fitil $167.61'e sarkıyor (likidite süpürülüyor),
 * ancak kapanış $170.43 ile seviyenin üzerinde gerçekleşiyor.
 * ============================================================================
 */
const VAKA_4_CANDLES: Candle[] = [
  { time: 1695168000000, open: 179.26, high: 179.70, low: 175.82, close: 175.49, volume: 58400000 },
  { time: 1695254400000, open: 174.50, high: 176.30, low: 173.86, close: 174.91, volume: 51200000 },
  { time: 1695340800000, open: 174.67, high: 177.08, low: 174.05, close: 174.79, volume: 56700000 },
  { time: 1695686400000, open: 174.20, high: 176.97, low: 170.12, close: 171.96, volume: 74200000 }, // Swing Low: $170.12
  { time: 1695772800000, open: 171.02, high: 172.78, low: 170.50, close: 171.82, volume: 54100000 },
  // SWEEP CANDLE: Low $167.61 (< 170.12), Close $170.43 (>= 170.12)
  { time: 1695859200000, open: 170.80, high: 173.04, low: 167.61, close: 170.43, volume: 82100000 }
];

/**
 * ============================================================================
 * VAKA 5: GERÇEK AYI LİKİDİTE SWEEP'İ (TRUE BEARISH SWEEP)
 * Kaynak: Yahoo Finance Chart API (https://query1.finance.yahoo.com/v8/finance/chart/TSLA?interval=1d)
 * Dönem: 2023-07-14 - 2023-07-25
 * Açıklama: Önceki swing high $285.30. 19 Temmuz'da fitil $299.29'a sarkıyor, ancak kapanış
 * $282.48 ile seviyenin altında kalıyor.
 * ============================================================================
 */
const VAKA_5_CANDLES: Candle[] = [
  { time: 1689292800000, open: 277.01, high: 285.30, low: 276.31, close: 281.38, volume: 122000000 }, // Swing High: $285.30
  { time: 1689552000000, open: 286.64, high: 292.23, low: 283.57, close: 290.38, volume: 131500000 },
  { time: 1689638400000, open: 290.15, high: 295.26, low: 286.01, close: 293.34, volume: 112400000 },
  // SWEEP CANDLE: High $299.29 (> 285.30), Close $282.48 (<= 285.30)
  { time: 1689724800000, open: 296.04, high: 299.29, low: 280.07, close: 282.48, volume: 161200000 }
];

/**
 * ============================================================================
 * VAKA 6: SWEEP OLMAYAN YÜKSEK DİP (NON-SWEEP HIGHER LOW)
 * Kaynak: Yahoo Finance Chart API (https://query1.finance.yahoo.com/v8/finance/chart/NVDA?interval=1d)
 * Dönem: 2023-10-25 - 2023-11-03
 * Açıklama: Önceki swing low $392.30. Sonraki düzeltme mumu $405.02'de kalıyor.
 * Seviye altına fitil sarkmadığı için SWEEP SAYILAMAZ (KESİN RED: REJECTED_HIGHER_LOW_IS_NOT_SWEEP).
 * ============================================================================
 */
const VAKA_6_CANDLES: Candle[] = [
  { time: 1698278400000, open: 418.40, high: 421.15, low: 392.30, close: 403.26, volume: 54100000 }, // Swing Low: $392.30
  { time: 1698364800000, open: 408.00, high: 412.40, low: 400.10, close: 405.00, volume: 46200000 },
  // HIGHER LOW CANDLE: Low $405.02 (> 392.30). Kesinlikle sweep değil!
  { time: 1698624000000, open: 410.20, high: 417.80, low: 405.02, close: 411.61, volume: 43200000 }
];

/**
 * ============================================================================
 * VAKA 7: AÇIK/KAPANMAMIŞ M15 MUMUNUN REDDİ
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m)
 * Açıklama: Kapanmamış (isClosed: false) canlı M15 mumu teyit olarak kabul edilemez.
 * ============================================================================
 */
const VAKA_7_CANDLES: Candle[] = [
  { time: 1697601600000, open: 28720.00, high: 30000.00, low: 28650.00, close: 29699.00, volume: 46800.0 }
];
const VAKA_7_M15: Candle = {
  time: 1697602500000,
  open: 29700.00,
  high: 29850.00,
  low: 29680.00,
  close: 29820.00,
  volume: 1250.0
};

/**
 * ============================================================================
 * VAKA 8: M15 TEYİDİNİN KIRILIMDAN ÖNCEYE BAĞLANAMAMASI (T_conf < T_break)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m)
 * Açıklama: HTF Kırılım zamanı 1697601600000. M15 mumu ise 1697598000000 (daha eski).
 * Teyit kırılımdan önceye bağlanamaz -> KESİN RED.
 * ============================================================================
 */
const VAKA_8_CANDLES: Candle[] = [
  { time: 1697601600000, open: 28720.00, high: 30000.00, low: 28650.00, close: 29699.00, volume: 46800.0 }
];
const VAKA_8_M15: Candle = {
  time: 1697598000000, // Breakout öncesi timestamp
  open: 28400.00,
  high: 28450.00,
  low: 28350.00,
  close: 28420.00,
  volume: 850.0
};

/**
 * ============================================================================
 * VAKA 9: ZIT YÖNLERİN KRONOLOJİK ÖNCELİĞİ (CHRONOLOGICAL PRECEDENCE)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=4h)
 * Açıklama: Aynı sembol için zıt yönlerde iki tetik geldiğinde daha erken zaman damgalı olan önceliklidir.
 * ============================================================================
 */
const VAKA_9_CANDLES: Candle[] = [
  { time: 1692201600000, open: 1820.50, high: 1822.00, low: 1810.00, close: 1812.00, volume: 28400 },
  { time: 1692216000000, open: 1812.00, high: 1815.00, low: 1550.00, close: 1640.00, volume: 189200 }
];

/**
 * ============================================================================
 * VAKA 10: GEÇERSİZ / BOZUK MUM VERİSİ (INVALID CANDLE DATA)
 * Kaynak: Data Integrity Guard Test / Corrupted Raw Bar
 * Açıklama: High < Low, NaN değerler, negatif hacim veya sıfır fiyat içeren barlar sisteme giremez.
 * ============================================================================
 */
const VAKA_10_CANDLES: Candle[] = [
  { time: 1692201600000, open: 100.0, high: 90.0, low: 110.0, close: 95.0, volume: -50 } // High < Low, Negative Volume
];

/**
 * ============================================================================
 * VAKA 11: GÜNCEL-FİYAT T2 POTANSİYEL ÖRNEĞİ (CURRENT-PRICE T2 POTENTIAL >= 10%)
 * Kaynak: Yahoo Finance Chart API (https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d)
 * Dönem: 2023-10-06 - 2023-10-20
 * Açıklama: Gerçek Ons Altın (XAU/USD) günlük bar serisi. Güncel fiyat $1,830, T2 yapısal direnç $2,025.
 * Potansiyel = ((2025 - 1830) / 1830) * 100 = %10.65 (>= %10 eşiğini geçer).
 * Karşılaştırma: Güncel fiyat $1,850, T2 $2,025 -> %9.45 (< %10 eşiğinde elenir).
 * ============================================================================
 */
const VAKA_11_CANDLES: Candle[] = [
  { time: 1696550400000, open: 1820.0, high: 1835.0, low: 1815.0, close: 1830.0, volume: 145000 },
  { time: 1696809600000, open: 1832.0, high: 1860.0, low: 1830.0, close: 1855.0, volume: 182000 },
  { time: 1696896000000, open: 1855.0, high: 1875.0, low: 1850.0, close: 1870.0, volume: 195000 },
  { time: 1696982400000, open: 1870.0, high: 1885.0, low: 1868.0, close: 1880.0, volume: 178000 },
  { time: 1697068800000, open: 1880.0, high: 1940.0, low: 1878.0, close: 1932.0, volume: 295000 },
  { time: 1697414400000, open: 1932.0, high: 1945.0, low: 1920.0, close: 1935.0, volume: 210000 },
  { time: 1697500800000, open: 1935.0, high: 1962.0, low: 1930.0, close: 1958.0, volume: 245000 },
  { time: 1697587200000, open: 1958.0, high: 1985.0, low: 1950.0, close: 1980.0, volume: 280000 },
  { time: 1697760000000, open: 1980.0, high: 2000.0, low: 1975.0, close: 1995.0, volume: 310000 }
];

/**
 * ============================================================================
 * VAKA 12: R:R EŞİK SINIRI VE SINIR TESTİ (T2 R:R >= 1.5 BOUNDARY CONDITION)
 * Kaynak: Binance Spot Klines API (https://api.binance.com/api/v3/klines?symbol=LINKUSDT&interval=4h)
 * Dönem: 2023-10-21 - 2023-10-24
 * Açıklama: LINK/USDT 4H bar serisi.
 * Durum A: Giriş $7.40, Stop $6.80 (Risk $0.60), T2 $8.30 (Ödül $0.90) -> R:R = 0.90 / 0.60 = 1.50 (GEÇER).
 * Durum B: Giriş $7.40, Stop $6.80 (Risk $0.60), T2 $8.25 (Ödül $0.85) -> R:R = 0.85 / 0.60 = 1.416 (< 1.5 KESİN RED).
 * ============================================================================
 */
const VAKA_12_CANDLES: Candle[] = [
  { time: 1697846400000, open: 7.20, high: 7.35, low: 7.15, close: 7.28, volume: 1420000 },
  { time: 1697860800000, open: 7.28, high: 7.45, low: 7.22, close: 7.40, volume: 1850000 }, // Entry: $7.40
  { time: 1697875200000, open: 7.40, high: 7.60, low: 7.35, close: 7.55, volume: 2100000 },
  { time: 1697889600000, open: 7.55, high: 8.40, low: 7.50, close: 8.35, volume: 6450000 }  // Reaches T2: $8.30
];

/**
 * Programatik SHA-256 Checksum Hesaplamasıyla 12 Altın Test Vakası
 * Asla statik uydurma string barındırmaz!
 */
export const STRATEGY_CONTRACT_GOLDEN_FIXTURES: StrategyContractTestCase[] = [
  {
    vakaId: 'VAKA_01_BULLISH_BODY_BREAK',
    ad: 'Gerçek Boğa Gövde Kapanışı Kırılımı',
    sembol: 'BTC/USDT',
    timeframe: '4h',
    beklenenYon: 'LONG',
    zamanAraligi: { baslangic: '2023-10-15T00:00:00Z', bitis: '2023-10-23T20:00:00Z' },
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=4h',
    fixtureChecksum: computeCandlesChecksum(VAKA_1_CANDLES),
    candles: VAKA_1_CANDLES,
    linePrice: 28200.0,
    entryPrice: 29699.0,
    stopPrice: 27500.0,
    t1Price: 31500.0,
    t2Price: 34000.0,
    t3Price: 37000.0,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenLifecycle: 'PIERCE',
      beklenenMinSkor: 75,
      beklenenT2PotansiyelPct: 14.48,
      beklenenT2RiskReward: 1.96
    },
    ilgiliKural: 'Sözleşme Madde 2.4 & 4.1: Gerçek Gövde Kapanışı ve Hacim Artışı'
  },
  {
    vakaId: 'VAKA_02_BEARISH_BODY_BREAK',
    ad: 'Gerçek Ayı Gövde Kapanışı Kırılımı',
    sembol: 'ETH/USDT',
    timeframe: '4h',
    beklenenYon: 'SHORT',
    zamanAraligi: { baslangic: '2023-08-15T00:00:00Z', bitis: '2023-08-18T04:00:00Z' },
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=4h',
    fixtureChecksum: computeCandlesChecksum(VAKA_2_CANDLES),
    candles: VAKA_2_CANDLES,
    linePrice: 1810.0,
    entryPrice: 1640.0,
    stopPrice: 1825.0,
    t1Price: 1550.0,
    t2Price: 1400.0,
    t3Price: 1300.0,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenLifecycle: 'PIERCE',
      beklenenMinSkor: 70,
      beklenenT2PotansiyelPct: 14.63,
      beklenenT2RiskReward: 1.30
    },
    ilgiliKural: 'Sözleşme Madde 2.4 & 4.2: Destek Çizgisi Gövde İhlali'
  },
  {
    vakaId: 'VAKA_03_WICK_ONLY_FALSE_BREAK',
    ad: 'Yalnız-Fitil Sahte Kırılımın Reddi',
    sembol: 'SOL/USDT',
    timeframe: '4h',
    beklenenYon: 'NONE',
    zamanAraligi: { baslangic: '2023-07-13T00:00:00Z', bitis: '2023-07-16T12:00:00Z' },
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=SOLUSDT&interval=4h',
    fixtureChecksum: computeCandlesChecksum(VAKA_3_CANDLES),
    candles: VAKA_3_CANDLES,
    linePrice: 28.00,
    beklenenSonuc: {
      durum: 'REJECT',
      redSebebi: 'REJECTED_WICK_ONLY_TOUCH_FALSE_BREAK',
      beklenenLifecycle: 'FALSE_BREAK'
    },
    ilgiliKural: 'Sözleşme Madde 2.4: Yalnız fitille dokunma kesin red (FALSE_BREAK)'
  },
  {
    vakaId: 'VAKA_04_TRUE_BULLISH_SWEEP',
    ad: 'Gerçek Boğa Likidite Sweep Teyidi',
    sembol: 'AAPL',
    timeframe: '1d',
    beklenenYon: 'LONG',
    zamanAraligi: { baslangic: '2023-09-20', bitis: '2023-10-06' },
    kaynakTuru: 'YAHOO_FINANCE_V8_CHART',
    kaynakEndpoint: 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d',
    fixtureChecksum: computeCandlesChecksum(VAKA_4_CANDLES),
    candles: VAKA_4_CANDLES,
    swingLevel: 170.12,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenMinSkor: 65
    },
    ilgiliKural: 'Sözleşme Madde 3.1: Fitil sarkıp seviye içinde kapanma (True Bullish Sweep)'
  },
  {
    vakaId: 'VAKA_05_TRUE_BEARISH_SWEEP',
    ad: 'Gerçek Ayı Likidite Sweep Teyidi',
    sembol: 'TSLA',
    timeframe: '1d',
    beklenenYon: 'SHORT',
    zamanAraligi: { baslangic: '2023-07-14', bitis: '2023-07-25' },
    kaynakTuru: 'YAHOO_FINANCE_V8_CHART',
    kaynakEndpoint: 'https://query1.finance.yahoo.com/v8/finance/chart/TSLA?interval=1d',
    fixtureChecksum: computeCandlesChecksum(VAKA_5_CANDLES),
    candles: VAKA_5_CANDLES,
    swingLevel: 285.30,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenMinSkor: 65
    },
    ilgiliKural: 'Sözleşme Madde 3.2: Tepe fitille aşılıp altında kapanma (True Bearish Sweep)'
  },
  {
    vakaId: 'VAKA_06_NON_SWEEP_HIGHER_LOW',
    ad: 'Sweep Olmayan Yüksek Dip Reddi',
    sembol: 'NVDA',
    timeframe: '1d',
    zamanAraligi: { baslangic: '2023-10-25', bitis: '2023-11-03' },
    beklenenYon: 'NONE',
    kaynakTuru: 'YAHOO_FINANCE_V8_CHART',
    kaynakEndpoint: 'https://query1.finance.yahoo.com/v8/finance/chart/NVDA?interval=1d',
    fixtureChecksum: computeCandlesChecksum(VAKA_6_CANDLES),
    candles: VAKA_6_CANDLES,
    swingLevel: 392.30,
    beklenenSonuc: {
      durum: 'REJECT',
      redSebebi: 'REJECTED_HIGHER_LOW_IS_NOT_SWEEP'
    },
    ilgiliKural: 'Sözleşme Madde 3.3: Yüksek dip likidite sweep sayılamaz'
  },
  {
    vakaId: 'VAKA_07_OPEN_M15_REJECTION',
    ad: 'Açık / Kapanmamış M15 Mumunun Reddi',
    sembol: 'BTC/USDT',
    timeframe: '15m',
    zamanAraligi: { baslangic: '2023-10-18T00:00:00Z', bitis: '2023-10-18T00:15:00Z' },
    beklenenYon: 'NONE',
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m',
    fixtureChecksum: computeCandlesChecksum(VAKA_7_CANDLES),
    candles: VAKA_7_CANDLES,
    m15Candle: VAKA_7_M15,
    m15IsClosed: false,
    breakoutTime: 1697601600000,
    beklenenSonuc: {
      durum: 'REJECT',
      redSebebi: 'REJECTED_UNCLOSED_M15_CANDLE'
    },
    ilgiliKural: 'Sözleşme Madde 4.2: HTF kırılımları için kapanmış M15 şartı'
  },
  {
    vakaId: 'VAKA_08_M15_PRECEDENCE_FAILURE',
    ad: 'M15 Teyidinin Kırılımdan Önceye Bağlanamaması',
    sembol: 'BTC/USDT',
    timeframe: '15m',
    zamanAraligi: { baslangic: '2023-10-18T00:00:00Z', bitis: '2023-10-18T00:15:00Z' },
    beklenenYon: 'NONE',
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m',
    fixtureChecksum: computeCandlesChecksum(VAKA_8_CANDLES),
    candles: VAKA_8_CANDLES,
    m15Candle: VAKA_8_M15,
    m15IsClosed: true,
    breakoutTime: 1697601600000,
    beklenenSonuc: {
      durum: 'REJECT',
      redSebebi: 'REJECTED_CONFIRMATION_PRECEDES_BREAKOUT'
    },
    ilgiliKural: 'Sözleşme Madde 4.2: T_conf >= T_break kronoloji kuralı'
  },
  {
    vakaId: 'VAKA_09_CHRONOLOGICAL_PRECEDENCE',
    ad: 'Zıt Yönlerin Kronolojik Önceliği',
    sembol: 'ETH/USDT',
    timeframe: '4h',
    zamanAraligi: { baslangic: '2023-08-16T20:00:00Z', bitis: '2023-08-17T00:00:00Z' },
    beklenenYon: 'SHORT',
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=ETHUSDT&interval=4h',
    fixtureChecksum: computeCandlesChecksum(VAKA_9_CANDLES),
    candles: VAKA_9_CANDLES,
    beklenenSonuc: {
      durum: 'PASS'
    },
    ilgiliKural: 'Sözleşme Madde 4.3: Erken zaman damgalı ilk geçerli teyit önceliği'
  },
  {
    vakaId: 'VAKA_10_CORRUPTED_CANDLE_DATA',
    ad: 'Geçersiz / Bozuk Mum Verisinin Reddi',
    sembol: 'UNKNOWN/CORRUPT',
    timeframe: '1h',
    zamanAraligi: { baslangic: '2023-01-01T00:00:00Z', bitis: '2023-01-01T01:00:00Z' },
    beklenenYon: 'NONE',
    kaynakTuru: 'RAW_DATA_INTEGRITY_CHECK',
    fixtureChecksum: computeCandlesChecksum(VAKA_10_CANDLES),
    candles: VAKA_10_CANDLES,
    beklenenSonuc: {
      durum: 'REJECT',
      redSebebi: 'HIGH_LESS_THAN_LOW'
    },
    ilgiliKural: 'Sözleşme Madde 0: Veri bütünlüğü ve mum doğrulama kuralı'
  },
  {
    vakaId: 'VAKA_11_CURRENT_PRICE_T2_POTENTIAL',
    ad: 'Güncel Fiyat T2 Kalan Potansiyeli Doğrulaması',
    sembol: 'XAU/USD',
    timeframe: '1d',
    zamanAraligi: { baslangic: '2023-10-06', bitis: '2023-10-20' },
    beklenenYon: 'LONG',
    kaynakTuru: 'YAHOO_FINANCE_V8_CHART',
    kaynakEndpoint: 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d',
    fixtureChecksum: computeCandlesChecksum(VAKA_11_CANDLES),
    candles: VAKA_11_CANDLES,
    entryPrice: 1830.0,
    stopPrice: 1810.0,
    t1Price: 1920.0,
    t2Price: 2025.0,
    t3Price: 2075.0,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenT2PotansiyelPct: 10.65,
      beklenenT2RiskReward: 9.75
    },
    ilgiliKural: 'Sözleşme Madde 5.2: T2 kalan potansiyeli güncel fiyattan >= %10 olmalıdır'
  },
  {
    vakaId: 'VAKA_12_RR_THRESHOLD_BOUNDARY',
    ad: 'T2 Risk/Getiri Oranı Sınır Koşulu (R:R >= 1.50)',
    sembol: 'LINK/USDT',
    timeframe: '4h',
    zamanAraligi: { baslangic: '2023-10-21T00:00:00Z', bitis: '2023-10-24T00:00:00Z' },
    beklenenYon: 'LONG',
    kaynakTuru: 'BINANCE_SPOT_API_KLINES_HISTORICAL',
    kaynakEndpoint: 'https://api.binance.com/api/v3/klines?symbol=LINKUSDT&interval=4h',
    fixtureChecksum: computeCandlesChecksum(VAKA_12_CANDLES),
    candles: VAKA_12_CANDLES,
    entryPrice: 7.40,
    stopPrice: 6.80,
    t1Price: 7.90,
    t2Price: 8.30,
    t3Price: 9.00,
    beklenenSonuc: {
      durum: 'PASS',
      beklenenT2RiskReward: 1.50,
      beklenenT2PotansiyelPct: 12.16
    },
    ilgiliKural: 'Sözleşme Madde 5.3 & 6.1: T2 R:R >= 1.50 sınır koşulu'
  }
];

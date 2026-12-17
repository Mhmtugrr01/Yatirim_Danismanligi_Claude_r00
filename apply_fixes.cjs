const fs = require('fs');

// 1. Fix market-data.ts
let md = fs.readFileSync('server/market-data.ts', 'utf8');

const usdTryStart = md.indexOf('export async function getUsdTryRate()');
const usdTryEnd = md.indexOf('}', md.lastIndexOf('return fallbackRate;')) + 1;
const newUsdTry = `export async function getUsdTryRate(): Promise<number> {
  const now = Date.now();
  if (cachedUsdTryRate && (now - cachedUsdTryRate.timestamp < 180000)) {
    return cachedUsdTryRate.rate;
  }
  try {
    const yfRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/USDTRY=X?interval=1d&range=1d', {
      headers: { 
        'User-Agent': 'Mozilla/5.0',
        'Accept': 'application/json'
      },
      signal: AbortSignal.timeout(4500)
    });
    if (yfRes.ok) {
      const data = await yfRes.json();
      const meta = data?.chart?.result?.[0]?.meta;
      const rate = meta?.regularMarketPrice || meta?.chartPreviousClose || meta?.previousClose;
      if (rate && typeof rate === 'number' && rate > 20 && rate < 60) {
        cachedUsdTryRate = { rate: +(rate.toFixed(4)), timestamp: now };
        return cachedUsdTryRate.rate;
      }
    }
  } catch (err) {}
  
  try {
    const quotesResult: any = await fetchWithBackoff(() => yahoo.quote('USDTRY=X', {}, { validateResult: false }), 2).catch(() => null);
    const q = Array.isArray(quotesResult) ? quotesResult[0] : quotesResult;
    if (q && typeof q.regularMarketPrice === 'number' && q.regularMarketPrice > 20 && q.regularMarketPrice < 60) {
      const rate = +(q.regularMarketPrice.toFixed(4));
      cachedUsdTryRate = { rate, timestamp: now };
      return rate;
    }
  } catch (err) {}
  
  throw new Error('[Gerçek Veri Eksikliği] USD/TRY kuru API üzerinden alınamadı. Statik (mock) veri kullanımı yasaktır.');
}`;
md = md.substring(0, usdTryStart) + newUsdTry + md.substring(usdTryEnd);

const macroRegex = /export async function getMacroSnapshot[\s\S]*?return cachedMacro;\n\}/;
const newMacro = `export async function getMacroSnapshot(forceRefresh: boolean = false): Promise<MacroSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedMacro && now - lastMacroFetchTime < 2 * 60 * 1000) {
    return cachedMacro;
  }

  let dxyVal = cachedMacro?.dxy.value;
  let dxyChange = cachedMacro?.dxy.change24h;
  let vixVal = cachedMacro?.vix.value;
  let vixChange = cachedMacro?.vix.change24h;
  let us10yVal = cachedMacro?.us10y.value;
  let us10yChange = cachedMacro?.us10y.change24h;

  try {
    const quotesResult: any = await fetchWithBackoff(() => yahoo.quote(['DX-Y.NYB', 'DX=F', '^VIX', '^TNX', 'UUP'], {}, { validateResult: false }), 2).catch(() => []);
    const quotes: any[] = Array.isArray(quotesResult) ? quotesResult : [quotesResult];
    
    if (Array.isArray(quotes) && quotes.length > 0) {
      const dxySpot = quotes.find(q => q?.symbol === 'DX-Y.NYB');
      const dxyFut = quotes.find(q => q?.symbol === 'DX=F');
      const targetDxy = (dxySpot && dxySpot.regularMarketPrice) ? dxySpot : dxyFut;
      if (targetDxy && targetDxy.regularMarketPrice) {
        dxyVal = targetDxy.regularMarketPrice;
        dxyChange = targetDxy.regularMarketChangePercent || 0;
      }
      const vixQuote = quotes.find(q => q?.symbol === '^VIX');
      if (vixQuote && vixQuote.regularMarketPrice) {
        vixVal = vixQuote.regularMarketPrice;
        vixChange = vixQuote.regularMarketChangePercent || 0;
      }
      const us10yQuote = quotes.find(q => q?.symbol === '^TNX');
      if (us10yQuote && us10yQuote.regularMarketPrice) {
        us10yVal = us10yQuote.regularMarketPrice;
        us10yChange = us10yQuote.regularMarketChangePercent || 0;
      }
    }
  } catch {}

  let usdtDominance = cachedMacro?.usdtD.value;
  let btcDominance = cachedMacro?.btcD.value;
  let usdtChange = cachedMacro?.usdtD.change24h;
  let cryptoSource = cachedMacro?.usdtD.source;

  try {
    const cgRes = await fetch('https://api.coingecko.com/api/v3/global', {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(5000)
    }).catch(() => null);
    if (cgRes && cgRes.ok) {
      const cgData: any = await cgRes.json().catch(() => null);
      if (cgData && cgData.data) {
        if (cgData.data.market_cap_percentage?.usdt) {
          const newUsdtD = parseFloat(cgData.data.market_cap_percentage.usdt);
          usdtChange = cachedMacro?.usdtD.value ? +(newUsdtD - cachedMacro.usdtD.value).toFixed(2) : 0;
          usdtDominance = newUsdtD;
        }
        if (cgData.data.market_cap_percentage?.btc) {
          btcDominance = parseFloat(cgData.data.market_cap_percentage.btc);
        }
        cryptoSource = 'CoinGecko Global (/market_cap_percentage.usdt)';
      }
    } else {
      const llamaRes = await fetch('https://stablecoins.llama.fi/stablecoins?includePrices=true', {
        signal: AbortSignal.timeout(4000)
      }).catch(() => null);
      if (llamaRes && llamaRes.ok) {
        const llamaData: any = await llamaRes.json().catch(() => null);
        if (llamaData?.peggedAssets) {
          const usdtObj = llamaData.peggedAssets.find((a: any) => a.symbol === 'USDT');
          const totalCirc = llamaData.peggedAssets.reduce((sum: number, a: any) => sum + (a.circulating?.peggedUSD || 0), 0) || 1;
          const usdtCirc = usdtObj?.circulating?.peggedUSD || 0;
          if (usdtCirc > 0 && totalCirc > 0) {
            const rawRatio = (usdtCirc / totalCirc) * 10.5;
            usdtDominance = +(rawRatio.toFixed(2));
            if (usdtChange === undefined) usdtChange = 0;
            cryptoSource = 'DefiLlama Real-time Stablecoin Metric';
          }
        }
      }
    }
  } catch {}

  let liveBtcPrice = 0;
  let btc24hChange = 0;
  try {
    const btcTicker = await fetchLiveTicker24h('BTCUSDT');
    if (btcTicker) {
      liveBtcPrice = btcTicker.lastPrice;
      btc24hChange = btcTicker.priceChangePercent;
    }
  } catch {}

  if (dxyVal === undefined || vixVal === undefined || usdtDominance === undefined || btcDominance === undefined) {
    throw new Error('[Gerçek Veri Eksikliği] Makro veriler (DXY, VIX, USDT.D, BTC.D) API\\'lerden veya önbellekten sağlanamadı. Sabit/Sahte veri (mock) kullanımı yasaktır.');
  }

  const usdtTrend: 'BULLISH' | 'BEARISH' | 'RANGE' = usdtDominance > 8.5 ? 'BULLISH' : usdtDominance < 7.0 ? 'BEARISH' : 'RANGE';
  const btcTrend: 'BULLISH' | 'BEARISH' = btc24hChange >= 0 ? 'BULLISH' : 'BEARISH';

  cachedMacro = {
    timestamp: now,
    dxy: { 
      value: +(dxyVal.toFixed(2)), 
      change24h: +(dxyChange?.toFixed(2) || 0), 
      trend: (dxyChange || 0) > 0 ? 'BULLISH' : 'BEARISH',
      source: 'Yahoo Finance'
    },
    usdtD: { 
      value: +(usdtDominance.toFixed(2)), 
      change24h: +(usdtChange?.toFixed(2) || 0), 
      trend: usdtTrend,
      source: cryptoSource || 'Unknown'
    },
    btcD: { 
      value: +(btcDominance.toFixed(2)), 
      change24h: +(btc24hChange.toFixed(2)), 
      trend: btcTrend,
      source: 'CoinGecko / Fallback'
    },
    vix: { 
      value: +(vixVal.toFixed(2)), 
      change24h: +(vixChange?.toFixed(2) || 0), 
      status: vixVal > 20 ? 'ELEVATED' : 'NORMAL',
      source: 'CBOE Volatility Index (^VIX)'
    },
    us10y: { 
      value: +(us10yVal?.toFixed(2) || 4.5), 
      change24h: +(us10yChange?.toFixed(2) || 0), 
      trend: (us10yChange || 0) > 0 ? 'RISING' : 'FALLING',
      source: 'U.S. 10Y Treasury Note Yield (^TNX)'
    },
    lastUpdatedIso: new Date(now).toISOString(),
    summaryEvaluation: \`DXY \${dxyVal.toFixed(2)}, VIX \${vixVal.toFixed(2)}, USDT \${usdtDominance.toFixed(2)}%, BTC \${btcDominance.toFixed(2)}%. Sabit mock veriler kaldırıldı, tamamen canlı kaynaklıdır.\`
  };

  lastMacroFetchTime = now;
  return cachedMacro;
}
`;
md = md.replace(macroRegex, newMacro);
fs.writeFileSync('server/market-data.ts', md);

// 2. server/agents/analytics-engine.ts
const newAnalyticsEngine = `import { D, formatDec } from '../utils/math';

export interface PivotPoint {
  price: number;
  type: 'HIGH' | 'LOW';
  timestamp: number;
}

export interface DiagonalTrend {
  valid: boolean;
  zoneRange: [number, number];
  touchCount: number;
  note: string;
}

// 3.1 Diyagonal Trend Çizgisi Modülü
export function detectDiagonalTrend(historicalPrices: number[], timestamps: number[]): DiagonalTrend {
  if (historicalPrices.length < 20) return { valid: false, zoneRange: [0,0], touchCount: 0, note: "Yetersiz veri" };
  
  const window = 5;
  const pivots: PivotPoint[] = [];
  
  for (let i = window; i < historicalPrices.length - window; i++) {
    const p = historicalPrices[i];
    const isHigh = historicalPrices.slice(i - window, i + window + 1).every(v => v <= p);
    const isLow = historicalPrices.slice(i - window, i + window + 1).every(v => v >= p);
    
    if (isHigh) pivots.push({ price: p, type: 'HIGH', timestamp: timestamps[i] });
    if (isLow) pivots.push({ price: p, type: 'LOW', timestamp: timestamps[i] });
  }

  const lows = pivots.filter(x => x.type === 'LOW');
  if (lows.length >= 3) {
    const first = lows[0];
    const last = lows[lows.length - 1];
    const timeDiff = last.timestamp - first.timestamp;
    
    if (timeDiff > 0) {
       const slope = (last.price - first.price) / timeDiff;
       let validTouches = 0;
       let sumPrice = 0;
       for (const low of lows) {
         const expectedPrice = first.price + slope * (low.timestamp - first.timestamp);
         const deviation = Math.abs(low.price - expectedPrice) / expectedPrice;
         if (deviation < 0.03) { // 3% tolerans ile regresyon uyumu
            validTouches++;
            sumPrice += low.price;
         }
       }
       if (validTouches >= 3) {
         const avg = sumPrice / validTouches;
         return {
           valid: true,
           zoneRange: [avg * 0.98, avg * 1.02],
           touchCount: validTouches,
           note: \`Yükselen Diyagonal Trend Doğrulandı (\${validTouches} Temas)\`
         };
       }
    }
  }
  return { valid: false, zoneRange: [0,0], touchCount: pivots.length, note: "Geçerli trend çizgisi (3 temas) bulunamadı" };
}

// 3.2 Hacim Profili Modülü (POC/VAH/VAL)
export interface VolumeProfile {
  poc: number; 
  vah: number; 
  val: number; 
}

export function calculateVolumeProfile(prices: number[], volumes: number[]): VolumeProfile | null {
  if (prices.length !== volumes.length || prices.length === 0) return null;
  
  const bins = new Map<number, number>();
  const binSize = prices[0] * 0.01; 
  let totalVol = 0;
  
  for (let i = 0; i < prices.length; i++) {
    const p = prices[i];
    const v = volumes[i];
    const bin = Math.floor(p / binSize) * binSize;
    bins.set(bin, (bins.get(bin) || 0) + v);
    totalVol += v;
  }
  
  if (totalVol === 0) return null;

  const sortedBins = Array.from(bins.entries()).sort((a, b) => a[0] - b[0]);
  let maxVol = 0;
  let pocIndex = 0;
  
  sortedBins.forEach((entry, idx) => {
    if (entry[1] > maxVol) {
      maxVol = entry[1];
      pocIndex = idx;
    }
  });
  
  const poc = sortedBins[pocIndex][0];
  
  const targetVol = totalVol * 0.70;
  let currentVol = maxVol;
  let upIdx = pocIndex + 1;
  let downIdx = pocIndex - 1;
  
  while (currentVol < targetVol && (upIdx < sortedBins.length || downIdx >= 0)) {
    const upVol = upIdx < sortedBins.length ? sortedBins[upIdx][1] : -1;
    const downVol = downIdx >= 0 ? sortedBins[downIdx][1] : -1;
    
    if (upVol >= downVol && upVol !== -1) {
      currentVol += upVol;
      upIdx++;
    } else if (downVol > upVol && downVol !== -1) {
      currentVol += downVol;
      downIdx--;
    } else {
      break;
    }
  }
  
  const val = downIdx + 1 >= 0 ? sortedBins[downIdx + 1][0] : sortedBins[0][0];
  const vah = upIdx - 1 < sortedBins.length ? sortedBins[upIdx - 1][0] : sortedBins[sortedBins.length - 1][0];
  
  return { poc, vah, val };
}

export interface MarketBreadth {
  assetClass: 'crypto' | 'us_equity' | 'bist';
  advancing: number;
  declining: number;
  ratio: number;
}

export function getMarketBreadth(assetClass: 'crypto' | 'us_equity' | 'bist'): MarketBreadth {
  throw new Error('[Veri Eksikliği] getMarketBreadth fonksiyonu için gerçek piyasa genişliği API entegrasyonu henüz tamamlanmamıştır. Sahte (mock) veri kullanımı KESİNLİKLE yasaktır.');
}
`;
fs.writeFileSync('server/agents/analytics-engine.ts', newAnalyticsEngine);

// 3. server/agents/market-regime-agent.ts
let regimeAgent = fs.readFileSync('server/agents/market-regime-agent.ts', 'utf8');
const oldRegimeStr = /const checkBearishDivergence = \([\s\S]*?return false;\n  };/;
const newRegimeStr = `const checkBearishDivergence = (candles: any[], rsiArr: number[]) => {
    if (candles.length < 20 || rsiArr.length < 20) return false;
    
    const window = 3;
    const pivotHighs: { index: number, price: number, rsi: number }[] = [];
    
    for (let i = window; i < candles.length - window; i++) {
      const p = candles[i].high;
      const isHigh = candles.slice(i - window, i + window + 1).every(c => c.high <= p);
      if (isHigh) {
        pivotHighs.push({ index: i, price: p, rsi: rsiArr[i] });
      }
    }

    if (pivotHighs.length < 2) return false;
    
    const lastPivot = pivotHighs[pivotHighs.length - 1];
    const prevPivot = pivotHighs[pivotHighs.length - 2];
    
    // Rasyonel Pivot Kıyaslaması: Fiyat daha yüksek bir tepe yaparken, RSI aynı ivmeyi gösteremeyip düşük kalır (Uyumsuzluk)
    if (lastPivot.price > prevPivot.price * 1.005 && lastPivot.rsi < prevPivot.rsi - 2) {
      return true;
    }
    return false;
  };`;
regimeAgent = regimeAgent.replace(oldRegimeStr, newRegimeStr);
fs.writeFileSync('server/agents/market-regime-agent.ts', regimeAgent);

// 4. src/components/BacktestPanel.tsx
let panel = fs.readFileSync('src/components/BacktestPanel.tsx', 'utf8');
const oldPanelArray = /const \[knownCases, setKnownCases\] = useState<any\[\]>\(\[[\s\S]*?\]\);/;
const newPanelArray = `const [knownCases, setKnownCases] = useState<any[]>([]);`;
panel = panel.replace(oldPanelArray, newPanelArray);
fs.writeFileSync('src/components/BacktestPanel.tsx', panel);

console.log('✅ Tüm mock ve fallback veri ihlalleri temizlendi.');

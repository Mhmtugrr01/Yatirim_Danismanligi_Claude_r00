import { D, formatDec } from '../utils/math';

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
           note: `Yükselen Diyagonal Trend Doğrulandı (${validTouches} Temas)`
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

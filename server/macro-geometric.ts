import { getLiveAssetCandles } from './market-data';
import { findOperativeTrendlines, checkBOS } from './trendline-solver';

export interface MacroTrendResult {
  trend: 'BULLISH' | 'BEARISH' | 'RANGE';
  operativeBOS?: { detected: boolean; direction: 'LONG' | 'SHORT'; level: number };
}

export async function calculateMacroGeometricTrend(symbol: string, assetType: any): Promise<MacroTrendResult> {
  const result: MacroTrendResult = { trend: 'RANGE' };
  try {
    let candles: any[];
    if (symbol === 'USDT.D') {
      // Faz 2: Karar verisine sentetik USDT.D mumu sokulamaz. Doğrulanmış ham veri yoksa RANGE döner.
      return result;
    } else {
      candles = await getLiveAssetCandles({
        symbol,
        assetType,
        name: symbol,
        basePrice: 0,
        dailyVolumeMillions: 0,
        sectorOrCategory: 'Macro'
      }, '1d');
    }
    
    if (!candles || candles.length < 50) return result;
    
    const { operativeResistance, operativeSupport } = findOperativeTrendlines(candles, '1d');
    
    if (operativeResistance) {
       const bos = checkBOS(candles, operativeResistance, undefined, undefined, '1d');
       if (bos.detected && bos.direction === 'LONG') {
         result.trend = 'BULLISH';
         result.operativeBOS = { detected: true, direction: 'LONG', level: bos.level || operativeResistance.point2.price };
         return result;
       }
    }
    
    if (operativeSupport) {
       const bos = checkBOS(candles, operativeSupport, undefined, undefined, '1d');
       if (bos.detected && bos.direction === 'SHORT') {
         result.trend = 'BEARISH';
         result.operativeBOS = { detected: true, direction: 'SHORT', level: bos.level || operativeSupport.point2.price };
         return result;
       }
    }
    
    // If no recent breakout, look at the slope of the operative trendline
    if (operativeResistance && !operativeSupport) result.trend = 'BEARISH'; // Only resistance found -> Downtrend
    if (operativeSupport && !operativeResistance) result.trend = 'BULLISH'; // Only support found -> Uptrend
    
    return result;
  } catch (e) {
    return result;
  }
}

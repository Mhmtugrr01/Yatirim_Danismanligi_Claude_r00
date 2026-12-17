import { AssetType, Candle } from '../types';
import { getLiveAssetCandles, getMacroSnapshot, fetchWithBackoff, AssetDefinition } from '../market-data';
import yahoo from '../yahoo-client';

export interface LongTermCandidate {
  symbol: string;
  name: string;
  assetType: AssetType;
  currentPrice: number;
  score: number; // 0 to 2 based on secondary criteria
  criteria: {
    weeklyBaseBreakout: boolean; // Mandatory 1
    sustainedRelativeStrength: boolean; // Mandatory 2
    managementCommitment: boolean; // Secondary 1
    analystCoverageChange: boolean; // Secondary 2 (or Insider Buying for US)
  };
  details: {
    insiderBuyingInfo?: string;
    rsValue?: number;
    breakoutVolumeRatio?: number;
  };
  timestamp: number;
}

// In-memory cache for long-term candidates
let longTermCandidates: LongTermCandidate[] = [];

export function getLongTermCandidates(): LongTermCandidate[] {
  return longTermCandidates;
}

export async function runLongTermScan(universe: AssetDefinition[]) {
  console.log(`[Long-Term Agent] Starting isolated long-term candidate scan on ${universe.length} assets...`);
  const candidates: LongTermCandidate[] = [];
  
  // To avoid hitting API rate limits too hard, we might process in batches, but since this is a background task we can iterate.
  for (const asset of universe) {
    try {
      // 1. Fetch Weekly and Daily data
      const weeklyCandles = await getLiveAssetCandles(asset, '1w', 52).catch(() => []); // Need at least 26 weeks
      if (!weeklyCandles || weeklyCandles.length < 26) continue;

      const dailyCandles = await getLiveAssetCandles(asset, '1d', 90).catch(() => []); // ~12 weeks for RS
      if (!dailyCandles || dailyCandles.length < 60) continue;

      // Check Mandatory 1: 26-Week Base Breakout
      const wCandles26 = weeklyCandles.slice(-26, -1); // Exclude current week for base calculation
      const baseHigh = Math.max(...wCandles26.map(c => c.high));
      const baseLow = Math.min(...wCandles26.map(c => c.low));
      const currentPrice = weeklyCandles[weeklyCandles.length - 1].close;
      const currentVol = weeklyCandles[weeklyCandles.length - 1].volume;
      const avgVol26 = wCandles26.reduce((sum, c) => sum + c.volume, 0) / wCandles26.length;

      // Breakout: Current price is above or within 3% of the 26-week base high, AND volume is above average
      const isBreakingOut = currentPrice >= baseHigh * 0.97;
      const hasVolumeSurge = currentVol > avgVol26 * 1.1;

      if (!isBreakingOut || !hasVolumeSurge) continue;

      // Check Mandatory 2: Sustained Relative Strength (8-12 weeks)
      const price12WeeksAgo = dailyCandles[0].close;
      const return12w = (currentPrice - price12WeeksAgo) / price12WeeksAgo;
      
      let benchmarkReturn = 0.05; // Threshold for positive sustained trend
      let isSustainedRS = return12w > benchmarkReturn;

      if (!isSustainedRS) continue;

      let score = 0;
      let insiderInfo = '';
      let hasInsiderBuying = false;

      // Secondary Criteria for US Stocks: Insider Buying (SEC Form 4 Proxy via Yahoo)
      if (asset.assetType === 'us_stock') {
        try {
          const qs: any = await fetchWithBackoff(() => yahoo.quoteSummary(asset.symbol, { modules: ['netSharePurchaseActivity'] }), 2).catch(() => null);
          if (qs && qs.netSharePurchaseActivity) {
            const netShares = qs.netSharePurchaseActivity.netInfoShares;
            if (netShares > 0) {
              hasInsiderBuying = true;
              score += 1;
              insiderInfo = `Net Insider Buying: ${netShares} shares`;
            } else if (netShares < 0) {
              insiderInfo = `Net Insider Selling: ${netShares} shares`;
            }
          }
        } catch (e) {
          // Ignore
        }
      }

      candidates.push({
        symbol: asset.symbol,
        name: asset.name,
        assetType: asset.assetType,
        currentPrice,
        score,
        criteria: {
          weeklyBaseBreakout: true,
          sustainedRelativeStrength: true,
          managementCommitment: false,
          analystCoverageChange: hasInsiderBuying
        },
        details: {
          insiderBuyingInfo: insiderInfo,
          rsValue: +(return12w * 100).toFixed(2),
          breakoutVolumeRatio: +(currentVol / Math.max(1, avgVol26)).toFixed(2)
        },
        timestamp: Date.now()
      });
      
      console.log(`[Long-Term Agent] 🎯 Found valid candidate: ${asset.symbol}`);
    } catch (e) {
      // Gracefully skip assets without complete historical data
    }
  }

  // Sort by score and RS
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.details.rsValue || 0) - (a.details.rsValue || 0);
  });

  longTermCandidates = candidates;
  console.log(`[Long-Term Agent] ✅ Scan complete. Found ${candidates.length} canonical candidates.`);
  return candidates;
}

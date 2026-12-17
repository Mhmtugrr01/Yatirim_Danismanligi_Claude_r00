import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AssetDefinition, getLiveAssetCandles, getLastCandleProvider, getMacroSnapshot, getUsdTryRate } from '../market-data';
import { evaluateMTF, calculateEntryAndTargets, calculateHistoricalSimilarity, calculateEMA, calculateATR } from '../quant-engine';
import { evaluatePullbackVsReversal } from '../quant-engine.dpm';
import { evaluateFundamentalVeto } from './fundamental-veto-agent';
import { getTopSocialEndorsements } from './social-agent';
import { SignalOpportunity } from '../types';
import { generateWithRetry } from '../utils/zod-helper';
import { executeCanonicalScanPipeline, canonicalOpportunityToSignalOpportunity, AssetCandleBundle } from '../geometry/canonical-scan-pipeline';

let genAIInstance: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI | null {
  if (!genAIInstance && process.env.GEMINI_API_KEY) {
    try {
      genAIInstance = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });
    } catch {
      genAIInstance = null;
    }
  }
  return genAIInstance;
}

/**
 * Helper to validate Late Entry (Missed Train) Logic (R01-FINAL Section 8.2)
 */
export function validateLateEntryProgress(
  direction: 'LONG' | 'SHORT',
  idealEntry: number,
  currentPrice: number,
  t1Price: number,
  maxTolerance: number = 0.65
): { passed: boolean; progressTowardsT1: number; isLateEntry: boolean; penalty: number; rejectionReason?: string } {
  const totalT1Distance = Math.abs(t1Price - idealEntry);
  const progressTowardsT1 = totalT1Distance > 0
    ? (direction === 'LONG' ? (currentPrice - idealEntry) / totalT1Distance : (idealEntry - currentPrice) / totalT1Distance)
    : 0;

  // Fiyat T1'i tamamen geçmişse (%100+) fırsat kaçmıştır
  if (progressTowardsT1 >= 1.0) {
    return {
      passed: false,
      progressTowardsT1,
      isLateEntry: true,
      penalty: 50,
      rejectionReason: `Fırsat Kaçtı: Fiyat hedef (T1) seviyesini tamamen aşmış (%${(progressTowardsT1 * 100).toFixed(0)}).`
    };
  }

  // %65 - %99 arası ise LATE ENTRY (geç giriş): Veto edilmez, pozisyon boyutu / skor cezalandırılır
  if (progressTowardsT1 > maxTolerance) {
    return {
      passed: true,
      progressTowardsT1,
      isLateEntry: true,
      penalty: 25,
      rejectionReason: `Geç Giriş (Late Entry): Fiyat hedefin %${(progressTowardsT1 * 100).toFixed(0)}'ine ulaştı. Risk/Ödül cezası uygulandı.`
    };
  }

  return {
    passed: true,
    progressTowardsT1,
    isLateEntry: false,
    penalty: 0
  };
}

/**
 * Orchestrator (CEO Agent)
 * FAZ 10 Canonical Integration:
 * Directs decision authority EXCLUSIVELY to the canonical scan pipeline
 * (Verified closed candles -> Canonical Pivots -> Outer Envelope -> Breakout Ledger ->
 *  M15 confirmation -> Canonical Score -> Canonical Stop -> Canonical Targets & R:R -> MTF Context).
 * Legacy pattern heuristics are fully deprecated from production opportunity decision authority.
 */
/**
 * Builds an authentic multi-timeframe candle bundle for an asset.
 */
export async function buildAssetCandleBundle(asset: AssetDefinition): Promise<AssetCandleBundle | null> {
  // Step 0: Volume Filter (Section 3: Liquidity Threshold)
  if (asset.dailyVolumeMillions < 10 && asset.assetType !== 'bist') {
    return null;
  }

  // Step 1: Sequential Candlestick Ingestion (Closed candles only - Section 8.2)
  const weeklyCandles = await getLiveAssetCandles(asset, '1w', 260);
  const dailyCandles = await getLiveAssetCandles(asset, '1d', 500);
  const h4Candles = await getLiveAssetCandles(asset, '4h', 750);
  const h1Candles = await getLiveAssetCandles(asset, '1h', 1000);

  // Map asset type to canonical assetClass
  const assetClassMap: Record<string, "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY"> = {
    crypto: "CRYPTO",
    us_stock: "US_EQUITY",
    bist: "BIST",
    commodity: "COMMODITY"
  };
  const assetClass = assetClassMap[asset.assetType] || "CRYPTO";

  const fallbackProvider = assetClass === "CRYPTO" ? "Binance Spot Klines" : "Yahoo Finance Chart";

  return {
    symbol: asset.symbol,
    name: asset.name,
    assetClass,
    datasets: {
      "1w": weeklyCandles as any,
      "1d": dailyCandles as any,
      "4h": h4Candles as any,
      "1h": h1Candles as any
    },
    sourceProviders: {
      "1w": getLastCandleProvider(asset.symbol, "1w") || fallbackProvider,
      "1d": getLastCandleProvider(asset.symbol, "1d") || fallbackProvider,
      "4h": getLastCandleProvider(asset.symbol, "4h") || fallbackProvider,
      "1h": getLastCandleProvider(asset.symbol, "1h") || fallbackProvider
    },
    fetchedAt: Date.now()
  };
}

export async function analyzeAssetOrchestrated(asset: AssetDefinition): Promise<{
  passed: boolean;
  opportunity?: SignalOpportunity;
  rejectionReason?: string;
  stageDropped?: 'VOLUME' | 'MTF_MISMATCH' | 'MANDATORY_CRITERIA' | 'FUNDAMENTAL_VETO' | 'LOW_POTENTIAL_RETURN' | 'CANONICAL_SCAN';
}> {
  const bundle = await buildAssetCandleBundle(asset);
  if (!bundle) {
    return {
      passed: false,
      rejectionReason: `Günlük işlem hacmi ($${asset.dailyVolumeMillions}M) minimum $10M likidite eşiğinin altında.`,
      stageDropped: 'VOLUME'
    };
  }

  // Execute single canonical scan pipeline in TEST/QUERY mode so it does not overwrite production full-scan evidence
  const pipelineResult = await executeCanonicalScanPipeline([bundle], {
    environment: "production",
    scanType: "TEST"
  });

  if (pipelineResult.curatedTop10.length > 0) {
    const canonicalOpp = pipelineResult.curatedTop10[0];
    const signalOpp = canonicalOpportunityToSignalOpportunity(canonicalOpp, asset.assetType, {
      origin: 'ORACLE_DEEP_DIVE',
      scanId: pipelineResult.scanId,
      scanCompletedAt: pipelineResult.completedAt
    });
    return {
      passed: true,
      opportunity: signalOpp
    };
  }

  // Find exact stage dropped and reason from pipeline audit trail
  const assetAudit = pipelineResult.stageAuditTrail.filter(a => a.symbol === asset.symbol && a.status === "REJECTED");
  const lastRejection = assetAudit.length > 0 ? assetAudit[assetAudit.length - 1] : null;

  let stageDropped: 'VOLUME' | 'MTF_MISMATCH' | 'MANDATORY_CRITERIA' | 'FUNDAMENTAL_VETO' | 'LOW_POTENTIAL_RETURN' | 'CANONICAL_SCAN' = 'MANDATORY_CRITERIA';
  if (lastRejection) {
    if (lastRejection.stage === 'DATA_READY' || lastRejection.stage === 'TF_ANALYZED') {
      stageDropped = 'CANONICAL_SCAN';
    } else if (lastRejection.stage === 'MTF_APPROVED') {
      stageDropped = 'MTF_MISMATCH';
    } else if (lastRejection.stage === 'T2_REMAINING_POTENTIAL_GTE_10' || lastRejection.stage === 'T2_RR_GTE_1_5') {
      stageDropped = 'LOW_POTENTIAL_RETURN';
    } else {
      stageDropped = 'MANDATORY_CRITERIA';
    }
  }

  return {
    passed: false,
    rejectionReason: lastRejection?.reason || 'Canonical kırılım ve H1 teyit kriterleri karşılanmadı.',
    stageDropped
  };
}

/**
 * Legacy Shadow Comparator (Strictly preserved for comparison only, isolated from production authority - FAZ H)
 */
export async function analyzeAssetOrchestratedLegacy(asset: AssetDefinition): Promise<any> {
  const weeklyCandles = await getLiveAssetCandles(asset, '1w', 250);
  const dailyCandles = await getLiveAssetCandles(asset, '1d', 500);
  const h4Candles = await getLiveAssetCandles(asset, '4h', 500);
  const h1Candles = await getLiveAssetCandles(asset, '1h', 1000);
  const mtf = evaluateMTF(weeklyCandles, dailyCandles.slice(-60), h4Candles, h1Candles, []);
  return { mtf };
}

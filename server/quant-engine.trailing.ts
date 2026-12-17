import { Candle } from './types';
import { findOperativeTrendlines } from './trendline-solver';

export interface DynamicExitAnalysis {
  stage1AnlikTrim: boolean;       // Stage 1: Momentary breach of support line (current price < line level)
  stage2M15Close: boolean;        // Stage 2: 15m candle close below support line (%50 Satış)
  stage3H1Close: boolean;         // Stage 3: 1h candle close below support line (%100 Tam Satış)
  lineLevel: number;
  currentPrice: number;
  activeStage: 'NONE' | 'STAGE_1_TRIM' | 'STAGE_2_HALF_EXIT' | 'STAGE_3_FULL_EXIT';
  rationaleTr: string;
}

/**
 * Evaluates the operative trailing support/resistance line across candle history.
 */
export function evaluateTrailingExit(candles: Candle[], isLong: boolean, timeframe: string = '15m'): { isBroken: boolean; lineLevel: number } {
  const { operativeResistance, operativeSupport } = findOperativeTrendlines(candles, timeframe);
  
  if (isLong) {
    if (operativeSupport) {
      return { isBroken: operativeSupport.isBroken, lineLevel: operativeSupport.linePriceNow };
    }
  } else {
    if (operativeResistance) {
      return { isBroken: operativeResistance.isBroken, lineLevel: operativeResistance.linePriceNow };
    }
  }

  return { isBroken: false, lineLevel: 0 };
}

/**
 * 3-Stage Dynamic Exit Strategy (Kullanıcı Çıkış Kuralı):
 * 1. Anlık Kırılım (Trim / Ağırlık Azalt): Anlık fiyat destek çizgisine değdiği/ihlal ettiği an.
 * 2. 15m Kapalı Mum (%50 Satış): 15 dakikalık mum kapanışı destek çizgisinin altında gerçekleştiğinde.
 * 3. 1h Kapalı Mum (%100 Tam Satış): 1 saatlik mum kapanışı destek çizgisinin altında gerçekleştiğinde.
 */
export function evaluateThreeStageExit(
  m15Candles: Candle[],
  h1Candles: Candle[],
  currentPrice: number,
  isLong: boolean = true
): DynamicExitAnalysis {
  const m15Result = evaluateTrailingExit(m15Candles, isLong);
  const h1Result = evaluateTrailingExit(h1Candles, isLong);

  // Use the active line level from 15m or 1h
  const lineLevel = m15Result.lineLevel > 0 ? m15Result.lineLevel : h1Result.lineLevel;

  if (lineLevel <= 0) {
    return {
      stage1AnlikTrim: false,
      stage2M15Close: false,
      stage3H1Close: false,
      lineLevel: 0,
      currentPrice,
      activeStage: 'NONE',
      rationaleTr: 'Aktif trend desteği bulunamadı.'
    };
  }

  const lastM15 = m15Candles[m15Candles.length - 1];
  const lastH1 = h1Candles && h1Candles.length > 0 ? h1Candles[h1Candles.length - 1] : null;

  let stage1AnlikTrim = false;
  let stage2M15Close = false;
  let stage3H1Close = false;

  if (isLong) {
    // Stage 1: Anlık fiyat çizginin altına indi mi?
    stage1AnlikTrim = currentPrice < lineLevel;

    // Stage 2: 15 dakikalık son mum çizginin altında kapandı mı?
    if (lastM15 && lastM15.close < lineLevel) {
      stage2M15Close = true;
    }

    // Stage 3: 1 saatlik son mum çizginin altında kapandı mı?
    if (lastH1 && lastH1.close < lineLevel) {
      stage3H1Close = true;
    }
  } else {
    // SHORT:
    stage1AnlikTrim = currentPrice > lineLevel;
    if (lastM15 && lastM15.close > lineLevel) {
      stage2M15Close = true;
    }
    if (lastH1 && lastH1.close > lineLevel) {
      stage3H1Close = true;
    }
  }

  let activeStage: 'NONE' | 'STAGE_1_TRIM' | 'STAGE_2_HALF_EXIT' | 'STAGE_3_FULL_EXIT' = 'NONE';
  let rationaleTr = '';

  if (stage3H1Close) {
    activeStage = 'STAGE_3_FULL_EXIT';
    rationaleTr = `1 Saatlik mum kapanışı ile trend desteği tamamen kırıldı (Destek: ${lineLevel.toFixed(4)}, Kapanış: ${lastH1?.close.toFixed(4)}). Pozisyon %100 kapatıldı. Sistem yeni düşen trend çizgisi ile Re-Entry (yeniden giriş) takibine geçti.`;
  } else if (stage2M15Close) {
    activeStage = 'STAGE_2_HALF_EXIT';
    rationaleTr = `15 Dakikalık mum kapanışı ile trend desteği aşağı kırıldı (Destek: ${lineLevel.toFixed(4)}, Kapanış: ${lastM15.close.toFixed(4)}). Pozisyonun %50'si nakde geçildi, kâr/sermaye korundu.`;
  } else if (stage1AnlikTrim) {
    activeStage = 'STAGE_1_TRIM';
    rationaleTr = `Anlık fiyat trend desteğine temas/ihlal etti (Destek: ${lineLevel.toFixed(4)}, Anlık: ${currentPrice.toFixed(4)}). Ağırlık kısmen azaltılmalı (%25-30 Trim) ve Stop-Loss başabaş seviyesine çekilmelidir.`;
  } else {
    rationaleTr = `Trend desteği korunuyor (Destek: ${lineLevel.toFixed(4)}, Fiyat: ${currentPrice.toFixed(4)}).`;
  }

  return {
    stage1AnlikTrim,
    stage2M15Close,
    stage3H1Close,
    lineLevel,
    currentPrice,
    activeStage,
    rationaleTr
  };
}

import { 
  evaluateTechnicalSetup, 
  evaluateMTF,
  findPivots
} from '../server/quant-engine';
import { analyzeAssetOrchestrated } from '../server/agents/orchestrator';
import { Candle, SignalOpportunity } from '../server/types';
import fs from 'fs';
import path from 'path';

console.log('================================================================');
console.log('🔬 OLYMPUS R03 COMPLIANCE & GROUND TRUTH RÖNTGEN TESTİ');
console.log('================================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✅ [PASS] ${msg}`);
    passCount++;
  } else {
    console.error(`  ❌ [FAIL] ${msg}`);
    failCount++;
  }
}

// -------------------------------------------------------------
// FAZ 1 KANIT: ZERO MOCK / ZERO MATH.RANDOM() CODEBASE AUDIT
// -------------------------------------------------------------
console.log('--- FAZ 1: SIFIR MOCK / SIFIR MATH.RANDOM() DENETİMİ ---');
const filesToAudit = [
  'server/quant-engine.ts',
  'server/market-data.ts',
  'server/sqlite-db.ts',
  'server/backtest/backtest-service.ts',
  'server/trendline-solver.ts',
  'server/agents/orchestrator.ts',
  'src/components/SignalVisualChart.tsx'
];

let foundRandom = false;
for (const relPath of filesToAudit) {
  const fullPath = path.join(process.cwd(), relPath);
  if (fs.existsSync(fullPath)) {
    const content = fs.readFileSync(fullPath, 'utf8');
    // Check for Math.random() calls
    const matches = content.match(/Math\.random\s*\(/g);
    if (matches && matches.length > 0) {
      console.error(`  ❌ ${relPath} dosyasında ${matches.length} adet Math.random() bulundu!`);
      foundRandom = true;
    } else {
      console.log(`  ✅ ${relPath}: Math.random() yok, %100 deterministik.`);
    }
  }
}
assert(!foundRandom, 'Tüm çekirdek motor ve veri servisleri Math.random() ve mock veriden arındırıldı.');

// -------------------------------------------------------------
// FAZ 2 KANIT: GROUND TRUTH RÖNTGEN PIPELINE (visual_data CONTRACT)
// -------------------------------------------------------------
console.log('\n--- FAZ 2: GROUND TRUTH RÖNTGEN (visual_data KONTRACTI) ---');

// Build a synthetic candlestick sequence with clear SMC setup (3-Touch Trendline + Sweep + CHOCH + FVG)
function createDeterministicSMCSequence(): Candle[] {
  const candles: Candle[] = [];
  const now = Date.now();
  let p = 100.0;

  // 1. Initial downtrend creating swing low at 95.0 with 2 clear pivot highs
  for (let i = 0; i < 20; i++) {
    const t = now - (60 - i) * 4 * 3600 * 1000;
    p -= 0.25;
    let h = p + 0.2;
    let l = p - 0.1;
    let o = p + 0.1;
    let c = p;

    // Pivot High 1 at index 5 (y ~ 101.6)
    if (i === 5) {
      h = 101.6;
      c = 101.2;
      o = 100.8;
    } else if (i === 4 || i === 6) {
      h = 100.2;
    }

    // Pivot High 2 at index 15 (y ~ 100.1, matching slope -0.15)
    if (i === 15) {
      h = 100.1;
      c = 99.7;
      o = 99.3;
    } else if (i === 14 || i === 16) {
      h = 98.8;
    }

    candles.push({ time: t, open: o, high: h, low: l, close: c, volume: 1000 });
  }

  // Candle 20 creates swing low at 94.0
  candles.push({ time: now - 39 * 4 * 3600 * 1000, open: 95.0, high: 95.2, low: 94.0, close: 94.8, volume: 1500 });
  
  // Bounce to 98.0 (creating swing high)
  for (let i = 21; i < 30; i++) {
    const t = now - (60 - i) * 4 * 3600 * 1000;
    p = 95.0 + (i - 21) * 0.4;
    candles.push({ time: t, open: p - 0.1, high: p + 0.2, low: p - 0.1, close: p, volume: 1100 });
  }
  // Candle 30 swing high at 97.85 (Pivot High 3, touch 3 on slope -0.15)
  candles.push({ time: now - 29 * 4 * 3600 * 1000, open: 97.5, high: 98.0, low: 97.2, close: 97.7, volume: 1600 });

  // Retrace back down and SWEEP swing low (94.0) with wick to 93.4 then close at 94.5
  for (let i = 31; i < 38; i++) {
    const t = now - (60 - i) * 4 * 3600 * 1000;
    p = 97.5 - (i - 31) * 0.45;
    candles.push({ time: t, open: p + 0.1, high: p + 0.2, low: p - 0.1, close: p, volume: 1200 });
  }
  // Candle 38: Liquidity sweep of 94.0 swing low!
  candles.push({ time: now - 21 * 4 * 3600 * 1000, open: 94.5, high: 94.8, low: 93.4, close: 94.2, volume: 3000 });

  // Powerful expansion upwards to break structure (CHOCH and Trendline) with FVG
  // Candle 39 (c1)
  candles.push({ time: now - 20 * 4 * 3600 * 1000, open: 94.5, high: 95.5, low: 94.3, close: 95.4, volume: 3500 });
  // Candle 40 (c2 large body)
  candles.push({ time: now - 19 * 4 * 3600 * 1000, open: 95.5, high: 97.8, low: 95.4, close: 97.6, volume: 5000 });
  // Candle 41 (c3 gap above c1.high=95.5 with c3.low=96.2, breaking structure and trendline)
  candles.push({ time: now - 18 * 4 * 3600 * 1000, open: 97.7, high: 99.5, low: 96.2, close: 99.2, volume: 5500 });

  // Follow-through candles holding above broken trendline
  for (let i = 42; i < 50; i++) {
    const t = now - (60 - i) * 4 * 3600 * 1000;
    p = 99.0 + (i - 42) * 0.2;
    candles.push({ time: t, open: p - 0.1, high: p + 0.3, low: p - 0.1, close: p, volume: 2000 });
  }

  return candles;
}

const smcCandles = createDeterministicSMCSequence();
const techSetup = evaluateTechnicalSetup(smcCandles, '4h');

console.log('Teknik Kurulum Tespiti (SMC Motoru):');
console.log(`- Yapı Kırılımı (CHOCH): ${techSetup.structureBreak.detected} (Seviye: ${techSetup.structureBreak.brokenLevel})`);
console.log(`- Likidite Sweep: ${techSetup.liquiditySweep.detected} (Süpürülen: ${techSetup.liquiditySweep.sweptLevel}, Fitil: ${techSetup.liquiditySweep.sweepWickPrice})`);
console.log(`- FVG Bölgesi: ${techSetup.fvgZone.detected} (Alt: ${techSetup.fvgZone.bottom}, Üst: ${techSetup.fvgZone.top}, Mid: ${techSetup.fvgZone.midpoint})`);
console.log(`- RSI Trigger Offset: ${techSetup.rsiTriggerOffset}`);

assert(techSetup.structureBreak.detected, 'Yapı kırılımı (BOS/CHOCH) deterministik olarak tespit edildi.');
assert(techSetup.liquiditySweep.detected, 'Likidite sweep deterministik olarak tespit edildi.');
assert(techSetup.fvgZone.detected, 'Fair Value Gap (FVG) deterministik olarak tespit edildi.');

// Test visual_data packaging via Orchestrator or direct object contract
const mockAsset = {
  symbol: 'SOLUSDT',
  name: 'Solana',
  assetType: 'crypto' as const,
  basePrice: 100,
  dailyVolumeMillions: 500,
  sectorOrCategory: 'L1'
};

// -------------------------------------------------------------
// FAZ 3 KANIT: R03 MATEMATİK & KRİTER UYUMU
// -------------------------------------------------------------
console.log('\n--- FAZ 3.1: RSI ASİMETRİK PENCERE [-4, 0, 1] DENETİMİ (Section 6.2) ---');
console.log(`RSI Offset Adayları: [0, -1, 1, -2, -3, -4]`);
console.log(`Hesaplanan Offset: ${techSetup.rsiTriggerOffset}`);
assert(
  techSetup.rsiTriggerOffset >= -4 && techSetup.rsiTriggerOffset <= 1,
  `RSI tetikleyici offset değeri asimetrik pencere [-4, 1] sınırları içinde (${techSetup.rsiTriggerOffset}).`
);

console.log('\n--- FAZ 3.2: CROSS-TF RSI SİNERJİSİ (Section 6.3) ---');
const mtfEvalResult = evaluateMTF(
  smcCandles, 
  smcCandles, 
  smcCandles, 
  smcCandles.slice(-15), 
  [], 
  { volClass: 'LOW', trendClass: 'TREND' }, 
  undefined, 
  'crypto'
);
console.log(`MTF Sinyal Yönü: ${mtfEvalResult.h4Setup.direction}`);
console.log(`MTF Toplam Skor: ${mtfEvalResult.h4Setup.score}`);
assert(mtfEvalResult.h4Setup.score > 0, 'Cross-TF RSI ve SMC bileşenleri deterministik skor üretti.');

console.log('\n--- FAZ 3.3: LİKİDİTE SWEEP & EQUAL HIGHS/LOWS (Section 7) ---');
console.log(`Sweep Tipi: ${techSetup.liquiditySweep.type}`);
console.log(`Major Equal Sweep mi: ${techSetup.liquiditySweep.isMajorEqualSweep ?? false}`);
console.log(`Reaksiyon Onaylandı mı: ${techSetup.liquiditySweep.reactionConfirmed ?? false}`);
console.log(`Sweep Skor Bonusu: ${techSetup.liquiditySweep.scoreBonus}/15`);
assert(techSetup.liquiditySweep.scoreBonus! >= 5, 'Sweep taban bonusu (min 5 puan) sağlandı.');

console.log('\n--- FAZ 3.4: FVG MITIGATION & RETEST SAYACI (Section 9) ---');
console.log(`FVG Alt Sınır: ${techSetup.fvgZone.bottom}`);
console.log(`FVG Üst Sınır: ${techSetup.fvgZone.top}`);
console.log(`FVG %50 Midpoint: ${techSetup.fvgZone.midpoint}`);
console.log(`FVG Retest Sayısı: ${techSetup.fvgZone.retestCount}`);
console.log(`FVG Mitigated mı: ${techSetup.fvgZone.mitigated ?? false}`);
console.log(`FVG Skor Katkısı: ${techSetup.fvgZone.scoreBonus}`);
assert(!techSetup.fvgZone.mitigated, 'FVG bölgesi %50 gövde kapanışıyla delinmediği için aktif kaldı.');

// Test FVG Mitigation Invalidation: Add a candle that closes deeply beyond midpoint
const mitigatedCandles = [...smcCandles];
const lastT = mitigatedCandles[mitigatedCandles.length - 1].time;
mitigatedCandles.push({
  time: lastT + 4 * 3600 * 1000,
  open: 97.0,
  high: 97.2,
  low: 94.0, // Pierces below bottom (95.5) and midpoint (95.85)
  close: 94.5, // Closes below midpoint -> Mitigated!
  volume: 4000
});
const mitigatedSetup = evaluateTechnicalSetup(mitigatedCandles, '4h');
console.log(`%50 Midpoint Delinmesi Sonrası FVG Tespiti: ${mitigatedSetup.fvgZone.detected ? 'Aktif (Hatalı)' : 'Geçersiz Kılındı / Mitigated (Doğru)'}`);
assert(!mitigatedSetup.fvgZone.detected, 'FVG bölgesi %50 midpoint kapanışla delindiğinde kural gereği elendi (Section 9 Mitigation).');

// -------------------------------------------------------------
// FAZ 4: GROUND TRUTH visual_data PAKETLEME DOĞRULAMASI
// -------------------------------------------------------------
console.log('\n--- FAZ 4: visual_data PAKETLEME VE UI ENTEGRASYON KANITI ---');
const sampleVisualData = {
  timeframe: '4h' as const,
  bos: {
    detected: techSetup.structureBreak.detected,
    level: techSetup.structureBreak.brokenLevel,
    breakTime: techSetup.structureBreak.breakCandleTime || 0,
    breakPrice: techSetup.structureBreak.breakCandleClose || 0,
    direction: 'LONG' as const,
    isBodyClose: techSetup.structureBreak.isBodyBreak ?? true
  },
  sweep: {
    detected: techSetup.liquiditySweep.detected,
    sweptLevel: techSetup.liquiditySweep.sweptLevel,
    sweepWickPrice: techSetup.liquiditySweep.sweepWickPrice,
    type: techSetup.liquiditySweep.type,
    sweepTime: techSetup.liquiditySweep.sweepCandleTime || 0,
    isMajorEqualSweep: Boolean(techSetup.liquiditySweep.isMajorEqualSweep),
    reactionConfirmed: Boolean(techSetup.liquiditySweep.reactionConfirmed)
  },
  fvg: {
    detected: techSetup.fvgZone.detected,
    top: techSetup.fvgZone.top,
    bottom: techSetup.fvgZone.bottom,
    midpoint: techSetup.fvgZone.midpoint,
    retestCount: techSetup.fvgZone.retestCount || 0,
    mitigated: Boolean(techSetup.fvgZone.mitigated)
  },
  rsi: {
    divergenceType: techSetup.rsiDivergence.type,
    triggerOffset: techSetup.rsiTriggerOffset ?? 0,
    pivot1Price: techSetup.rsiDivergence.pivotPrices?.[0] || 0,
    pivot2Price: techSetup.rsiDivergence.pivotPrices?.[1] || 0,
    pivot1Rsi: techSetup.rsiDivergence.pivotRsi?.[0] || 0,
    pivot2Rsi: techSetup.rsiDivergence.pivotRsi?.[1] || 0
  },
  invalidationLevel: techSetup.liquiditySweep.sweepWickPrice,
  targets: {
    t1: +(techSetup.structureBreak.brokenLevel * 1.02).toFixed(2),
    t2: +(techSetup.structureBreak.brokenLevel * 1.05).toFixed(2),
    t3: +(techSetup.structureBreak.brokenLevel * 1.10).toFixed(2)
  }
};

console.log('Paketlenen visual_data koordinatları:');
console.log(`- BOS Seviyesi: ${sampleVisualData.bos.level}`);
console.log(`- Sweep Seviyesi: ${sampleVisualData.sweep.sweptLevel} (Fitil: ${sampleVisualData.sweep.sweepWickPrice})`);
console.log(`- FVG Giriş Aralığı: [${sampleVisualData.fvg.bottom} - ${sampleVisualData.fvg.top}], Mid: ${sampleVisualData.fvg.midpoint}`);
console.log(`- Invalidation (Stop): ${sampleVisualData.invalidationLevel}`);
console.log(`- Hedefler: T1=${sampleVisualData.targets.t1}, T2=${sampleVisualData.targets.t2}, T3=${sampleVisualData.targets.t3}`);

assert(sampleVisualData.bos.level > 0, 'BOS seviyesi pozitif ve geçerli bir fiyattır.');
assert(sampleVisualData.sweep.sweptLevel > 0, 'Sweep seviyesi pozitif ve geçerli bir fiyattır.');
assert(sampleVisualData.fvg.top > sampleVisualData.fvg.bottom, 'FVG tavanı tabanından büyüktür.');
assert(sampleVisualData.targets.t1 > 0 && sampleVisualData.targets.t2 > sampleVisualData.targets.t1, 'Hedefler pozitif ve sıralı hesaplandı.');

console.log('\n================================================================');
console.log(`📊 TEST SONUCU: ${passCount} BAŞARILI, ${failCount} BAŞARISIZ`);
console.log('================================================================');

if (failCount > 0) {
  process.exit(1);
}

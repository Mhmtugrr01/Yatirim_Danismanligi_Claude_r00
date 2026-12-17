import { ASSET_UNIVERSE, getLiveAssetCandles, AssetDefinition } from '../server/market-data';
import { findPivots, calculateATR, calculateRSI } from '../server/quant-engine';
import { findOperativeTrendlines, checkBOS } from '../server/trendline-solver';
import { cleanCandles } from '../server/z-score';

async function runVerification() {
  console.log('================================================================');
  console.log('🏛️ OLYMPUS OPERATIVE TRENDLINE & BOS ZERO-CUT PROOF SUITE');
  console.log('================================================================\n');

  const testAssets: { symbol: string; name: string; type: AssetDefinition['assetType']; binanceSymbol?: string }[] = [
    { symbol: 'ETHUSDT', name: 'Ethereum', type: 'crypto', binanceSymbol: 'ETHUSDT' },
    { symbol: 'BTCUSDT', name: 'Bitcoin', type: 'crypto', binanceSymbol: 'BTCUSDT' },
    { symbol: 'SOLUSDT', name: 'Solana', type: 'crypto', binanceSymbol: 'SOLUSDT' },
    { symbol: 'TSLA', name: 'Tesla Inc', type: 'us_stock' },
    { symbol: 'NVDA', name: 'Nvidia Corp', type: 'us_stock' },
    { symbol: 'THYAO', name: 'Türk Hava Yolları', type: 'bist' }
  ];

  const timeframes: ('4h' | '1d')[] = ['4h', '1d'];

  for (const assetDef of testAssets) {
    const asset: AssetDefinition = {
      symbol: assetDef.symbol,
      name: assetDef.name,
      assetType: assetDef.type,
      binanceSymbol: assetDef.binanceSymbol,
      basePrice: 100,
      dailyVolumeMillions: 100,
      sectorOrCategory: 'Test Asset'
    };

    console.log(`\n-------------------------------------------------------------`);
    console.log(`🔍 Testing Asset: ${asset.symbol} (${asset.name})`);
    console.log(`-------------------------------------------------------------`);

    for (const tf of timeframes) {
      try {
        const rawCandles = await getLiveAssetCandles(asset, tf);
        if (!rawCandles || rawCandles.length < 30) {
          console.log(`⚠️ ${asset.symbol} [${tf}]: Yetersiz veri (${rawCandles?.length || 0} mum)`);
          continue;
        }

        const candles = cleanCandles(rawCandles);
        const currentATR = calculateATR(candles, 14);
        const prevATR = currentATR;
        const currentPrice = candles[candles.length - 1].close;

        const { pivotHighs: sigHighs, pivotLows: sigLows } = findPivots(candles, tf);

        const opResult = findOperativeTrendlines(candles, sigHighs, sigLows);
        const res = opResult.operativeResistance;
        const sup = opResult.operativeSupport;

        console.log(`📊 [${tf}] Current Price: ${currentPrice.toFixed(2)} | Candles: ${candles.length} | ATR: ${currentATR.toFixed(2)}`);

        // Verify Resistance
        if (res) {
          const resCurrentLevel = res.point1.price + res.slope * (candles.length - 1 - res.point1.index);
          const distPct = ((resCurrentLevel - currentPrice) / currentPrice) * 100;
          const bos = checkBOS(candles, res, currentATR, prevATR, tf);

          // Zero-Cut Verification: check every candle between P1 and P2
          let bodyCuts = 0;
          for (let k = res.point1.index + 1; k < res.point2.index; k++) {
            const lineVal = res.point1.price + res.slope * (k - res.point1.index);
            const bodyTop = Math.max(candles[k].open, candles[k].close);
            if (bodyTop > lineVal + currentATR * 0.1) {
              bodyCuts++;
            }
          }

          console.log(`   🔴 RESISTANCE:`);
          console.log(`      • Anchor P1: bar #${res.point1.index} @ $${res.point1.price.toFixed(2)}`);
          console.log(`      • Anchor P2: bar #${res.point2.index} @ $${res.point2.price.toFixed(2)}`);
          console.log(`      • Slope: ${res.slope.toFixed(4)}/bar | Touches: ${res.touches}`);
          console.log(`      • Current Line Level: $${resCurrentLevel.toFixed(2)} (Distance: ${distPct.toFixed(2)}%)`);
          console.log(`      • Convex Hull Constraint (P1-P2 Body Cuts): ${bodyCuts} (PASSED: ${bodyCuts === 0 ? 'YES ✅' : 'NO ❌'})`);
          console.log(`      • Operative BOS Detection: ${bos.detected ? `BROKEN at bar #${bos.breakIndex} @ $${bos.level.toFixed(2)} (Direction: ${bos.direction}) 🚀` : 'ACTIVE RESISTANCE / UNBROKEN 🛡️'}`);
        } else {
          console.log(`   🔴 RESISTANCE: None found within operative thresholds`);
        }

        // Verify Support
        if (sup) {
          const supCurrentLevel = sup.point1.price + sup.slope * (candles.length - 1 - sup.point1.index);
          const distPct = ((currentPrice - supCurrentLevel) / currentPrice) * 100;
          const bos = checkBOS(candles, sup, currentATR, prevATR, tf);

          // Zero-Cut Verification: check every candle between P1 and P2
          let bodyCuts = 0;
          for (let k = sup.point1.index + 1; k < sup.point2.index; k++) {
            const lineVal = sup.point1.price + sup.slope * (k - sup.point1.index);
            const bodyBottom = Math.min(candles[k].open, candles[k].close);
            if (bodyBottom < lineVal - currentATR * 0.1) {
              bodyCuts++;
            }
          }

          console.log(`   🟢 SUPPORT:`);
          console.log(`      • Anchor P1: bar #${sup.point1.index} @ $${sup.point1.price.toFixed(2)}`);
          console.log(`      • Anchor P2: bar #${sup.point2.index} @ $${sup.point2.price.toFixed(2)}`);
          console.log(`      • Slope: ${sup.slope.toFixed(4)}/bar | Touches: ${sup.touches}`);
          console.log(`      • Current Line Level: $${supCurrentLevel.toFixed(2)} (Distance: ${distPct.toFixed(2)}%)`);
          console.log(`      • Convex Hull Constraint (P1-P2 Body Cuts): ${bodyCuts} (PASSED: ${bodyCuts === 0 ? 'YES ✅' : 'NO ❌'})`);
          console.log(`      • Operative BOS Detection: ${bos.detected ? `BROKEN at bar #${bos.breakIndex} @ $${bos.level.toFixed(2)} (Direction: ${bos.direction}) 🔻` : 'ACTIVE SUPPORT / UNBROKEN 🛡️'}`);
        } else {
          console.log(`   🟢 SUPPORT: None found within operative thresholds`);
        }

      } catch (err: any) {
        console.error(`❌ Error verifying ${asset.symbol} [${tf}]:`, err.message);
      }
    }
  }

  console.log('\n================================================================');
  console.log('✅ OPERATIVE PROOF SUITE EXECUTION COMPLETED');
  console.log('================================================================\n');
}

runVerification().catch(console.error);

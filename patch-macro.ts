import fs from 'fs';

let content = fs.readFileSync('server/agents/market-regime-agent.ts', 'utf-8');

const target1 = `  let isVixDataMissing = false;
  if (vixCandles && vixCandles.length >= 10) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
  } else {
    isVixDataMissing = true;
  }
  const vixSpiked = vix10dSMA > 0 && currentVix > vix10dSMA * 1.20;`;

const replacement1 = `  let isVixDataMissing = false;
  let vixRoc10 = 0;
  let vixAcceleration = 0;
  if (vixCandles && vixCandles.length >= 25) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
    
    // R03 Sec 11.1: Ikinci Turev (Ivme)
    const vixT0 = currentVix;
    const vixT10 = vixCandles[vixCandles.length - 11].close;
    const vixT20 = vixCandles[vixCandles.length - 21].close;
    
    vixRoc10 = ((vixT0 - vixT10) / vixT10) * 100;
    const vixPrevRoc10 = ((vixT10 - vixT20) / vixT20) * 100;
    vixAcceleration = vixRoc10 - vixPrevRoc10;
  } else if (vixCandles && vixCandles.length >= 10) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
  } else {
    isVixDataMissing = true;
  }
  const vixSpiked = (vix10dSMA > 0 && currentVix > vix10dSMA * 1.20) || (vixRoc10 > 15 && vixAcceleration > 10);`;

content = content.replace(target1, replacement1);

const targetMatrix = `  let volatilityRisk: 'LOW' | 'ELEVATED' | 'PANIC' = 'LOW';`;
const replacementMatrix = `  let volatilityRisk: 'LOW' | 'ELEVATED' | 'PANIC' = 'LOW';
  
  // 4-Cell Matrix Classification
  let matrixVolClass: 'HIGH' | 'LOW' = 'LOW';
  let matrixTrendClass: 'TREND' | 'RANGE' = 'TREND';
  
  if (d1Candles.length > 50) {
    const atrs = [];
    for(let i=1; i<d1Candles.length; i++) {
       atrs.push(d1Candles[i].high - d1Candles[i].low);
    }
    const currentAtr = atrs.slice(-14).reduce((a,b)=>a+b,0)/14;
    const avgAtr = atrs.slice(-50).reduce((a,b)=>a+b,0)/50;
    matrixVolClass = currentAtr > avgAtr * 1.1 ? 'HIGH' : 'LOW';
    
    // Trend/Range based on SMA spacing
    const trendStrength = Math.abs(sma50 - sma200) / sma200;
    matrixTrendClass = trendStrength > 0.03 ? 'TREND' : 'RANGE';
  }`;

content = content.replace(targetMatrix, replacementMatrix);

const targetReturn = `    isCounterTrend: classification === 'AYI_DUSUS',
    isPartialCounterTrend: classification === 'TESTERE_YATAY' || classification === 'RALLI_SONU_OFORI'
  };
}`;
const replacementReturn = `    isCounterTrend: classification === 'AYI_DUSUS',
    isPartialCounterTrend: classification === 'TESTERE_YATAY' || classification === 'RALLI_SONU_OFORI',
    matrixVolClass,
    matrixTrendClass
  };
}`;

content = content.replace(targetReturn, replacementReturn);

fs.writeFileSync('server/agents/market-regime-agent.ts', content);

import fs from 'fs';

let content = fs.readFileSync('server/agents/market-regime-agent.ts', 'utf-8');

const targetStr = `  const isVixDataMissing = false;
  if (vixCandles && vixCandles.length >= 10) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
  } else {
    isVixDataMissing = true;
  }
  const vixSpiked = vix10dSMA > 0 && currentVix > vix10dSMA * 1.20;

  // GERÇEK VERİ: DXY 5 Günlük Değişim & Sıçrama Tespiti`;

const replacementStr = `  const isVixDataMissing = false;
  let vixRoc10 = 0;
  let vixPrevRoc10 = 0;
  let vixAcceleration = 0;
  if (vixCandles && vixCandles.length >= 20) {
    const last10 = vixCandles.slice(-10);
    vix10dSMA = last10.reduce((sum, c) => sum + c.close, 0) / 10;
    currentVix = vixCandles[vixCandles.length - 1].close;
    
    // R03 Sec 11.1: Ikinci Turev (Ivme)
    const vixT0 = currentVix;
    const vixT10 = vixCandles[vixCandles.length - 11].close;
    const vixT20 = vixCandles[vixCandles.length - 21]?.close || vixT10;
    
    vixRoc10 = ((vixT0 - vixT10) / vixT10) * 100;
    vixPrevRoc10 = ((vixT10 - vixT20) / vixT20) * 100;
    vixAcceleration = vixRoc10 - vixPrevRoc10;
  } else {
    isVixDataMissing = true;
  }
  
  // Vix spiked if ROC is high and accelerating, or just traditional spike
  const vixSpiked = (vix10dSMA > 0 && currentVix > vix10dSMA * 1.20) || (vixRoc10 > 10 && vixAcceleration > 5);

  // GERÇEK VERİ: DXY 5 Günlük Değişim & Sıçrama Tespiti`;

// content = content.replace(targetStr, replacementStr); // Too brittle, I will replace using regex or find


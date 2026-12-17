import { evaluateTrailingExit } from './server/quant-engine.dpm';

const candlesLong = [
    { low: 100, close: 101, high: 102 },
    { low: 101, close: 102, high: 103 },
    { low: 102, close: 103, high: 104 },
    { low: 103, close: 104, high: 105 },
    { low: 104, close: 105, high: 106 },
    { low: 105, close: 106, high: 107 },
    { low: 106, close: 107, high: 108 },
    { low: 107, close: 108, high: 109 },
    { low: 108, close: 109, high: 110 },
    { low: 109, close: 110, high: 111 },
    { low: 110, close: 111, high: 112 },
    { low: 111, close: 112, high: 113 },
    { low: 112, close: 113, high: 114 },
    { low: 113, close: 114, high: 115 },
    { low: 114, close: 115, high: 116 },
    { low: 115, close: 116, high: 117 },
    { low: 116, close: 117, high: 118 },
    { low: 117, close: 118, high: 119 },
    { low: 118, close: 119, high: 120 },
    { low: 119, close: 120, high: 121 }, // Ascending support slope = +1
    { low: 118, close: 118.5, high: 120 }, // CLOSE IS 118.5. Line should be at 120. BROKEN!
] as any;

const resultLong = evaluateTrailingExit('LONG', candlesLong, candlesLong, candlesLong);
console.log("Long Break Result:", resultLong);


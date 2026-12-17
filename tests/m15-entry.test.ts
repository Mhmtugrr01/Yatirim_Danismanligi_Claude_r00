import assert from 'node:assert';
import { isCloseBeyondLine } from '../server/geometry/m15-entry';

assert.equal(isCloseBeyondLine(101, 100, true), true, 'bullish close above line');
assert.equal(isCloseBeyondLine(99, 100, true), false, 'bullish close below line');
assert.equal(isCloseBeyondLine(99, 100, false), true, 'bearish close below line');
assert.equal(isCloseBeyondLine(101, 100, false), false, 'bearish close above line');
assert.equal(isCloseBeyondLine(NaN, 100, true), false, 'NaN close must fail closed');
assert.equal(isCloseBeyondLine(101, 0, true), false, 'zero line price must fail closed');

console.log('✅ M15 ENTRY TESTS PASSED (6/6)');

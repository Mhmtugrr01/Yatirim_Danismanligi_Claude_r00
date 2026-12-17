import assert from 'node:assert';
import {
  DataIntegrityError,
  requireFinite,
  requirePositiveFinite,
  optionalFinite,
  finiteNumber,
  formatFinite
} from '../server/utils/integrity';

assert.equal(requireFinite(0, 'volume'), 0, 'zero is a real finite value');
assert.equal(requireFinite(42, 'score'), 42, 'finite value passes');
assert.throws(() => requireFinite(undefined, 'rsi'), DataIntegrityError, 'undefined rejected');
assert.throws(() => requireFinite(NaN, 'rsi'), DataIntegrityError, 'NaN rejected');
assert.throws(() => requireFinite(Infinity, 'rsi'), DataIntegrityError, 'Infinity rejected');
assert.throws(() => requirePositiveFinite(0, 'price'), DataIntegrityError, 'zero price rejected');
assert.equal(requirePositiveFinite(10, 'price'), 10);

assert.equal(optionalFinite(undefined), null, 'missing -> null, not 0');
assert.equal(optionalFinite(NaN), null, 'NaN -> null');
assert.equal(optionalFinite(0), 0, 'zero preserved');
assert.equal(finiteNumber('12.5'), 12.5, 'numeric string parsed');
assert.equal(finiteNumber('N/A'), null, 'N/A -> null');
assert.equal(formatFinite(undefined), 'N/A', 'display missing -> N/A');
assert.equal(formatFinite(1.234, 2), '1.23');

console.log('✅ INTEGRITY HELPER TESTS PASSED (13/13)');

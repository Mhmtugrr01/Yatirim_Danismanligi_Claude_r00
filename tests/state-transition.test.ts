import assert from 'node:assert';
import { isValidStateTransition } from '../server/geometry/breakout-engine';

// Replay exposed a real inconsistency: the engine emits ARMED -> FAKEOUT_REJECTED.
assert.equal(isValidStateTransition('ARMED', 'FAKEOUT_REJECTED'), true);
assert.equal(isValidStateTransition('PIERCE', 'FAKEOUT_REJECTED'), true);
assert.equal(isValidStateTransition('CONFIRMED', 'FAILED'), true);
assert.equal(isValidStateTransition('HOLD_OK', 'FAILED'), true);
assert.equal(isValidStateTransition('MATURE', 'CONFIRMED'), false);

console.log('✅ STATE TRANSITION TEST PASSED (5/5)');

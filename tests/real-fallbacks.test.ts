import assert from 'node:assert';
import { resolveCurrentRsi } from '../server/agents/market-regime-agent';
import { resolveCompositeInputs } from '../server/agents/curator-engine';
import { resolveT2PotentialBonus } from '../server/agents/cluster-engine';

// REAL #1: RSI must never be fabricated as 50.
assert.equal(resolveCurrentRsi([NaN]), null);
assert.equal(resolveCurrentRsi([0]), 0);
assert.equal(resolveCurrentRsi([55]), 55);

// REAL #2: Composite score inputs must fail closed, not fall back to 0.
const valid = { targets: { t2: { rr: 2, percentage: 12 } } } as any;
assert.deepEqual(resolveCompositeInputs(valid), { rr: 2, potPercent: 12 });
let threw = false;
try {
  resolveCompositeInputs({ targets: { t2: {} } } as any);
} catch {
  threw = true;
}
assert.equal(threw, true);

// REAL #3: Missing T2 percentage gives no bonus; it must not be fabricated.
assert.equal(resolveT2PotentialBonus({ targets: { t2: { percentage: 20 } } } as any), 10);
assert.equal(resolveT2PotentialBonus({ targets: { t2: {} } } as any), 0);

console.log('✅ REAL FALLBACK TESTS PASSED (3 REAL fixes)');

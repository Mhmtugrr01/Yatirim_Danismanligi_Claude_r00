/**
 * OLYMPUS master spec v2.1 §11.1/§11.3 — active-position swap and active count.
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing inputs are errors (never silently defaulted).
 *
 * @module server/spec/swap
 */

/**
 * Minimum FÖP margin (candidate minus current) required to propose a swap.
 * @type {number}
 */
export const SWAP_MARGIN = 15;

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`swap: ${name} must be a finite number, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {boolean}
 */
function requireBoolean(v, name) {
  if (typeof v !== 'boolean') {
    throw new TypeError(`swap: ${name} must be a boolean, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {Record<string, unknown>}
 */
function requireObject(v, name) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new TypeError(`swap: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, unknown>} */ (v);
}

/**
 * @typedef {Object} SwapPosition
 * @property {number} currentFop
 * @property {boolean} momentumBroken
 * @property {boolean} timeStopHit
 * @property {boolean} thesisBroken
 * @property {boolean} t1Taken
 * @property {boolean} stopAtBreakeven
 */

/**
 * @typedef {Object} SwapInput
 * @property {number} candidateFop
 * @property {SwapPosition} position
 * @property {number} expectedBenefitUsd
 * @property {number} switchCostUsd
 * @property {boolean} clusterCapOk
 */

/**
 * @typedef {Object} SwapResult
 * @property {boolean} propose
 * @property {string[]} reasons
 * @property {true} requiresOwnerApproval
 */

/**
 * Evaluate whether an active position should be swapped for a candidate.
 *
 * A swap is always a proposal: `requiresOwnerApproval` is always true.
 * If the position already took T1 and its stop is at breakeven it is exempt
 * (WINNER_EXEMPT) and never enters the swap pool.
 *
 * @param {SwapInput} input
 * @returns {SwapResult}
 */
export function evaluateSwap(input) {
  const obj = requireObject(input, 'evaluateSwap input');

  const candidateFop = requireFiniteNumber(obj.candidateFop, 'candidateFop');
  const position = requireObject(obj.position, 'position');
  const currentFop = requireFiniteNumber(position.currentFop, 'currentFop');
  const momentumBroken = requireBoolean(position.momentumBroken, 'momentumBroken');
  const timeStopHit = requireBoolean(position.timeStopHit, 'timeStopHit');
  const thesisBroken = requireBoolean(position.thesisBroken, 'thesisBroken');
  const t1Taken = requireBoolean(position.t1Taken, 't1Taken');
  const stopAtBreakeven = requireBoolean(position.stopAtBreakeven, 'stopAtBreakeven');
  const expectedBenefitUsd = requireFiniteNumber(obj.expectedBenefitUsd, 'expectedBenefitUsd');
  const switchCostUsd = requireFiniteNumber(obj.switchCostUsd, 'switchCostUsd');
  const clusterCapOk = requireBoolean(obj.clusterCapOk, 'clusterCapOk');

  if (t1Taken && stopAtBreakeven) {
    return { propose: false, reasons: ['WINNER_EXEMPT'], requiresOwnerApproval: true };
  }

  /** @type {string[]} */
  const reasons = [];

  if (candidateFop - currentFop < SWAP_MARGIN) {
    reasons.push('FOP_MARGIN_BELOW_15');
  }
  if (!momentumBroken && !timeStopHit && !thesisBroken) {
    reasons.push('POSITION_NOT_WEAK');
  }
  if (expectedBenefitUsd - switchCostUsd <= 0) {
    reasons.push('NET_BENEFIT_NOT_POSITIVE');
  }
  if (!clusterCapOk) {
    reasons.push('CLUSTER_CAP');
  }

  return { propose: reasons.length === 0, reasons, requiresOwnerApproval: true };
}

/**
 * Maximum number of active positions: min(10, floor(nav / minPositionUsd)).
 *
 * Both inputs must be finite numbers; `nav` must be >= 0 and `minPositionUsd`
 * must be > 0. Non-finite values (NaN, ±Infinity) are rejected before any
 * comparison so they can never slip past the range guards. The result is
 * normalized so `-0` is never returned.
 *
 * @param {{ nav: number, minPositionUsd: number }} input
 * @returns {number}
 */
export function maxActivePositions(input) {
  const obj = requireObject(input, 'maxActivePositions input');

  const nav = requireFiniteNumber(obj.nav, 'nav');
  const minPositionUsd = requireFiniteNumber(obj.minPositionUsd, 'minPositionUsd');

  if (nav < 0) {
    throw new RangeError(`swap: nav must be >= 0, got ${String(nav)}`);
  }
  if (minPositionUsd <= 0) {
    throw new RangeError(`swap: minPositionUsd must be > 0, got ${String(minPositionUsd)}`);
  }

  const raw = Math.floor(nav / minPositionUsd);
  const capped = Math.min(10, raw);
  // Normalize -0 to 0 so serialization/equality behave predictably.
  return capped === 0 ? 0 : capped;
}

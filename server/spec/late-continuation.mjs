/**
 * OLYMPUS master spec v2.1 §6.9 — Late continuation evaluation.
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing inputs are errors (never silently defaulted).
 *
 * @module server/spec/late-continuation
 */

import { TF_WEIGHT } from './fop.mjs';

/**
 * Minimum remaining return (%) by timeframe for late continuation.
 * @type {Readonly<Record<'1w'|'1d'|'4h'|'1h'|'15m', number>>}
 */
export const LATE_REMAINING_MIN = Object.freeze({
  '15m': 3,
  '1h': 6,
  '4h': 10,
  '1d': 10,
  '1w': 10,
});

/**
 * Minimum reward/risk ratio for late continuation.
 * @type {number}
 */
export const LATE_MIN_RR = 1.5;

/**
 * Freshness decay: bars over which freshness falls from 1 to 0.
 * @type {number}
 */
const FRESHNESS_DECAY_BARS = 35;

/**
 * Freshness floor.
 * @type {number}
 */
const FRESHNESS_FLOOR = 0.5;

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`late-continuation: ${name} must be a finite number, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requirePositiveNumber(v, name) {
  const n = requireFiniteNumber(v, name);
  if (!(n > 0)) {
    throw new RangeError(`late-continuation: ${name} must be > 0, got ${String(v)}`);
  }
  return n;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireInteger(v, name) {
  const n = requireFiniteNumber(v, name);
  if (!Number.isInteger(n)) {
    throw new TypeError(`late-continuation: ${name} must be an integer, got ${String(v)}`);
  }
  return n;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {string}
 */
function requireString(v, name) {
  if (typeof v !== 'string' || v.length === 0) {
    throw new TypeError(`late-continuation: ${name} must be a non-empty string, got ${String(v)}`);
  }
  return v;
}

/**
 * Evaluate a late continuation candidate per spec §6.9.
 *
 * @param {object} input
 * @param {string} input.tf - timeframe key of TF_WEIGHT (15m, 1h, 4h, 1d, 1w)
 * @param {'LONG'|'SHORT'} input.side
 * @param {number} input.breakBarIndex - index of the first CONFIRMED break bar
 * @param {number} input.currentBarIndex
 * @param {number} input.breakPrice
 * @param {number} input.currentPrice
 * @param {number} input.stop
 * @param {number} input.t2
 * @returns {{
 *   label: 'LATE_CONTINUATION'|'EXTENDED_NOT_ENTRY',
 *   eligible: boolean,
 *   remainingReturnPct: number,
 *   rr: number,
 *   freshness: number,
 *   barsSinceBreak: number,
 *   breakPrice: number,
 *   currentPrice: number,
 *   reasons: string[],
 * }}
 */
export function evaluateLateContinuation(input) {
  if (input === null || typeof input !== 'object') {
    throw new TypeError('late-continuation: input must be an object');
  }

  const tf = requireString(input.tf, 'tf');
  if (!Object.prototype.hasOwnProperty.call(TF_WEIGHT, tf)) {
    throw new RangeError(`late-continuation: unknown tf "${tf}"`);
  }
  const minRemaining = LATE_REMAINING_MIN[tf];
  if (typeof minRemaining !== 'number' || !Number.isFinite(minRemaining)) {
    throw new RangeError(`late-continuation: no late threshold for tf "${tf}"`);
  }

  const side = requireString(input.side, 'side');
  if (side !== 'LONG' && side !== 'SHORT') {
    throw new RangeError(`late-continuation: side must be LONG or SHORT, got "${side}"`);
  }

  const breakBarIndex = requireInteger(input.breakBarIndex, 'breakBarIndex');
  const currentBarIndex = requireInteger(input.currentBarIndex, 'currentBarIndex');
  if (currentBarIndex < breakBarIndex) {
    throw new RangeError(
      `late-continuation: currentBarIndex (${currentBarIndex}) must be >= breakBarIndex (${breakBarIndex})`,
    );
  }

  const breakPrice = requirePositiveNumber(input.breakPrice, 'breakPrice');
  const currentPrice = requirePositiveNumber(input.currentPrice, 'currentPrice');
  const stop = requirePositiveNumber(input.stop, 'stop');
  const t2 = requirePositiveNumber(input.t2, 't2');

  const barsSinceBreak = currentBarIndex - breakBarIndex;

  // Stop must be on the loss side of the current price (risk > 0).
  const risk = side === 'LONG' ? currentPrice - stop : stop - currentPrice;
  if (!(risk > 0)) {
    throw new RangeError(
      `late-continuation: stop (${stop}) must be on the loss side of currentPrice (${currentPrice}) for ${side}`,
    );
  }

  // Reward to T2 from the current price. A T2 on the wrong side is not an error:
  // it simply yields reward <= 0 and therefore an ineligible result.
  const reward = side === 'LONG' ? t2 - currentPrice : currentPrice - t2;

  const remainingReturnPct =
    side === 'LONG'
      ? ((t2 - currentPrice) / currentPrice) * 100
      : ((currentPrice - t2) / currentPrice) * 100;

  const rr = reward / risk;

  const freshness = Math.max(
    FRESHNESS_FLOOR,
    1 - barsSinceBreak / FRESHNESS_DECAY_BARS,
  );

  // A continuation requires price beyond the broken level (spec §6.9).
  const priceBeyondBreak =
    side === 'LONG' ? currentPrice > breakPrice : currentPrice < breakPrice;

  /** @type {string[]} */
  const reasons = [];
  if (!priceBeyondBreak) reasons.push('PRICE_NOT_BEYOND_BREAK');
  if (!(reward > 0)) reasons.push('T2_WRONG_SIDE');
  if (!(remainingReturnPct >= minRemaining)) reasons.push('REMAINING_RETURN_BELOW_LATE_MIN');
  if (!(rr >= LATE_MIN_RR)) reasons.push('RR_BELOW_LATE_MIN');

  const eligible = reasons.length === 0;

  return {
    label: eligible ? 'LATE_CONTINUATION' : 'EXTENDED_NOT_ENTRY',
    eligible,
    remainingReturnPct,
    rr,
    freshness,
    barsSinceBreak,
    breakPrice,
    currentPrice,
    reasons,
  };
}

/**
 * Breakout lifecycle spec kernel — OLYMPUS master spec v2.1 §6.6.
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 *
 * @typedef {'15m'|'1h'|'4h'|'1d'|'1w'} Timeframe
 * @typedef {'UP'|'DOWN'} Direction
 * @typedef {'NONE'|'NEAR'|'INTRABAR'|'EARLY_CONFIRMED'|'CONFIRMED'|'FAILED'} BreakoutState
 */

/**
 * Confirmation timeframe for a given breakout timeframe.
 * 1h and 4h confirm on 15m; 1d confirms on 1h; 1w confirms on 4h;
 * 15m has no lower confirmation timeframe (it confirms on its own close).
 *
 * @param {Timeframe} tf
 * @returns {Timeframe|null}
 */
export function confirmTimeframeFor(tf) {
  switch (tf) {
    case '1h':
    case '4h':
      return '15m';
    case '1d':
      return '1h';
    case '1w':
      return '4h';
    case '15m':
      return null;
    default:
      throw new Error(`confirmTimeframeFor: unknown timeframe ${String(tf)}`);
  }
}

/**
 * Whether a price is beyond the line in the given direction.
 * UP: price > line. DOWN: price < line.
 *
 * @param {number} price
 * @param {number} linePrice
 * @param {Direction} direction
 * @returns {boolean}
 */
function isBeyond(price, linePrice, direction) {
  return direction === 'UP' ? price > linePrice : price < linePrice;
}

/**
 * Classify the breakout lifecycle state for a timeframe bar.
 *
 * @param {object} input
 * @param {Timeframe} input.tf
 * @param {Direction} input.direction
 * @param {number} input.linePrice
 * @param {number} input.atr
 * @param {number} input.price
 * @param {boolean} input.tfBarClosed
 * @param {number} [input.tfClose]
 * @param {number|null} [input.confirmTfClose]
 * @param {BreakoutState} [input.previousState]
 * @returns {BreakoutState}
 */
export function classifyBreakoutState(input) {
  const {
    tf,
    direction,
    linePrice,
    atr,
    price,
    tfBarClosed,
    tfClose,
    confirmTfClose = null,
    previousState,
  } = input ?? {};

  if (tf !== '15m' && tf !== '1h' && tf !== '4h' && tf !== '1d' && tf !== '1w') {
    throw new Error(`classifyBreakoutState: unknown timeframe ${String(tf)}`);
  }
  if (direction !== 'UP' && direction !== 'DOWN') {
    throw new Error(`classifyBreakoutState: invalid direction ${String(direction)}`);
  }
  if (typeof linePrice !== 'number' || !Number.isFinite(linePrice)) {
    throw new Error('classifyBreakoutState: linePrice must be a finite number');
  }
  if (typeof atr !== 'number' || !Number.isFinite(atr) || atr < 0) {
    throw new Error('classifyBreakoutState: atr must be a finite non-negative number');
  }
  if (typeof price !== 'number' || !Number.isFinite(price)) {
    throw new Error('classifyBreakoutState: price must be a finite number');
  }
  if (typeof tfBarClosed !== 'boolean') {
    throw new Error('classifyBreakoutState: tfBarClosed must be a boolean');
  }

  // Closed timeframe bar: the bar's own close decides.
  if (tfBarClosed) {
    if (typeof tfClose !== 'number' || !Number.isFinite(tfClose)) {
      throw new Error('classifyBreakoutState: tfClose is required when tfBarClosed is true');
    }
    if (isBeyond(tfClose, linePrice, direction)) {
      return 'CONFIRMED';
    }
    if (previousState === 'INTRABAR' || previousState === 'EARLY_CONFIRMED') {
      return 'FAILED';
    }
    return Math.abs(price - linePrice) <= 0.5 * atr ? 'NEAR' : 'NONE';
  }

  // Open timeframe bar.
  if (isBeyond(price, linePrice, direction)) {
    const confirmTf = confirmTimeframeFor(tf);
    if (
      confirmTf !== null &&
      typeof confirmTfClose === 'number' &&
      Number.isFinite(confirmTfClose) &&
      isBeyond(confirmTfClose, linePrice, direction)
    ) {
      return 'EARLY_CONFIRMED';
    }
    return 'INTRABAR';
  }

  return Math.abs(price - linePrice) <= 0.5 * atr ? 'NEAR' : 'NONE';
}

/**
 * Score multiplier applied to a breakout state.
 * CONFIRMED -> 1, EARLY_CONFIRMED -> 0.85, everything else is not tradable (0).
 *
 * @param {BreakoutState} state
 * @returns {number}
 */
export function breakStateMultiplier(state) {
  switch (state) {
    case 'CONFIRMED':
      return 1;
    case 'EARLY_CONFIRMED':
      return 0.85;
    case 'NONE':
    case 'NEAR':
    case 'INTRABAR':
    case 'FAILED':
      return 0;
    default:
      throw new Error(`breakStateMultiplier: unknown state ${String(state)}`);
  }
}

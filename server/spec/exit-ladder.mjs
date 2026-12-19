/**
 * Exit ladder and pyramiding spec kernel (OLYMPUS master spec v2.1 §10).
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 */

/**
 * @typedef {'15m'|'1h'|'4h'|'1d'|'1w'} Timeframe
 * @typedef {{ line: Timeframe, small: Timeframe, big: Timeframe }} LadderTimeframes
 * @typedef {'OPEN'|'ALERT'|'HALF'|'EXITED'} LadderStage
 * @typedef {'LONG'|'SHORT'} Side
 * @typedef {{ side: Side, sourceTf: Timeframe, stage: LadderStage, stop: number }} LadderPosition
 * @typedef {{ type: 'LIVE_PRICE'|'CLOSE', tf?: Timeframe, price: number, linePrice: number }} LadderEvent
 * @typedef {{ action: 'NONE'|'ALERT_REDUCE'|'SELL_50'|'EXIT_100'|'STOP_EXIT', stage: LadderStage }} LadderAction
 * @typedef {{ initialRiskUsd: number, currentRiskUsd: number, addRiskUsd: number }} PyramidInput
 * @typedef {{ allowed: boolean, reason: string }} PyramidDecision
 */

/**
 * Map a source timeframe to the ladder timeframes.
 *
 * @param {Timeframe} sourceTf
 * @returns {LadderTimeframes}
 */
export function ladderTimeframes(sourceTf) {
  switch (sourceTf) {
    case '15m':
    case '1h':
      return { line: '1h', small: '15m', big: '1h' };
    case '4h':
      return { line: '4h', small: '1h', big: '4h' };
    case '1d':
    case '1w':
      return { line: '1d', small: '4h', big: '1d' };
    default:
      throw new Error(`ladderTimeframes: unsupported sourceTf ${String(sourceTf)}`);
  }
}

/**
 * Whether a price is "below" the line for the given side.
 * Below means price < linePrice for LONG and price > linePrice for SHORT.
 *
 * @param {Side} side
 * @param {number} price
 * @param {number} linePrice
 * @returns {boolean}
 */
function isBelowLine(side, price, linePrice) {
  if (side === 'LONG') return price < linePrice;
  if (side === 'SHORT') return price > linePrice;
  throw new Error(`isBelowLine: unsupported side ${String(side)}`);
}

/**
 * Whether the price breaches the stop for the given side.
 * LONG: price <= stop; SHORT: price >= stop.
 *
 * @param {Side} side
 * @param {number} price
 * @param {number} stop
 * @returns {boolean}
 */
function isStopBreach(side, price, stop) {
  if (side === 'LONG') return price <= stop;
  if (side === 'SHORT') return price >= stop;
  throw new Error(`isStopBreach: unsupported side ${String(side)}`);
}

/**
 * Compute the next ladder action for a position given a market event.
 *
 * Rules in order:
 * 1. EXITED -> NONE (same stage).
 * 2. Stop breach -> STOP_EXIT / EXITED.
 * 3. CLOSE on the big TF below the line -> EXIT_100 / EXITED.
 * 4. CLOSE on the small TF below the line in OPEN or ALERT -> SELL_50 / HALF.
 * 5. LIVE_PRICE below the line in OPEN -> ALERT_REDUCE / ALERT.
 * 6. Anything else -> NONE with the same stage.
 *
 * @param {LadderPosition} position
 * @param {LadderEvent} event
 * @returns {LadderAction}
 */
export function nextLadderAction(position, event) {
  if (!position || typeof position !== 'object') {
    throw new Error('nextLadderAction: position is required');
  }
  if (!event || typeof event !== 'object') {
    throw new Error('nextLadderAction: event is required');
  }

  const { side, sourceTf, stage, stop } = position;
  const { type, tf, price, linePrice } = event;

  if (side !== 'LONG' && side !== 'SHORT') {
    throw new Error(`nextLadderAction: unsupported side ${String(side)}`);
  }
  if (stage !== 'OPEN' && stage !== 'ALERT' && stage !== 'HALF' && stage !== 'EXITED') {
    throw new Error(`nextLadderAction: unsupported stage ${String(stage)}`);
  }
  if (typeof stop !== 'number' || !Number.isFinite(stop)) {
    throw new Error('nextLadderAction: stop must be a finite number');
  }
  if (typeof price !== 'number' || !Number.isFinite(price)) {
    throw new Error('nextLadderAction: price must be a finite number');
  }
  if (typeof linePrice !== 'number' || !Number.isFinite(linePrice)) {
    throw new Error('nextLadderAction: linePrice must be a finite number');
  }
  if (type !== 'LIVE_PRICE' && type !== 'CLOSE') {
    throw new Error(`nextLadderAction: unsupported event type ${String(type)}`);
  }

  const { small, big } = ladderTimeframes(sourceTf);

  // 1. Already exited: nothing further fires.
  if (stage === 'EXITED') {
    return { action: 'NONE', stage };
  }

  // 2. Stop breach exits from any stage.
  if (isStopBreach(side, price, stop)) {
    return { action: 'STOP_EXIT', stage: 'EXITED' };
  }

  const below = isBelowLine(side, price, linePrice);

  if (type === 'CLOSE') {
    if (tf === undefined || tf === null) {
      throw new Error('nextLadderAction: CLOSE event requires tf');
    }
    // 3. Big-TF close below the line -> full exit.
    if (tf === big && below) {
      return { action: 'EXIT_100', stage: 'EXITED' };
    }
    // 4. Small-TF close below the line in OPEN or ALERT -> half exit.
    if (tf === small && below && (stage === 'OPEN' || stage === 'ALERT')) {
      return { action: 'SELL_50', stage: 'HALF' };
    }
    return { action: 'NONE', stage };
  }

  // type === 'LIVE_PRICE'
  // 5. Live breach of the line in OPEN -> alert once.
  if (below && stage === 'OPEN') {
    return { action: 'ALERT_REDUCE', stage: 'ALERT' };
  }

  // 6. Anything else.
  return { action: 'NONE', stage };
}

/**
 * Decide whether a pyramid add is allowed.
 *
 * Allowed only if addRiskUsd <= 0.5 * initialRiskUsd and
 * currentRiskUsd + addRiskUsd <= initialRiskUsd.
 *
 * @param {PyramidInput} input
 * @returns {PyramidDecision}
 */
export function canPyramid(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('canPyramid: input is required');
  }
  const { initialRiskUsd, currentRiskUsd, addRiskUsd } = input;

  if (typeof initialRiskUsd !== 'number' || !Number.isFinite(initialRiskUsd)) {
    throw new Error('canPyramid: initialRiskUsd must be a finite number');
  }
  if (typeof currentRiskUsd !== 'number' || !Number.isFinite(currentRiskUsd)) {
    throw new Error('canPyramid: currentRiskUsd must be a finite number');
  }
  if (currentRiskUsd < 0) {
    throw new Error('canPyramid: currentRiskUsd must be non-negative');
  }
  if (typeof addRiskUsd !== 'number' || !Number.isFinite(addRiskUsd)) {
    throw new Error('canPyramid: addRiskUsd must be a finite number');
  }
  if (initialRiskUsd <= 0) {
    throw new Error('canPyramid: initialRiskUsd must be positive');
  }
  if (addRiskUsd < 0) {
    throw new Error('canPyramid: addRiskUsd must be non-negative');
  }

  if (addRiskUsd > 0.5 * initialRiskUsd) {
    return { allowed: false, reason: 'ADD_EXCEEDS_HALF_INITIAL_RISK' };
  }
  if (currentRiskUsd + addRiskUsd > initialRiskUsd) {
    return { allowed: false, reason: 'TOTAL_RISK_EXCEEDS_INITIAL_RISK' };
  }
  return { allowed: true, reason: 'OK' };
}

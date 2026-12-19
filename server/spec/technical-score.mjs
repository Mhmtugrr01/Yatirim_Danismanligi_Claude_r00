/**
 * Technical Score (TP) kernel — OLYMPUS master spec v2.1 §6.10.
 *
 * Two families, no rescaling. Pure functions only: no I/O, no network,
 * no globals, no Date.now(), no random.
 *
 * @typedef {'PRICE' | 'RSI'} Family
 * @typedef {'CONFIRMED' | 'PROVISIONAL'} LineQuality
 * @typedef {'REVERSAL_CONFIRMED' | 'BOS_ONLY' | 'LINE_BREAK_ONLY' | 'BASE_BREAKOUT'} Structure
 * @typedef {'CONFIRMED' | 'EARLY_CONFIRMED'} BreakState
 * @typedef {'REGULAR_DIV' | 'LINE_BREAK' | 'BOTH' | 'HIDDEN_DIV' | 'RECLAIM' | 'NONE' | 'UNKNOWN'} RsiType
 * @typedef {'REAL_WICK' | 'STRUCTURAL' | 'NONE' | 'UNKNOWN'} SweepKind
 * @typedef {'BOS' | 'HIGHER_LOW' | 'NONE'} PriceConfirmation
 *
 * @typedef {Object} RsiInput
 * @property {RsiType} type
 * @property {number} offsetBars
 *
 * @typedef {Object} SweepInput
 * @property {SweepKind} kind
 * @property {boolean} major
 * @property {boolean} weakReaction
 *
 * @typedef {Object} PriceFamilyInput
 * @property {'PRICE'} family
 * @property {LineQuality} lineQuality
 * @property {Structure} structure
 * @property {BreakState} breakState
 * @property {RsiInput} rsi
 * @property {number | null} rvol
 * @property {SweepInput} sweep
 *
 * @typedef {Object} RsiFamilyInput
 * @property {'RSI'} family
 * @property {BreakState} breakState
 * @property {boolean} rsiLineConfirmed
 * @property {PriceConfirmation} priceConfirmation
 * @property {number | null} rvol
 * @property {SweepInput} sweep
 *
 * @typedef {PriceFamilyInput | RsiFamilyInput} TechnicalScoreInput
 *
 * @typedef {'NONE' | 'WATCH' | 'OPPORTUNITY' | 'STRONG' | 'A_PLUS'} Band
 *
 * @typedef {Object} TechnicalScoreResult
 * @property {number} score
 * @property {number} earned
 * @property {number} availableWeight
 * @property {number} coverage
 * @property {boolean} lowCoverage
 * @property {{ price: number | null, rsi: number | null, volume: number | null, sweep: number | null }} components
 * @property {boolean} confluence
 * @property {Band} band
 * @property {boolean} eligible
 */

/** @type {Map<string, number>} */
const LINE_QUALITY = new Map([
  ['CONFIRMED', 1],
  ['PROVISIONAL', 0.7],
]);

/** @type {Map<string, number>} */
const STRUCTURE = new Map([
  ['REVERSAL_CONFIRMED', 1],
  ['BASE_BREAKOUT', 1],
  ['BOS_ONLY', 0.9],
  ['LINE_BREAK_ONLY', 0.75],
]);

/** @type {Map<string, number>} */
const BREAK_STATE = new Map([
  ['CONFIRMED', 1],
  ['EARLY_CONFIRMED', 0.85],
]);

/** @type {Map<string, number>} */
const RSI_BASE = new Map([
  ['REGULAR_DIV', 20],
  ['LINE_BREAK', 20],
  ['BOTH', 20],
  ['HIDDEN_DIV', 12],
  ['RECLAIM', 8],
  ['NONE', 0],
]);

/** @type {Map<string, number>} */
const SWEEP_KIND = new Map([
  ['REAL_WICK', 15],
  ['STRUCTURAL', 5],
  ['NONE', 0],
]);

/** @type {Map<string, number>} */
const PRICE_CONFIRMATION = new Map([
  ['BOS', 40],
  ['HIGHER_LOW', 40],
  ['NONE', 0],
]);

/**
 * @param {*} v
 * @returns {boolean}
 */
function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isFiniteInteger(v) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isBoolean(v) {
  return typeof v === 'boolean';
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isString(v) {
  return typeof v === 'string';
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isRvol(v) {
  return v === null || (isFiniteNumber(v) && v >= 0);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isOffsetBars(v) {
  return isFiniteInteger(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isRsiType(v) {
  return isString(v) && (v === 'UNKNOWN' || RSI_BASE.has(v));
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isSweepKind(v) {
  return isString(v) && (v === 'UNKNOWN' || SWEEP_KIND.has(v));
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isLineQuality(v) {
  return isString(v) && LINE_QUALITY.has(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isStructure(v) {
  return isString(v) && STRUCTURE.has(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isBreakState(v) {
  return isString(v) && BREAK_STATE.has(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isPriceConfirmation(v) {
  return isString(v) && PRICE_CONFIRMATION.has(v);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isFamily(v) {
  return v === 'PRICE' || v === 'RSI';
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isRsiInput(v) {
  return isPlainObject(v) && isRsiType(v.type) && isOffsetBars(v.offsetBars);
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isSweepInput(v) {
  return (
    isPlainObject(v) &&
    isSweepKind(v.kind) &&
    isBoolean(v.major) &&
    isBoolean(v.weakReaction)
  );
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isPriceFamilyInput(v) {
  return (
    isPlainObject(v) &&
    isLineQuality(v.lineQuality) &&
    isStructure(v.structure) &&
    isBreakState(v.breakState) &&
    isRsiInput(v.rsi) &&
    isRvol(v.rvol) &&
    isSweepInput(v.sweep)
  );
}

/**
 * @param {*} v
 * @returns {boolean}
 */
function isRsiFamilyInput(v) {
  return (
    isPlainObject(v) &&
    isBreakState(v.breakState) &&
    isBoolean(v.rsiLineConfirmed) &&
    isPriceConfirmation(v.priceConfirmation) &&
    isRvol(v.rvol) &&
    isSweepInput(v.sweep)
  );
}

/**
 * Validate the input and throw an Error naming the offending field.
 *
 * @param {*} input
 * @returns {void}
 */
function validateInput(input) {
  if (!isPlainObject(input)) {
    throw new Error('technical score input must be an object');
  }

  if (!isFamily(input.family)) {
    throw new Error(`invalid family: ${String(input.family)}`);
  }

  if (input.family === 'PRICE') {
    if (!isLineQuality(input.lineQuality)) {
      throw new Error(`invalid lineQuality: ${String(input.lineQuality)}`);
    }
    if (!isStructure(input.structure)) {
      throw new Error(`invalid structure: ${String(input.structure)}`);
    }
    if (!isBreakState(input.breakState)) {
      throw new Error(`invalid breakState: ${String(input.breakState)}`);
    }
    if (!isRsiInput(input.rsi)) {
      throw new Error('invalid rsi: expected { type, offsetBars }');
    }
    if (!isRvol(input.rvol)) {
      throw new Error(`invalid rvol: ${String(input.rvol)}`);
    }
    if (!isSweepInput(input.sweep)) {
      throw new Error('invalid sweep: expected { kind, major, weakReaction }');
    }
    return;
  }

  if (!isBreakState(input.breakState)) {
    throw new Error(`invalid breakState: ${String(input.breakState)}`);
  }
  if (!isBoolean(input.rsiLineConfirmed)) {
    throw new Error(`invalid rsiLineConfirmed: ${String(input.rsiLineConfirmed)}`);
  }
  if (!isPriceConfirmation(input.priceConfirmation)) {
    throw new Error(`invalid priceConfirmation: ${String(input.priceConfirmation)}`);
  }
  if (!isRvol(input.rvol)) {
    throw new Error(`invalid rvol: ${String(input.rvol)}`);
  }
  if (!isSweepInput(input.sweep)) {
    throw new Error('invalid sweep: expected { kind, major, weakReaction }');
  }
}

/**
 * Round half-up to 2 decimals with a decimal-safe method.
 *
 * @param {number} x
 * @returns {number}
 */
function roundHalfUp2(x) {
  return Math.round(Number((x * 100).toPrecision(15))) / 100;
}

/**
 * @param {number} score
 * @returns {Band}
 */
function bandFor(score) {
  if (score >= 90) return 'A_PLUS';
  if (score >= 80) return 'STRONG';
  if (score >= 65) return 'OPPORTUNITY';
  if (score >= 50) return 'WATCH';
  return 'NONE';
}

/**
 * @param {number} offsetBars
 * @returns {number}
 */
function offsetMultiplier(offsetBars) {
  if (offsetBars >= -2 && offsetBars <= 0) return 1;
  if (offsetBars <= -3) return 0.6;
  if (offsetBars === 1) return 0.7;
  return 0;
}

/**
 * @param {number | null} rvol
 * @param {number} max
 * @returns {number | null}
 */
function volumeScore(rvol, max) {
  if (rvol === null) return null;
  if (rvol >= 2) return max;
  if (rvol >= 1.5) return max === 15 ? 9 : 6;
  return 0;
}

/**
 * @param {SweepInput} sweep
 * @param {number} realWickMax
 * @param {number} structuralMax
 * @returns {number | null}
 */
function sweepScore(sweep, realWickMax, structuralMax) {
  if (sweep.kind === 'UNKNOWN') return null;
  if (sweep.kind === 'REAL_WICK') {
    let v = realWickMax;
    if (sweep.major) v = Math.min(realWickMax, v * 1.3);
    if (sweep.weakReaction) v = v * 0.5;
    return v;
  }
  if (sweep.kind === 'STRUCTURAL') return structuralMax;
  return 0;
}

/**
 * Compute the Technical Score (TP) per spec §6.10.
 *
 * @param {TechnicalScoreInput} input
 * @returns {TechnicalScoreResult}
 */
export function computeTechnicalScore(input) {
  validateInput(input);

  if (input.family === 'PRICE') {
    const price =
      50 *
      LINE_QUALITY.get(input.lineQuality) *
      STRUCTURE.get(input.structure) *
      BREAK_STATE.get(input.breakState);

    /** @type {number | null} */
    let rsi;
    if (input.rsi.type === 'UNKNOWN') {
      rsi = null;
    } else {
      rsi = RSI_BASE.get(input.rsi.type) * offsetMultiplier(input.rsi.offsetBars);
    }

    const volume = volumeScore(input.rvol, 15);
    const sweep = sweepScore(input.sweep, 15, 5);

    let earned = price;
    let availableWeight = 50;
    if (rsi !== null) {
      earned += rsi;
      availableWeight += 20;
    }
    if (volume !== null) {
      earned += volume;
      availableWeight += 15;
    }
    if (sweep !== null) {
      earned += sweep;
      availableWeight += 15;
    }

    let confluenceCount = 0;
    if (input.breakState === 'CONFIRMED') confluenceCount += 1;
    if (input.rsi.type === 'LINE_BREAK' || input.rsi.type === 'BOTH') confluenceCount += 1;
    if (input.rsi.type === 'REGULAR_DIV' || input.rsi.type === 'BOTH') confluenceCount += 1;
    if (input.sweep.kind === 'REAL_WICK') confluenceCount += 1;
    if (input.rvol !== null && input.rvol >= 1.5) confluenceCount += 1;

    const confluence = confluenceCount >= 4;
    if (confluence) {
      earned = Math.min(100, earned * 1.1);
    }

    const score = roundHalfUp2(earned);
    const coverage = availableWeight / 100;

    return {
      score,
      earned,
      availableWeight,
      coverage,
      lowCoverage: coverage < 0.7,
      components: { price, rsi, volume, sweep },
      confluence,
      band: bandFor(score),
      eligible: score >= 50,
    };
  }

  // RSI family
  const rsi = input.rsiLineConfirmed ? 40 * BREAK_STATE.get(input.breakState) : 0;
  const price = PRICE_CONFIRMATION.get(input.priceConfirmation);
  const volume = volumeScore(input.rvol, 10);
  const sweep = sweepScore(input.sweep, 10, 3);

  let earned = rsi + price;
  let availableWeight = 80;
  if (volume !== null) {
    earned += volume;
    availableWeight += 10;
  }
  if (sweep !== null) {
    earned += sweep;
    availableWeight += 10;
  }

  const score = roundHalfUp2(earned);
  const coverage = availableWeight / 100;

  return {
    score,
    earned,
    availableWeight,
    coverage,
    lowCoverage: coverage < 0.7,
    components: { price, rsi, volume, sweep },
    confluence: false,
    band: bandFor(score),
    eligible: score >= 50,
  };
}

/**
 * Legacy extract — OLYMPUS master spec v2.1 §6.10, §9.
 *
 * Reads the existing engine's score evidences into canonical-bridge evidence.
 *
 *   bridgeEvidenceFromLegacy({ evidences, lineConfirmed, breakState, structure, rsiOffsetBars })
 *     -> { lineConfirmed, structure, breakState, rsi, rvol, sweep }
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing or wrong-typed inputs throw naming the offending field; nothing is
 * silently defaulted or invented.
 *
 * @module server/spec/legacy-extract
 */

/**
 * @typedef {'REVERSAL_CONFIRMED' | 'BOS_ONLY' | 'LINE_BREAK_ONLY' | 'BASE_BREAKOUT'} Structure
 * @typedef {'CONFIRMED' | 'EARLY_CONFIRMED'} BreakState
 *
 * @typedef {Object} LegacyEvidence
 * @property {string} status
 * @property {*} value
 *
 * @typedef {Object} LegacyEvidences
 * @property {LegacyEvidence} rsiBreakout
 * @property {LegacyEvidence} rsiDivergence
 * @property {LegacyEvidence} liquiditySweep
 * @property {LegacyEvidence} volumeChange
 *
 * @typedef {Object} LegacyExtractInput
 * @property {LegacyEvidences} evidences
 * @property {boolean} lineConfirmed
 * @property {BreakState} breakState
 * @property {Structure} structure
 * @property {number} rsiOffsetBars
 *
 * @typedef {Object} BridgeRsi
 * @property {boolean} trendlineBreakDetected
 * @property {boolean} divergenceDetected
 * @property {string} divergenceType
 * @property {number} offsetBars
 *
 * @typedef {Object} BridgeSweep
 * @property {boolean} sweepDetected
 * @property {string} quality
 * @property {boolean} isMajorEqualSweep
 * @property {boolean} reactionConfirmed
 *
 * @typedef {Object} BridgeEvidence
 * @property {boolean} lineConfirmed
 * @property {Structure} structure
 * @property {BreakState} breakState
 * @property {BridgeRsi | null} rsi
 * @property {number | null} rvol
 * @property {BridgeSweep | null} sweep
 */

/** @type {ReadonlySet<string>} */
const STRUCTURES = new Set([
  'REVERSAL_CONFIRMED',
  'BOS_ONLY',
  'LINE_BREAK_ONLY',
  'BASE_BREAKOUT',
]);

/** @type {ReadonlySet<string>} */
const BREAK_STATES = new Set(['CONFIRMED', 'EARLY_CONFIRMED']);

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
 * @param {string} name
 * @returns {Record<string, *>}
 */
function requireObject(v, name) {
  if (!isPlainObject(v)) {
    throw new TypeError(`legacy-extract: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, *>} */ (v);
}

/**
 * @param {*} v
 * @param {string} name
 * @returns {boolean}
 */
function requireBoolean(v, name) {
  if (typeof v !== 'boolean') {
    throw new TypeError(`legacy-extract: ${name} must be a boolean, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {*} v
 * @param {string} name
 * @returns {string}
 */
function requireString(v, name) {
  if (typeof v !== 'string') {
    throw new TypeError(`legacy-extract: ${name} must be a string, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {*} v
 * @param {string} name
 * @returns {number}
 */
function requireInteger(v, name) {
  if (!isFiniteInteger(v)) {
    throw new TypeError(`legacy-extract: ${name} must be an integer, got ${String(v)}`);
  }
  return /** @type {number} */ (v);
}

/**
 * Read one legacy evidence entry; returns its value when status is VALID,
 * otherwise null (unavailable).
 *
 * @param {*} entry
 * @param {string} name
 * @returns {*} value or null when not VALID
 */
function validValue(entry, name) {
  const obj = requireObject(entry, name);
  const status = requireString(obj.status, `${name}.status`);
  if (status !== 'VALID') return null;
  return obj.value;
}

/**
 * Map the legacy RSI evidences to the bridge RSI evidence.
 *
 * @param {*} rsiBreakoutEntry
 * @param {*} rsiDivergenceEntry
 * @param {number} rsiOffsetBars
 * @returns {BridgeRsi | null}
 */
function mapRsi(rsiBreakoutEntry, rsiDivergenceEntry, rsiOffsetBars) {
  const breakoutValue = validValue(rsiBreakoutEntry, 'evidences.rsiBreakout');
  const divergenceValue = validValue(rsiDivergenceEntry, 'evidences.rsiDivergence');

  if (breakoutValue === null && divergenceValue === null) return null;

  let trendlineBreakDetected = false;
  if (breakoutValue !== null) {
    const obj = requireObject(breakoutValue, 'evidences.rsiBreakout.value');
    trendlineBreakDetected = obj.trendlineBreakDetected === true;
  }

  let divergenceDetected = false;
  let divergenceType = 'NONE';
  if (divergenceValue !== null) {
    const obj = requireObject(divergenceValue, 'evidences.rsiDivergence.value');
    divergenceDetected = obj.divergenceDetected === true;
    if (typeof obj.divergenceType === 'string') {
      divergenceType = obj.divergenceType;
    }
  }

  return {
    trendlineBreakDetected,
    divergenceDetected,
    divergenceType,
    offsetBars: rsiOffsetBars,
  };
}

/**
 * Map the legacy volume evidence to the bridge rvol.
 *
 * @param {*} volumeChangeEntry
 * @returns {number | null}
 */
function mapRvol(volumeChangeEntry) {
  const value = validValue(volumeChangeEntry, 'evidences.volumeChange');
  if (value === null) return null;
  const obj = requireObject(value, 'evidences.volumeChange.value');
  const ratio = obj.volumeRatio;
  if (!isFiniteNumber(ratio) || /** @type {number} */ (ratio) <= 0) return null;
  return /** @type {number} */ (ratio);
}

/**
 * Map the legacy liquidity sweep evidence to the bridge sweep.
 *
 * @param {*} liquiditySweepEntry
 * @returns {BridgeSweep | null}
 */
function mapSweep(liquiditySweepEntry) {
  const value = validValue(liquiditySweepEntry, 'evidences.liquiditySweep');
  if (value === null) return null;
  const obj = requireObject(value, 'evidences.liquiditySweep.value');

  if (obj.sweepDetected !== true) {
    return {
      sweepDetected: false,
      quality: 'NONE',
      isMajorEqualSweep: false,
      reactionConfirmed: false,
    };
  }

  const quality = requireString(obj.quality, 'evidences.liquiditySweep.value.quality');
  const upper = quality.toUpperCase();
  if (!upper.includes('WICK') && !upper.includes('STRUCT')) return null;

  return {
    sweepDetected: true,
    quality,
    isMajorEqualSweep: obj.isMajorEqualSweep === true,
    reactionConfirmed: obj.reactionConfirmed === true,
  };
}

/**
 * Read the existing engine's score evidences into canonical-bridge evidence.
 *
 * @param {LegacyExtractInput} input
 * @returns {BridgeEvidence}
 */
export function bridgeEvidenceFromLegacy(input) {
  const obj = requireObject(input, 'input');

  const evidences = requireObject(obj.evidences, 'evidences');
  const lineConfirmed = requireBoolean(obj.lineConfirmed, 'lineConfirmed');

  const breakState = requireString(obj.breakState, 'breakState');
  if (!BREAK_STATES.has(breakState)) {
    throw new Error(`legacy-extract: invalid breakState: ${JSON.stringify(breakState)}`);
  }

  const structure = requireString(obj.structure, 'structure');
  if (!STRUCTURES.has(structure)) {
    throw new Error(`legacy-extract: invalid structure: ${JSON.stringify(structure)}`);
  }

  const rsiOffsetBars = requireInteger(obj.rsiOffsetBars, 'rsiOffsetBars');

  return {
    lineConfirmed,
    structure: /** @type {Structure} */ (structure),
    breakState: /** @type {BreakState} */ (breakState),
    rsi: mapRsi(evidences.rsiBreakout, evidences.rsiDivergence, rsiOffsetBars),
    rvol: mapRvol(evidences.volumeChange),
    sweep: mapSweep(evidences.liquiditySweep),
  };
}

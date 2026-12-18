/**
 * OLYMPUS master spec v2.1 §9 — Opportunity Priority Score (FÖP).
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing inputs are errors (never silently defaulted).
 *
 * @module server/spec/fop
 */

/**
 * Timeframe weights for the TP component of FÖP.
 * @type {Readonly<Record<'1w'|'1d'|'4h'|'1h'|'15m', number>>}
 */
export const TF_WEIGHT = Object.freeze({
  '1w': 1,
  '1d': 0.92,
  '4h': 0.82,
  '1h': 0.7,
  '15m': 0.55,
});

/**
 * @param {number} x
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`fop: ${name} must be a finite number, got ${String(v)}`);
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
    throw new TypeError(`fop: ${name} must be a boolean, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {string}
 */
function requireString(v, name) {
  if (typeof v !== 'string') {
    throw new TypeError(`fop: ${name} must be a string, got ${String(v)}`);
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
    throw new TypeError(`fop: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, unknown>} */ (v);
}

/**
 * Strategic bonus from the strategic watchlist (SKP).
 *
 * Returns 0 when the symbol is not on the strategic list, when SKP is an
 * explicit `null`, or when SKP < 60. Otherwise clamps 5 + 10*(skp-60)/40 to
 * [5, 15]. A missing `skp` (undefined) is an error, never a silent 0.
 *
 * @param {{ onList: boolean, skp: number | null }} input
 * @returns {number}
 */
export function strategicBonus(input) {
  const obj = requireObject(input, 'strategicBonus input');
  const onList = requireBoolean(obj.onList, 'strategic.onList');
  if (!onList) return 0;

  if (!('skp' in obj)) {
    throw new TypeError('fop: strategic.skp is required when onList is true');
  }
  const skp = obj.skp;
  if (skp === null) return 0;
  if (typeof skp !== 'number' || !Number.isFinite(skp)) {
    throw new TypeError(`fop: strategic.skp must be a finite number or null, got ${String(skp)}`);
  }
  if (skp < 60) return 0;
  return clamp(5 + (10 * (skp - 60)) / 40, 5, 15);
}

/**
 * @typedef {Object} FopPenalties
 * @property {boolean} counterTrend
 * @property {number} late 0..10
 * @property {boolean} lowCoverage
 */

/**
 * @typedef {Object} FopInput
 * @property {number} tp
 * @property {'1w'|'1d'|'4h'|'1h'|'15m'} tf
 * @property {{ onList: boolean, skp: number | null }} strategic
 * @property {number} nestedTfCount
 * @property {number} macroScore
 * @property {number} rr
 * @property {number} akd
 * @property {FopPenalties} penalties
 */

/**
 * @typedef {Object} FopParts
 * @property {number} tpWeighted
 * @property {number} strategicBonus
 * @property {number} nestedBonus
 * @property {number} macroPoints
 * @property {number} rrBonus
 * @property {number} akdPoints
 * @property {number} counterTrendPenalty
 * @property {number} latePenalty
 * @property {number} lowCoveragePenalty
 */

/**
 * @typedef {Object} FopResult
 * @property {number} raw
 * @property {number} value
 * @property {FopParts} parts
 */

/**
 * Compute the Opportunity Priority Score.
 *
 * raw = tp*TF_WEIGHT[tf] + strategicBonus + NB + 0.8*clamp(macroScore,-10,10)
 *       + min(7, max(0, 2*(rr-2))) + clamp(akd,-5,5)
 *       - (counterTrend?10:0) - clamp(late,0,10) - (lowCoverage?5:0)
 * value = clamp(raw, 0, 100)
 *
 * @param {FopInput} input
 * @returns {FopResult}
 */
export function computeFop(input) {
  const obj = requireObject(input, 'computeFop input');

  const tp = requireFiniteNumber(obj.tp, 'tp');
  const tf = requireString(obj.tf, 'tf');
  if (!Object.prototype.hasOwnProperty.call(TF_WEIGHT, tf)) {
    throw new RangeError(`fop: unknown timeframe ${JSON.stringify(tf)}`);
  }
  const weight = TF_WEIGHT[/** @type {keyof typeof TF_WEIGHT} */ (tf)];

  const strategic = requireObject(obj.strategic, 'strategic');
  const sb = strategicBonus(/** @type {{ onList: boolean, skp: number | null }} */ (strategic));

  const nestedTfCount = requireFiniteNumber(obj.nestedTfCount, 'nestedTfCount');
  const macroScore = requireFiniteNumber(obj.macroScore, 'macroScore');
  const rr = requireFiniteNumber(obj.rr, 'rr');
  const akd = requireFiniteNumber(obj.akd, 'akd');

  const penalties = requireObject(obj.penalties, 'penalties');
  const counterTrend = requireBoolean(penalties.counterTrend, 'penalties.counterTrend');
  const late = requireFiniteNumber(penalties.late, 'penalties.late');
  const lowCoverage = requireBoolean(penalties.lowCoverage, 'penalties.lowCoverage');

  const tpWeighted = tp * weight;
  const nestedBonus = nestedTfCount >= 3 ? 10 : nestedTfCount === 2 ? 5 : 0;
  const macroPoints = 0.8 * clamp(macroScore, -10, 10);
  const rrBonus = Math.min(7, Math.max(0, 2 * (rr - 2)));
  const akdPoints = clamp(akd, -5, 5);
  const counterTrendPenalty = counterTrend ? 10 : 0;
  const latePenalty = clamp(late, 0, 10);
  const lowCoveragePenalty = lowCoverage ? 5 : 0;

  const raw =
    tpWeighted +
    sb +
    nestedBonus +
    macroPoints +
    rrBonus +
    akdPoints -
    counterTrendPenalty -
    latePenalty -
    lowCoveragePenalty;

  const value = clamp(raw, 0, 100);

  return {
    raw,
    value,
    parts: {
      tpWeighted,
      strategicBonus: sb,
      nestedBonus,
      macroPoints,
      rrBonus,
      akdPoints,
      counterTrendPenalty,
      latePenalty,
      lowCoveragePenalty,
    },
  };
}

/**
 * Minimum remaining return (%) by timeframe for non-late continuation.
 * @type {Readonly<Record<'1w'|'1d'|'4h'|'1h'|'15m', number>>}
 */
const REMAINING_MIN = Object.freeze({
  '1w': 15,
  '1d': 15,
  '4h': 10,
  '1h': 6,
  '15m': 3,
});

/**
 * Minimum remaining return (%) by timeframe for late continuation.
 * @type {Readonly<Record<'1w'|'1d'|'4h'|'1h'|'15m', number>>}
 */
const REMAINING_MIN_LATE = Object.freeze({
  '1w': 10,
  '1d': 10,
  '4h': 10,
  '1h': 6,
  '15m': 3,
});

/**
 * @typedef {Object} EligibilityInput
 * @property {number} tp
 * @property {string} breakState
 * @property {number} riskPerUnit
 * @property {number} remainingReturnPct
 * @property {'1w'|'1d'|'4h'|'1h'|'15m'} tf
 * @property {number} rr
 * @property {boolean} isLate
 * @property {string} dataQuality
 * @property {boolean} riskVeto
 */

/**
 * @typedef {Object} EligibilityResult
 * @property {boolean} eligible
 * @property {string[]} reasons
 */

/**
 * Eligibility gates for FÖP-001. The strategic bonus never affects eligibility.
 *
 * Requires tp >= 50, breakState CONFIRMED or EARLY_CONFIRMED, riskPerUnit > 0,
 * dataQuality not HALT/ANOMALY/UNKNOWN, riskVeto false; remaining return >= 15
 * (1w,1d), 10 (4h), 6 (1h), 3 (15m) and rr >= 2 when not late; when isLate:
 * remaining >= 10 (4h,1d,1w), 6 (1h), 3 (15m) and rr >= 1.5.
 *
 * @param {EligibilityInput} input
 * @returns {EligibilityResult}
 */
export function isEligible(input) {
  const obj = requireObject(input, 'isEligible input');

  const tp = requireFiniteNumber(obj.tp, 'tp');
  const breakState = requireString(obj.breakState, 'breakState');
  const riskPerUnit = requireFiniteNumber(obj.riskPerUnit, 'riskPerUnit');
  const remainingReturnPct = requireFiniteNumber(obj.remainingReturnPct, 'remainingReturnPct');
  const tf = requireString(obj.tf, 'tf');
  if (!Object.prototype.hasOwnProperty.call(REMAINING_MIN, tf)) {
    throw new RangeError(`fop: unknown timeframe ${JSON.stringify(tf)}`);
  }
  const rr = requireFiniteNumber(obj.rr, 'rr');
  const isLate = requireBoolean(obj.isLate, 'isLate');
  const dataQuality = requireString(obj.dataQuality, 'dataQuality');
  const riskVeto = requireBoolean(obj.riskVeto, 'riskVeto');

  /** @type {string[]} */
  const reasons = [];

  if (tp < 50) reasons.push('TP_BELOW_50');
  if (breakState !== 'CONFIRMED' && breakState !== 'EARLY_CONFIRMED') {
    reasons.push('BREAK_NOT_CONFIRMED');
  }
  if (!(riskPerUnit > 0)) reasons.push('RISK_PER_UNIT_NOT_POSITIVE');
  if (dataQuality === 'HALT' || dataQuality === 'ANOMALY' || dataQuality === 'UNKNOWN') {
    reasons.push('DATA_QUALITY_BLOCKED');
  }
  if (riskVeto) reasons.push('RISK_VETO');

  const key = /** @type {keyof typeof REMAINING_MIN} */ (tf);
  const minRemaining = isLate ? REMAINING_MIN_LATE[key] : REMAINING_MIN[key];
  if (remainingReturnPct < minRemaining) {
    reasons.push(isLate ? 'REMAINING_RETURN_BELOW_LATE_MIN' : 'REMAINING_RETURN_BELOW_MIN');
  }

  const minRr = isLate ? 1.5 : 2;
  if (rr < minRr) {
    reasons.push(isLate ? 'RR_BELOW_LATE_MIN' : 'RR_BELOW_MIN');
  }

  return { eligible: reasons.length === 0, reasons };
}

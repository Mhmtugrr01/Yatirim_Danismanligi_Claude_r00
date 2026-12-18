/**
 * Canonical bridge — OLYMPUS master spec v2.1 §6.10, §9.
 *
 * Bridges the existing engine's evidence to the spec kernel:
 *   techInputFromEvidence(e) -> PRICE-family input of computeTechnicalScore
 *   specTechScore(e)         -> computeTechnicalScore(techInputFromEvidence(e))
 *   specRankItem(ctx)        -> { candidateId, symbol, tp, fopValue, rr, eligible, reasons }
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing or wrong-typed inputs throw naming the offending field; nothing is
 * silently defaulted or invented.
 *
 * @module server/spec/canonical-bridge
 */

import { computeTechnicalScore } from './technical-score.mjs';
import { computeFop, isEligible } from './fop.mjs';

/**
 * @typedef {'REVERSAL_CONFIRMED' | 'BOS_ONLY' | 'LINE_BREAK_ONLY' | 'BASE_BREAKOUT'} Structure
 * @typedef {'CONFIRMED' | 'EARLY_CONFIRMED'} BreakState
 * @typedef {'REGULAR_DIV' | 'LINE_BREAK' | 'BOTH' | 'HIDDEN_DIV' | 'NONE' | 'UNKNOWN'} RsiType
 * @typedef {'REAL_WICK' | 'STRUCTURAL' | 'NONE' | 'UNKNOWN'} SweepKind
 *
 * @typedef {Object} EvidenceRsi
 * @property {boolean} trendlineBreakDetected
 * @property {boolean} divergenceDetected
 * @property {string} divergenceType
 * @property {number} offsetBars
 *
 * @typedef {Object} EvidenceSweep
 * @property {boolean} sweepDetected
 * @property {string} quality
 * @property {boolean} isMajorEqualSweep
 * @property {boolean} reactionConfirmed
 *
 * @typedef {Object} Evidence
 * @property {boolean} lineConfirmed
 * @property {Structure} structure
 * @property {BreakState} breakState
 * @property {EvidenceRsi | null} rsi
 * @property {number | null} rvol
 * @property {EvidenceSweep | null} sweep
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
 * @property {'CONFIRMED' | 'PROVISIONAL'} lineQuality
 * @property {Structure} structure
 * @property {BreakState} breakState
 * @property {RsiInput} rsi
 * @property {number | null} rvol
 * @property {SweepInput} sweep
 *
 * @typedef {Object} RankContext
 * @property {string} candidateId
 * @property {string} symbol
 * @property {'1w'|'1d'|'4h'|'1h'|'15m'} tf
 * @property {BreakState} breakState
 * @property {number} rr
 * @property {number} remainingReturnPct
 * @property {number} riskPerUnit
 * @property {import('./technical-score.mjs').TechnicalScoreResult} tech
 * @property {number | null} macroScore
 * @property {number | null} akd
 * @property {number} nestedTfCount
 * @property {{ onList: boolean, skp: number | null }} strategic
 * @property {boolean} isLate
 * @property {number} latePenalty
 * @property {boolean} counterTrend
 * @property {string} dataQuality
 * @property {boolean} riskVeto
 *
 * @typedef {Object} RankItem
 * @property {string} candidateId
 * @property {string} symbol
 * @property {number} tp
 * @property {number} fopValue
 * @property {number} rr
 * @property {boolean} eligible
 * @property {string[]} reasons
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
 * @returns {boolean}
 */
function requireBoolean(v, name) {
  if (typeof v !== 'boolean') {
    throw new TypeError(`canonical-bridge: ${name} must be a boolean, got ${String(v)}`);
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
    throw new TypeError(`canonical-bridge: ${name} must be a string, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {*} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (!isFiniteNumber(v)) {
    throw new TypeError(`canonical-bridge: ${name} must be a finite number, got ${String(v)}`);
  }
  return /** @type {number} */ (v);
}

/**
 * @param {*} v
 * @param {string} name
 * @returns {Record<string, *>}
 */
function requireObject(v, name) {
  if (!isPlainObject(v)) {
    throw new TypeError(`canonical-bridge: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, *>} */ (v);
}

/**
 * Divergence kind from the engine's divergenceType string.
 *
 * Case-insensitive: contains 'HIDDEN' -> hidden; contains 'REGULAR' or equals
 * 'BULLISH'/'BEARISH' -> regular; 'NONE' or '' -> none; anything else throws
 * naming divergenceType.
 *
 * @param {string} divergenceType
 * @returns {'hidden' | 'regular' | 'none'}
 */
function divergenceKind(divergenceType) {
  const upper = divergenceType.toUpperCase();
  if (upper.includes('HIDDEN')) return 'hidden';
  if (upper.includes('REGULAR') || upper === 'BULLISH' || upper === 'BEARISH') return 'regular';
  if (upper === 'NONE' || upper === '') return 'none';
  throw new Error(`canonical-bridge: invalid divergenceType: ${JSON.stringify(divergenceType)}`);
}

/**
 * Map the engine's RSI evidence to the spec RSI input.
 *
 * @param {EvidenceRsi | null} rsi
 * @returns {RsiInput}
 */
function mapRsi(rsi) {
  if (rsi === null) {
    return { type: 'UNKNOWN', offsetBars: 0 };
  }
  const obj = requireObject(rsi, 'rsi');
  const trendlineBreakDetected = requireBoolean(obj.trendlineBreakDetected, 'rsi.trendlineBreakDetected');
  const divergenceDetected = requireBoolean(obj.divergenceDetected, 'rsi.divergenceDetected');
  const divergenceType = requireString(obj.divergenceType, 'rsi.divergenceType');
  if (!isFiniteInteger(obj.offsetBars)) {
    throw new TypeError(`canonical-bridge: rsi.offsetBars must be an integer, got ${String(obj.offsetBars)}`);
  }
  const offsetBars = /** @type {number} */ (obj.offsetBars);

  const kind = divergenceDetected ? divergenceKind(divergenceType) : 'none';
  const regular = kind === 'regular';
  const hidden = kind === 'hidden';

  /** @type {RsiType} */
  let type;
  if (trendlineBreakDetected && regular) type = 'BOTH';
  else if (trendlineBreakDetected) type = 'LINE_BREAK';
  else if (regular) type = 'REGULAR_DIV';
  else if (hidden) type = 'HIDDEN_DIV';
  else type = 'NONE';

  return { type, offsetBars };
}

/**
 * Map the engine's sweep evidence to the spec sweep input.
 *
 * @param {EvidenceSweep | null} sweep
 * @returns {SweepInput}
 */
function mapSweep(sweep) {
  if (sweep === null) {
    return { kind: 'UNKNOWN', major: false, weakReaction: false };
  }
  const obj = requireObject(sweep, 'sweep');
  const sweepDetected = requireBoolean(obj.sweepDetected, 'sweep.sweepDetected');
  const quality = requireString(obj.quality, 'sweep.quality');
  const isMajorEqualSweep = requireBoolean(obj.isMajorEqualSweep, 'sweep.isMajorEqualSweep');
  const reactionConfirmed = requireBoolean(obj.reactionConfirmed, 'sweep.reactionConfirmed');

  if (!sweepDetected) {
    return { kind: 'NONE', major: false, weakReaction: false };
  }

  const upper = quality.toUpperCase();
  /** @type {SweepKind} */
  let kind;
  if (upper.includes('WICK')) kind = 'REAL_WICK';
  else if (upper.includes('STRUCT')) kind = 'STRUCTURAL';
  else {
    throw new Error(`canonical-bridge: invalid sweep quality: ${JSON.stringify(quality)}`);
  }

  return { kind, major: isMajorEqualSweep, weakReaction: !reactionConfirmed };
}

/**
 * Build the PRICE-family input of computeTechnicalScore from engine evidence.
 *
 * @param {Evidence} e
 * @returns {PriceFamilyInput}
 */
export function techInputFromEvidence(e) {
  const obj = requireObject(e, 'evidence');

  const lineConfirmed = requireBoolean(obj.lineConfirmed, 'lineConfirmed');
  const structure = requireString(obj.structure, 'structure');
  if (!STRUCTURES.has(structure)) {
    throw new Error(`canonical-bridge: invalid structure: ${JSON.stringify(structure)}`);
  }
  const breakState = requireString(obj.breakState, 'breakState');
  if (!BREAK_STATES.has(breakState)) {
    throw new Error(`canonical-bridge: invalid breakState: ${JSON.stringify(breakState)}`);
  }

  if (!('rsi' in obj)) {
    throw new TypeError('canonical-bridge: rsi is required (use null when unavailable)');
  }
  if (!('rvol' in obj)) {
    throw new TypeError('canonical-bridge: rvol is required (use null when unavailable)');
  }
  if (!('sweep' in obj)) {
    throw new TypeError('canonical-bridge: sweep is required (use null when unavailable)');
  }

  const rvol = obj.rvol;
  if (rvol !== null && !isFiniteNumber(rvol)) {
    throw new TypeError(`canonical-bridge: rvol must be a finite number or null, got ${String(rvol)}`);
  }

  return {
    family: 'PRICE',
    lineQuality: lineConfirmed ? 'CONFIRMED' : 'PROVISIONAL',
    structure: /** @type {Structure} */ (structure),
    breakState: /** @type {BreakState} */ (breakState),
    rsi: mapRsi(/** @type {EvidenceRsi | null} */ (obj.rsi)),
    rvol: /** @type {number | null} */ (rvol),
    sweep: mapSweep(/** @type {EvidenceSweep | null} */ (obj.sweep)),
  };
}

/**
 * Spec technical score from engine evidence.
 *
 * @param {Evidence} e
 * @returns {import('./technical-score.mjs').TechnicalScoreResult}
 */
export function specTechScore(e) {
  return computeTechnicalScore(techInputFromEvidence(e));
}

/**
 * Build a ranking item from the spec kernel: FÖP value and eligibility gates.
 *
 * An unavailable macro series is not invented: it scores 0 and triggers the
 * low-coverage penalty. An unavailable AKD scores 0.
 *
 * @param {RankContext} ctx
 * @returns {RankItem}
 */
export function specRankItem(ctx) {
  const obj = requireObject(ctx, 'rank context');

  const candidateId = requireString(obj.candidateId, 'candidateId');
  const symbol = requireString(obj.symbol, 'symbol');
  const tf = requireString(obj.tf, 'tf');
  const breakState = requireString(obj.breakState, 'breakState');
  const rr = requireFiniteNumber(obj.rr, 'rr');
  const remainingReturnPct = requireFiniteNumber(obj.remainingReturnPct, 'remainingReturnPct');
  const riskPerUnit = requireFiniteNumber(obj.riskPerUnit, 'riskPerUnit');

  const tech = requireObject(obj.tech, 'tech');
  const tp = requireFiniteNumber(tech.score, 'tech.score');
  const lowCoverage = requireBoolean(tech.lowCoverage, 'tech.lowCoverage');

  if (!('macroScore' in obj)) {
    throw new TypeError('canonical-bridge: macroScore is required (use null when unavailable)');
  }
  const macroScore = obj.macroScore;
  if (macroScore !== null && !isFiniteNumber(macroScore)) {
    throw new TypeError(`canonical-bridge: macroScore must be a finite number or null, got ${String(macroScore)}`);
  }

  if (!('akd' in obj)) {
    throw new TypeError('canonical-bridge: akd is required (use null when unavailable)');
  }
  const akd = obj.akd;
  if (akd !== null && !isFiniteNumber(akd)) {
    throw new TypeError(`canonical-bridge: akd must be a finite number or null, got ${String(akd)}`);
  }

  const nestedTfCount = requireFiniteNumber(obj.nestedTfCount, 'nestedTfCount');
  const strategic = requireObject(obj.strategic, 'strategic');
  const isLate = requireBoolean(obj.isLate, 'isLate');
  const latePenalty = requireFiniteNumber(obj.latePenalty, 'latePenalty');
  const counterTrend = requireBoolean(obj.counterTrend, 'counterTrend');
  const dataQuality = requireString(obj.dataQuality, 'dataQuality');
  const riskVeto = requireBoolean(obj.riskVeto, 'riskVeto');

  const fop = computeFop({
    tp,
    tf: /** @type {'1w'|'1d'|'4h'|'1h'|'15m'} */ (tf),
    strategic: /** @type {{ onList: boolean, skp: number | null }} */ (strategic),
    nestedTfCount,
    macroScore: macroScore ?? 0,
    rr,
    akd: akd ?? 0,
    penalties: {
      counterTrend,
      late: latePenalty,
      lowCoverage: lowCoverage || macroScore === null,
    },
  });

  const eligibility = isEligible({
    tp,
    breakState,
    riskPerUnit,
    remainingReturnPct,
    tf: /** @type {'1w'|'1d'|'4h'|'1h'|'15m'} */ (tf),
    rr,
    isLate,
    dataQuality,
    riskVeto,
  });

  return {
    candidateId,
    symbol,
    tp,
    fopValue: fop.value,
    rr,
    eligible: eligibility.eligible,
    reasons: eligibility.reasons,
  };
}

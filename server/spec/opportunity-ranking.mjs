/**
 * OLYMPUS master spec v2.1 §9 — deterministic FÖP ordering.
 *
 * Replaces the legacy T2-R:R-first comparator. Pure functions only: no I/O,
 * no network, no globals, no Date.now(), no random. Missing or malformed
 * inputs are errors (never silently defaulted).
 *
 * @module server/spec/opportunity-ranking
 */

/**
 * Eligibility threshold for the TP component (spec §6.10 / §9).
 * @type {number}
 */
export const SPEC_ELIGIBILITY_THRESHOLD = 50;

/**
 * @typedef {Object} SpecOpportunity
 * @property {string} candidateId
 * @property {string} symbol
 * @property {number} fopValue
 * @property {number} rr
 * @property {boolean} eligible
 */

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`opportunity-ranking: ${name} must be a finite number, got ${String(v)}`);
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
    throw new TypeError(`opportunity-ranking: ${name} must be a boolean, got ${String(v)}`);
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
    throw new TypeError(`opportunity-ranking: ${name} must be a string, got ${String(v)}`);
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
    throw new TypeError(`opportunity-ranking: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, unknown>} */ (v);
}

/**
 * Validate and normalize one opportunity item.
 *
 * @param {unknown} item
 * @param {string} label
 * @returns {SpecOpportunity}
 */
function normalizeOpportunity(item, label) {
  const obj = requireObject(item, label);
  const candidateId = requireString(obj.candidateId, `${label}.candidateId`);
  const symbol = requireString(obj.symbol, `${label}.symbol`);
  const fopValue = requireFiniteNumber(obj.fopValue, `${label}.fopValue`);
  const rr = requireFiniteNumber(obj.rr, `${label}.rr`);
  const eligible = requireBoolean(obj.eligible, `${label}.eligible`);
  return { candidateId, symbol, fopValue, rr, eligible };
}

/**
 * Plain code-unit string comparison (never localeCompare).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Deterministic FÖP comparator (spec §9).
 *
 * Order: eligible first; fopValue descending; rr descending; symbol ascending;
 * candidateId ascending. Returns a negative number when `a` ranks before `b`.
 *
 * @param {SpecOpportunity} a
 * @param {SpecOpportunity} b
 * @returns {number}
 */
export function compareSpecOpportunities(a, b) {
  const left = normalizeOpportunity(a, 'compareSpecOpportunities(a)');
  const right = normalizeOpportunity(b, 'compareSpecOpportunities(b)');

  if (left.eligible !== right.eligible) {
    return left.eligible ? -1 : 1;
  }
  if (left.fopValue !== right.fopValue) {
    return right.fopValue - left.fopValue;
  }
  if (left.rr !== right.rr) {
    return right.rr - left.rr;
  }
  const bySymbol = compareStrings(left.symbol, right.symbol);
  if (bySymbol !== 0) return bySymbol;
  return compareStrings(left.candidateId, right.candidateId);
}

/**
 * Rank opportunities into a new sorted array without mutating the input
 * array or any of its items.
 *
 * @param {ReadonlyArray<SpecOpportunity>} list
 * @returns {SpecOpportunity[]}
 */
export function rankOpportunities(list) {
  if (!Array.isArray(list)) {
    throw new TypeError(`opportunity-ranking: list must be an array, got ${String(list)}`);
  }
  const normalized = list.map((item, index) => normalizeOpportunity(item, `list[${index}]`));
  return normalized.slice().sort(compareSpecOpportunities);
}

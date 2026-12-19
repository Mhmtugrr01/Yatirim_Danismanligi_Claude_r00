/**
 * Central configuration kernel (OLYMPUS master spec v2.1, Appendix C).
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 *
 * Value schema (Appendix C):
 *   { value: any, status: 'PROV' | 'APPROVED', version: string,
 *     approved_at: string | null, approved_by: string | null }
 *
 * @typedef {'PROV' | 'APPROVED'} ConfigStatus
 * @typedef {'live' | 'paper' | 'backtest' | 'shadow'} ConfigMode
 *
 * @typedef {Object} ConfigEntry
 * @property {*} value
 * @property {ConfigStatus} status
 * @property {string} version
 * @property {string | null} approved_at
 * @property {string | null} approved_by
 *
 * @typedef {Record<string, ConfigEntry>} Config
 */

const REQUIRED_PROPS = ['value', 'status', 'version', 'approved_at', 'approved_by'];
const VALID_STATUSES = ['PROV', 'APPROVED'];
const VALID_MODES = ['live', 'paper', 'backtest', 'shadow'];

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
function isNonEmptyString(v) {
  return typeof v === 'string' && v.length > 0;
}

/**
 * Internal helper: decides whether an entry is well-formed and whether it is
 * live-approved. Used by validateConfig, getValue and checkLiveReady so the
 * strictness rules live in exactly one place.
 *
 * Well-formed means: a plain object with own properties value, status, version,
 * approved_at and approved_by; status is PROV or APPROVED; version is a string;
 * approved_at and approved_by are string or null (never absent, never undefined).
 *
 * Live-approved means: well-formed, status APPROVED, and approved_at and
 * approved_by are non-empty strings.
 *
 * @param {*} entry
 * @returns {{ wellFormed: boolean, liveApproved: boolean, errors: string[] }}
 */
function inspectEntry(entry) {
  /** @type {string[]} */
  const errors = [];

  if (!isPlainObject(entry)) {
    return { wellFormed: false, liveApproved: false, errors: ['entry is not an object'] };
  }

  for (const prop of REQUIRED_PROPS) {
    if (!Object.prototype.hasOwnProperty.call(entry, prop)) {
      errors.push(`missing property '${prop}'`);
    }
  }

  const has = (prop) => Object.prototype.hasOwnProperty.call(entry, prop);

  if (has('status') && !VALID_STATUSES.includes(entry.status)) {
    errors.push(`invalid status '${String(entry.status)}' (must be PROV or APPROVED)`);
  }

  if (has('value') && entry.value === undefined) {
    errors.push('value must not be undefined');
  }

  if (has('version') && typeof entry.version !== 'string') {
    errors.push('version must be a string');
  }

  if (has('approved_at') && entry.approved_at !== null && typeof entry.approved_at !== 'string') {
    errors.push('approved_at must be a string or null');
  }

  if (has('approved_by') && entry.approved_by !== null && typeof entry.approved_by !== 'string') {
    errors.push('approved_by must be a string or null');
  }

  const wellFormed = errors.length === 0;

  const liveApproved =
    wellFormed &&
    entry.status === 'APPROVED' &&
    isNonEmptyString(entry.approved_at) &&
    isNonEmptyString(entry.approved_by);

  return { wellFormed, liveApproved, errors };
}

/**
 * Validate a whole config object against the Appendix C value schema.
 *
 * @param {Config} cfg
 * @returns {string[]} list of error strings; each error names the offending key
 */
export function validateConfig(cfg) {
  /** @type {string[]} */
  const errors = [];

  if (!isPlainObject(cfg)) {
    return ['config must be an object'];
  }

  for (const key of Object.keys(cfg)) {
    const entry = cfg[key];
    const { wellFormed, errors: entryErrors } = inspectEntry(entry);

    if (!wellFormed) {
      for (const e of entryErrors) {
        errors.push(`${key}: ${e}`);
      }
      continue;
    }

    if (entry.status === 'APPROVED') {
      if (!isNonEmptyString(entry.approved_at)) {
        errors.push(`${key}: APPROVED requires a non-empty approved_at`);
      }
      if (!isNonEmptyString(entry.approved_by)) {
        errors.push(`${key}: APPROVED requires a non-empty approved_by`);
      }
    }
  }

  return errors;
}

/**
 * Read a config value.
 *
 * Throws an Error naming the key if the key is unknown, if the entry is
 * malformed (in every mode), or if mode is 'live' and the entry is not
 * live-approved. Never returns undefined as a silent fallback.
 *
 * @param {Config} cfg
 * @param {string} key
 * @param {ConfigMode} mode
 * @returns {*}
 */
export function getValue(cfg, key, mode) {
  if (!VALID_MODES.includes(mode)) {
    throw new Error(`config key '${key}': invalid mode '${String(mode)}'`);
  }

  if (!isPlainObject(cfg) || !Object.prototype.hasOwnProperty.call(cfg, key)) {
    throw new Error(`config key '${key}' is unknown`);
  }

  const entry = cfg[key];
  const { wellFormed, liveApproved, errors } = inspectEntry(entry);

  if (!wellFormed) {
    throw new Error(`config key '${key}' is malformed: ${errors.join('; ')}`);
  }

  if (mode === 'live' && !liveApproved) {
    throw new Error(`config key '${key}' is not live-approved (status ${entry.status})`);
  }

  return entry.value;
}

/**
 * Check whether every key on the live decision path is live-ready.
 *
 * @param {Config} cfg
 * @param {string[]} liveKeys
 * @returns {{ ready: boolean, missing: string[] }}
 */
export function checkLiveReady(cfg, liveKeys) {
  /** @type {string[]} */
  const missing = [];

  for (const key of liveKeys) {
    if (!isPlainObject(cfg) || !Object.prototype.hasOwnProperty.call(cfg, key)) {
      missing.push(key);
      continue;
    }

    const { liveApproved } = inspectEntry(cfg[key]);
    if (!liveApproved) {
      missing.push(key);
    }
  }

  return { ready: missing.length === 0, missing };
}

/**
 * Assert that every key on the live decision path is live-ready.
 * Throws an Error listing every missing key.
 *
 * @param {Config} cfg
 * @param {string[]} liveKeys
 * @returns {void}
 */
export function assertLiveReady(cfg, liveKeys) {
  const { ready, missing } = checkLiveReady(cfg, liveKeys);
  if (!ready) {
    throw new Error(`live config not ready; missing or unapproved keys: ${missing.join(', ')}`);
  }
}

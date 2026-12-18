/**
 * OLYMPUS master spec v2.1 §11.3 — Top-10 technical radar per asset class.
 *
 * Pure functions only: no I/O, no network, no globals, no Date.now(), no random.
 * Missing inputs are errors (never silently defaulted).
 *
 * @module server/spec/radar
 */

/**
 * Maximum number of radar entries per asset class.
 * @type {number}
 */
export const RADAR_MAX = 10;

/**
 * Minimum FÖP margin a newcomer needs over the weakest entry of a full class
 * to be admitted (hysteresis).
 * @type {number}
 */
export const RADAR_ENTRY_MARGIN = 8;

/**
 * @typedef {Object} RadarEntry
 * @property {string} id
 * @property {string} cls
 * @property {number} fop
 */

/**
 * @typedef {Object} RadarInput
 * @property {RadarEntry[]} current
 * @property {RadarEntry[]} candidates
 */

/**
 * @typedef {Object} RadarResult
 * @property {RadarEntry[]} radar
 * @property {string[]} added
 * @property {string[]} removed
 * @property {string[]} logged
 */

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {Record<string, unknown>}
 */
function requireObject(v, name) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new TypeError(`radar: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, unknown>} */ (v);
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {string}
 */
function requireNonEmptyString(v, name) {
  if (typeof v !== 'string' || v.length === 0) {
    throw new TypeError(`radar: ${name} must be a non-empty string, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`radar: ${name} must be a finite number, got ${String(v)}`);
  }
  return v;
}

/**
 * Validate and normalize a list of entries, rejecting duplicate ids.
 *
 * @param {unknown} list
 * @param {string} name
 * @returns {RadarEntry[]}
 */
function normalizeEntries(list, name) {
  if (!Array.isArray(list)) {
    throw new TypeError(`radar: ${name} must be an array, got ${String(list)}`);
  }
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {RadarEntry[]} */
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = requireObject(list[i], `${name}[${i}]`);
    const id = requireNonEmptyString(raw.id, `${name}[${i}].id`);
    const cls = requireNonEmptyString(raw.cls, `${name}[${i}].cls`);
    const fop = requireFiniteNumber(raw.fop, `${name}[${i}].fop`);
    if (seen.has(id)) {
      throw new Error(`radar: duplicate id "${id}" in ${name}`);
    }
    seen.add(id);
    out.push({ id, cls, fop });
  }
  return out;
}

/**
 * Comparator: fop descending, then id ascending.
 *
 * @param {RadarEntry} a
 * @param {RadarEntry} b
 * @returns {number}
 */
function byFopDescIdAsc(a, b) {
  if (a.fop !== b.fop) return b.fop - a.fop;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * Comparator for the final radar: cls ascending, fop descending, id ascending.
 *
 * @param {RadarEntry} a
 * @param {RadarEntry} b
 * @returns {number}
 */
function byClsAscFopDescIdAsc(a, b) {
  if (a.cls !== b.cls) return a.cls < b.cls ? -1 : 1;
  return byFopDescIdAsc(a, b);
}

/**
 * Update the Top-10 technical radar per asset class.
 *
 * Phase 1: copy current (never mutate inputs).
 * Phase 2: every candidate whose id is already on the radar (same id, any cls)
 *          replaces that entry's fop and cls first (no duplicate, not 'added').
 * Phase 3: if a class holds more than RADAR_MAX, keep the RADAR_MAX best
 *          (fop desc, id asc) and list the rest in removed.
 * Phase 4: process the remaining new candidates in fop-descending order: a free
 *          slot in the class takes the candidate; a full class admits it only if
 *          its fop >= weakest fop in that class + RADAR_ENTRY_MARGIN, removing the
 *          weakest; otherwise its id goes to logged.
 *
 * @param {RadarInput} input
 * @returns {RadarResult}
 */
export function updateRadar(input) {
  const obj = requireObject(input, 'updateRadar input');
  const current = normalizeEntries(obj.current, 'current');
  const candidates = normalizeEntries(obj.candidates, 'candidates');

  // Phase 1: copy current (never mutate inputs).
  /** @type {RadarEntry[]} */
  const entries = current.map((e) => ({ id: e.id, cls: e.cls, fop: e.fop }));

  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const removed = [];
  /** @type {string[]} */
  const logged = [];

  // Phase 2: existing ids are updated first (same id, any cls).
  /** @type {Map<string, RadarEntry>} */
  const byId = new Map();
  for (const e of entries) byId.set(e.id, e);

  /** @type {RadarEntry[]} */
  const newcomers = [];
  for (const cand of candidates) {
    const existing = byId.get(cand.id);
    if (existing) {
      existing.fop = cand.fop;
      existing.cls = cand.cls;
    } else {
      newcomers.push({ id: cand.id, cls: cand.cls, fop: cand.fop });
    }
  }

  // Phase 3: trim over-capacity classes, keeping the RADAR_MAX best.
  /** @type {Map<string, RadarEntry[]>} */
  const byClass = new Map();
  for (const e of entries) {
    const bucket = byClass.get(e.cls);
    if (bucket) bucket.push(e);
    else byClass.set(e.cls, [e]);
  }

  /** @type {RadarEntry[]} */
  const kept = [];
  for (const [cls, bucket] of byClass) {
    if (bucket.length > RADAR_MAX) {
      const sorted = bucket.slice().sort(byFopDescIdAsc);
      const keep = sorted.slice(0, RADAR_MAX);
      const drop = sorted.slice(RADAR_MAX);
      for (const d of drop) removed.push(d.id);
      byClass.set(cls, keep);
      for (const k of keep) kept.push(k);
    } else {
      for (const k of bucket) kept.push(k);
    }
  }

  // Rebuild the id index after trimming.
  byId.clear();
  for (const e of kept) byId.set(e.id, e);

  // Phase 4: process remaining new candidates in fop-descending order.
  const ordered = newcomers.slice().sort(byFopDescIdAsc);
  for (const cand of ordered) {
    const bucket = byClass.get(cand.cls);
    if (!bucket) {
      byClass.set(cand.cls, [cand]);
      byId.set(cand.id, cand);
      added.push(cand.id);
      continue;
    }
    if (bucket.length < RADAR_MAX) {
      bucket.push(cand);
      byId.set(cand.id, cand);
      added.push(cand.id);
      continue;
    }
    // Full class: find the weakest entry (lowest fop, then highest id).
    let weakestIdx = 0;
    for (let i = 1; i < bucket.length; i += 1) {
      const w = bucket[weakestIdx];
      const b = bucket[i];
      if (b.fop < w.fop || (b.fop === w.fop && b.id > w.id)) {
        weakestIdx = i;
      }
    }
    const weakest = bucket[weakestIdx];
    if (cand.fop >= weakest.fop + RADAR_ENTRY_MARGIN) {
      bucket.splice(weakestIdx, 1);
      byId.delete(weakest.id);
      removed.push(weakest.id);
      bucket.push(cand);
      byId.set(cand.id, cand);
      added.push(cand.id);
    } else {
      logged.push(cand.id);
    }
  }

  // Final radar: sorted by cls ascending, fop descending, id ascending.
  /** @type {RadarEntry[]} */
  const radar = [];
  for (const bucket of byClass.values()) {
    for (const e of bucket) radar.push({ id: e.id, cls: e.cls, fop: e.fop });
  }
  radar.sort(byClsAscFopDescIdAsc);

  return { radar, added, removed, logged };
}

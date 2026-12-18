/**
 * OLYMPUS master spec v2.1 §13 — Telegram signal text.
 *
 * The system only produces signals; the owner executes manually (no order is
 * ever sent). Pure functions only: no I/O, no network, no globals, no
 * Date.now(), no random. Missing or wrong-typed inputs are errors naming the
 * field; no value is ever invented or printed as `undefined`.
 *
 * @module server/spec/signal-message
 */

/** Maximum length of a single Telegram message. */
export const MAX_MESSAGE_LENGTH = 4096;

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {string}
 */
function requireString(v, name) {
  if (typeof v !== 'string' || v.length === 0) {
    throw new TypeError(`signal-message: ${name} must be a non-empty string, got ${String(v)}`);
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
    throw new TypeError(`signal-message: ${name} must be a finite number, got ${String(v)}`);
  }
  return v;
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {string[]}
 */
function requireStringArray(v, name) {
  if (!Array.isArray(v)) {
    throw new TypeError(`signal-message: ${name} must be an array of strings, got ${String(v)}`);
  }
  for (let i = 0; i < v.length; i += 1) {
    if (typeof v[i] !== 'string') {
      throw new TypeError(`signal-message: ${name}[${i}] must be a string, got ${String(v[i])}`);
    }
  }
  return /** @type {string[]} */ (v);
}

/**
 * @param {unknown} v
 * @param {string} name
 * @returns {Record<string, unknown>}
 */
function requireObject(v, name) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new TypeError(`signal-message: ${name} must be an object, got ${String(v)}`);
  }
  return /** @type {Record<string, unknown>} */ (v);
}

/**
 * @typedef {Object} SignalInput
 * @property {string} symbol
 * @property {string} cls
 * @property {string} tf
 * @property {string} side
 * @property {string} label
 * @property {number} fop
 * @property {number} tp
 * @property {string} entry decimal string, printed as given
 * @property {string} stop decimal string, printed as given
 * @property {string} t1 decimal string, printed as given
 * @property {string} t2 decimal string, printed as given
 * @property {number} rr
 * @property {string} quantity decimal string, printed as given
 * @property {string} riskUsd decimal string, printed as given
 * @property {string[]} reasons
 */

/**
 * Format the Telegram signal text (plain text, no HTML).
 *
 * Lines:
 *   '<symbol> · <cls> · <tf> · <side> · <label>'
 *   'FÖP <fop with 2 decimals> · TP <tp>'
 *   'Giriş <entry> · Stop <stop> · T1 <t1> · T2 <t2> · R/R <rr with 2 decimals>'
 *   'Miktar <quantity> · Risk <riskUsd> USD'
 *   'Gerekçe: <reasons joined with ; >'
 *   'Bu bir sinyaldir. Emir gönderilmez; işlemi manuel uygularsın.'
 *
 * @param {SignalInput} input
 * @returns {string}
 */
export function formatSignal(input) {
  const obj = requireObject(input, 'formatSignal input');

  const symbol = requireString(obj.symbol, 'symbol');
  const cls = requireString(obj.cls, 'cls');
  const tf = requireString(obj.tf, 'tf');
  const side = requireString(obj.side, 'side');
  const label = requireString(obj.label, 'label');
  const fop = requireFiniteNumber(obj.fop, 'fop');
  const tp = requireFiniteNumber(obj.tp, 'tp');
  const entry = requireString(obj.entry, 'entry');
  const stop = requireString(obj.stop, 'stop');
  const t1 = requireString(obj.t1, 't1');
  const t2 = requireString(obj.t2, 't2');
  const rr = requireFiniteNumber(obj.rr, 'rr');
  const quantity = requireString(obj.quantity, 'quantity');
  const riskUsd = requireString(obj.riskUsd, 'riskUsd');
  const reasons = requireStringArray(obj.reasons, 'reasons');

  const lines = [
    `${symbol} · ${cls} · ${tf} · ${side} · ${label}`,
    `FÖP ${fop.toFixed(2)} · TP ${tp}`,
    `Giriş ${entry} · Stop ${stop} · T1 ${t1} · T2 ${t2} · R/R ${rr.toFixed(2)}`,
    `Miktar ${quantity} · Risk ${riskUsd} USD`,
    `Gerekçe: ${reasons.join('; ')}`,
    'Bu bir sinyaldir. Emir gönderilmez; işlemi manuel uygularsın.',
  ];

  const message = lines.join('\n');
  if (message.length >= MAX_MESSAGE_LENGTH) {
    throw new RangeError(
      `signal-message: formatted message is ${message.length} chars, must be under ${MAX_MESSAGE_LENGTH}`,
    );
  }
  return message;
}

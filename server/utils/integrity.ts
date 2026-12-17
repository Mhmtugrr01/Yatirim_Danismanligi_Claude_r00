/**
 * FAIL-CLOSED NUMERIC INTEGRITY HELPERS
 *
 * Missing or non-finite market/analysis data must never be replaced by a
 * synthetic number. Callers either:
 *   - requireFinite()/requirePositiveFinite(): reject the symbol/candidate, or
 *   - optionalFinite(): explicitly handle null (skip, N/A, exclude ranking).
 */
export class DataIntegrityError extends Error {
  constructor(message: string) {
    super(`[DataIntegrityError] ${message}`);
    this.name = 'DataIntegrityError';
  }
}

export function requireFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DataIntegrityError(`${label} eksik veya sonlu değil`);
  }
  return value;
}

export function requirePositiveFinite(value: unknown, label: string): number {
  const n = requireFinite(value, label);
  if (n <= 0) {
    throw new DataIntegrityError(`${label} pozitif değil (${n})`);
  }
  return n;
}

export function optionalFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function optionalPositiveFinite(value: unknown): number | null {
  const n = optionalFinite(value);
  return n !== null && n > 0 ? n : null;
}

/** Coerce a numeric string/number to a finite number, otherwise null. */
export function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Display helper: never turn missing data into 0. */
export function formatFinite(value: unknown, digits = 2): string {
  const n = finiteNumber(value);
  return n === null ? 'N/A' : n.toFixed(digits);
}

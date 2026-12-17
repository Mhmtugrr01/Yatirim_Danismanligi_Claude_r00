/**
 * FAIL-CLOSED TRIAGE CLASSIFIER (shared by triage.mjs and oracle.ts)
 *
 * REAL    -> fallback fabricates a market/analysis value, OR the expression is
 *            ambiguous. Missing input must never be replaced by a number.
 * BENIGN  -> config/retry/timeout/ID/fixture defaults that do not represent
 *            market or analysis values. Whitelisted with a reason.
 * RANKING -> ranking/score default. Allowed only when the input was validated
 *            and missing items are excluded from ranking; the code that owns
 *            the expression must enforce that rule.
 *
 * REVIEW is intentionally never returned: ambiguous input is REAL (fail-closed).
 */

const RANKING =
  /(\bcuratorScore\b|\boverallScore\b|\bsignalStrengthScore\b|\bscore\b|\brank(?:ing)?\b)/i;

const BENIGN =
  /\b(timeout|retry|delay|backoff|ttl|cache|interval|port|limit|tolerance|spread|slippage|commission|fee|cost|id|uuid|fixture|batchSize|concurrency|pollInterval)\b/i;

// No leading \b on camelCase tokens: m15VolumeRatio / initialPrice must match.
const MARKET =
  /(rsi\w*|\brr\b|riskreward\w*|price\w*|stop\w*|entry\w*|target\w*|t[123]\b|volume\w*|close\w*|open\w*|high\w*|low\w*|sweep\w*|choch\w*|invalidation\w*|potential\w*|percent(?:age)?\w*|wick\w*|\bpoc\b|atr\w*|excursion\w*|penetration\w*|dxy\w*|vix\w*|usdt\w*|usd\w*|pegged\w*|fib\w*|support\w*|resistance\w*|exhaust\w*|mtf\w*|macro\w*)/i;

export const CLASSES = Object.freeze(["REAL", "BENIGN", "RANKING", "REVIEW"]);

export function classifyExpression(expression) {
  const expr = String(expression || "");

  if (RANKING.test(expr)) {
    return {
      class: "RANKING",
      reason:
        "Sıralama/skor varsayılanı; yalnız girdi doğrulanmışsa serbest, eksik girdi sıralamaya giremez."
    };
  }

  if (BENIGN.test(expr)) {
    return {
      class: "BENIGN",
      reason: "Config/retry/timeout/ID/fixture bağlamı; piyasa veya analiz değeri değil."
    };
  }

  if (MARKET.test(expr)) {
    return {
      class: "REAL",
      reason: "Piyasa/analiz değerini uyduran fallback; eksik girdi sayıya çevrilemez."
    };
  }

  return {
    class: "REAL",
    reason: "Belirsiz fallback; fail-closed gereği REAL sayıldı."
  };
}

export function classifyFinding(finding) {
  return classifyExpression(finding?.expression);
}

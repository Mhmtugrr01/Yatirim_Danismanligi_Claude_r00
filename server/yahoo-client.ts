import * as YahooFinanceNS from 'yahoo-finance2';

/**
 * yahoo-finance2 ships ESM and CJS builds. Depending on the bundler/runtime,
 * the default export can be a class, an instance, or a namespace object.
 * Resolve all three shapes so the production CJS bundle never crashes.
 */
function resolveYahoo(mod: any): any {
  if (typeof mod === 'function') return mod;
  if (mod && typeof mod.default === 'function') return mod.default;
  if (mod && mod.default && typeof mod.default.quote === 'function') return mod.default;
  if (mod && typeof mod.quote === 'function') return mod;
  return null;
}

const resolved =
  resolveYahoo(YahooFinanceNS as any) ??
  resolveYahoo((YahooFinanceNS as any)?.default) ??
  (YahooFinanceNS as any)?.default ??
  YahooFinanceNS;

let yahooInstance: any;
try {
  yahooInstance =
    typeof resolved === 'function'
      ? new (resolved as any)({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
      : resolved;
} catch {
  yahooInstance = resolved;
}

if (!yahooInstance || typeof yahooInstance.quote !== 'function' || typeof yahooInstance.chart !== 'function') {
  console.error(
    '[YahooClient] yahoo-finance2 interop failed: quote/chart methods are unavailable. ' +
      'Market data and factory quotes will report N/A instead of fabricating values.'
  );
}

export default yahooInstance;

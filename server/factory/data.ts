/**
 * FACTORY DATA GATEWAY
 *
 * Every value that reaches an agent goes through this file.
 * A missing value becomes UNAVAILABLE with a reason; it is never replaced by a default.
 */

import yf from '../yahoo-client';
import { getMacroSnapshot, getAssetUniverse, getUsdTryRate } from '../market-data';
import { getSignalsStore, getPerformanceMetrics } from '../signal-db';
import type { MacroSnapshot, SignalOpportunity } from '../types';
import type { DataPoint, Dataset } from './types';

const QUOTE_TTL_MS = 60 * 1000;
const HIST_TTL_MS = 6 * 60 * 60 * 1000;
const FRED_TTL_MS = 6 * 60 * 60 * 1000;

const quoteCache = new Map<string, { at: number; data: any }>();
const histCache = new Map<string, { at: number; data: Candle[] }>();
const fredCache = new Map<string, { at: number; data: FredObservation[] | null }>();

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface FredObservation {
  date: string;
  value: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function finite(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function makePoint(
  id: string,
  label: string,
  value: number | string | null,
  unit: string,
  source: string,
  sourceTier: DataPoint['sourceTier'],
  asOf: number,
  staleAfterMs: number,
  extra: Partial<DataPoint> = {}
): DataPoint {
  const numeric = typeof value === 'number' ? value : null;
  const status: DataPoint['status'] =
    value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))
      ? 'UNAVAILABLE'
      : 'VALID';
  return {
    id,
    label,
    value: numeric !== null ? numeric : value,
    unit,
    status,
    source,
    sourceTier,
    asOf,
    staleAfterMs,
    ...extra
  };
}

function unavailable(
  id: string,
  label: string,
  unit: string,
  reason: string,
  source = 'N/A'
): DataPoint {
  return makePoint(id, label, null, unit, source, 'SECONDARY', Date.now(), 24 * 60 * 60 * 1000, {
    status: 'UNAVAILABLE',
    note: reason
  });
}

async function fetchFred(seriesId: string, limit = 24): Promise<FredObservation[] | null> {
  const key = process.env.FRED_API_KEY;
  if (!key) return null;
  const cached = fredCache.get(seriesId);
  if (cached && Date.now() - cached.at < FRED_TTL_MS) return cached.data;

  try {
    const url =
      `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(seriesId)}` +
      `&api_key=${encodeURIComponent(key)}&file_type=json&sort_order=desc&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`FRED ${seriesId} HTTP ${res.status}`);
    const json: any = await res.json();
    const rows: FredObservation[] = (json?.observations || [])
      .filter((o: any) => o && o.value !== '.' && Number.isFinite(Number(o.value)))
      .map((o: any) => ({ date: String(o.date), value: Number(o.value) }));
    fredCache.set(seriesId, { at: Date.now(), data: rows });
    return rows;
  } catch (err: any) {
    console.warn(`[FactoryData] FRED ${seriesId} unavailable:`, err?.message || err);
    fredCache.set(seriesId, { at: Date.now(), data: null });
    return null;
  }
}

function yoyFromMonthly(rows: FredObservation[] | null): number | null {
  if (!rows || rows.length < 13) return null;
  const latest = rows[0];
  const latestTime = new Date(latest.date).getTime();
  const target = latestTime - 365 * 24 * 60 * 60 * 1000;
  let prior: FredObservation | null = null;
  for (const row of rows) {
    if (new Date(row.date).getTime() <= target) {
      prior = row;
      break;
    }
  }
  if (!prior || prior.value <= 0) return null;
  return Number((((latest.value / prior.value) - 1) * 100).toFixed(2));
}

async function fetchQuoteMap(symbols: string[]): Promise<Record<string, any>> {
  const cacheKey = symbols.join(',');
  const cached = quoteCache.get(cacheKey);
  if (cached && Date.now() - cached.at < QUOTE_TTL_MS) return cached.data;

  const out: Record<string, any> = {};
  try {
    const res: any = await yf.quote(symbols);
    const list = Array.isArray(res) ? res : [res];
    for (const q of list) {
      if (q && q.symbol) out[String(q.symbol).toUpperCase()] = q;
    }
  } catch (err: any) {
    console.warn('[FactoryData] Yahoo batch quote failed:', err?.message || err);
  }
  quoteCache.set(cacheKey, { at: Date.now(), data: out });
  return out;
}

export async function getCandles(symbol: string, years = 10): Promise<Candle[]> {
  const cacheKey = `${symbol}:${years}`;
  const cached = histCache.get(cacheKey);
  if (cached && Date.now() - cached.at < HIST_TTL_MS) return cached.data;

  try {
    const period1 = new Date(Date.now() - years * 365 * 24 * 60 * 60 * 1000);
    const res: any = await yf.chart(symbol, { period1, interval: '1d' });
    const quotes: any[] = res?.quotes || [];
    const candles: Candle[] = quotes
      .filter(
        (q: any) =>
          q &&
          Number.isFinite(Number(q.close)) &&
          Number(q.close) > 0 &&
          ['open', 'high', 'low', 'volume'].every((k) => Number.isFinite(Number(q[k])))
      )
      .map((q: any) => ({
        time: new Date(q.date).getTime(),
        open: Number(q.open),
        high: Number(q.high),
        low: Number(q.low),
        close: Number(q.close),
        volume: Number(q.volume)
      }));
    histCache.set(cacheKey, { at: Date.now(), data: candles });
    return candles;
  } catch (err: any) {
    console.warn(`[FactoryData] Yahoo chart ${symbol} unavailable:`, err?.message || err);
    histCache.set(cacheKey, { at: Date.now(), data: [] });
    return [];
  }
}

export function dailyReturns(candles: Candle[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1].close;
    if (prev > 0) out.push((candles[i].close - prev) / prev);
  }
  return out;
}

export function correlation(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 20) return null;
  const x = a.slice(-n);
  const y = b.slice(-n);
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a1 = x[i] - mx;
    const b1 = y[i] - my;
    num += a1 * b1;
    dx += a1 * a1;
    dy += b1 * b1;
  }
  const den = Math.sqrt(dx * dy);
  if (den === 0) return null;
  return Number((num / den).toFixed(3));
}

function macroPoint(
  key: string,
  label: string,
  unit: string,
  value: unknown,
  source: string,
  asOf: number,
  staleAfterMs = 30 * 60 * 1000
): DataPoint {
  const n = finite(value);
  if (n === null) {
    return makePoint(key, label, null, unit, source, 'PRIMARY', asOf, staleAfterMs, {
      status: 'UNAVAILABLE',
      note: 'Kaynak değer döndürmedi'
    });
  }
  return makePoint(key, label, n, unit, source, 'PRIMARY', asOf, staleAfterMs);
}

async function buildMacroPoints(): Promise<{
  points: DataPoint[];
  macro: Record<string, DataPoint>;
  gaps: string[];
}> {
  const points: DataPoint[] = [];
  const macro: Record<string, DataPoint> = {};
  const gaps: string[] = [];

  let snapshot: MacroSnapshot | null = null;
  try {
    snapshot = await getMacroSnapshot();
  } catch (err: any) {
    gaps.push(`Makro snapshot alınamadı: ${err?.message || err}`);
  }

  const asOf = snapshot?.timestamp || Date.now();
  const defs: Array<[string, string, string, unknown, string]> = [
    ['DXY', 'Dolar Endeksi (DXY)', 'index', snapshot?.dxy?.value, snapshot?.dxy?.source || 'Yahoo Finance (DX-Y.NYB)'],
    ['VIX', 'VIX Volatilite', 'index', snapshot?.vix?.value, snapshot?.vix?.source || 'CBOE (^VIX)'],
    ['US10Y', 'ABD 10Y Tahvil', '%', snapshot?.us10y?.value, snapshot?.us10y?.source || 'Yahoo Finance (^TNX)'],
    ['USDT_D', 'USDT Dominansı', '%', snapshot?.usdtD?.value, snapshot?.usdtD?.source || 'CoinGecko'],
    ['BTCD', 'BTC Dominansı', '%', snapshot?.btcD?.value, snapshot?.btcD?.source || 'CoinGecko']
  ];

  for (const [id, label, unit, value, source] of defs) {
    const p = macroPoint(id, label, unit, value, source, asOf);
    points.push(p);
    macro[id] = p;
    if (p.status === 'UNAVAILABLE') gaps.push(`${label}: ${p.note || 'veri yok'}`);
  }

  // Real US macro series (only with FRED key; otherwise explicit N/A).
  const cpiRows = await fetchFred('CPIAUCSL', 24);
  const cpiYoy = yoyFromMonthly(cpiRows);
  const cpiPoint = cpiRows
    ? makePoint('CPI_YOY', 'ABD TÜFE (Yıllık)', cpiYoy, '%', 'FRED (CPIAUCSL)', 'PRIMARY', Date.now(), 40 * 24 * 60 * 60 * 1000, {
        status: cpiYoy === null ? 'UNAVAILABLE' : 'VALID',
        note: cpiYoy === null ? 'Yeterli aylık gözlem yok' : undefined,
        period: cpiRows[0]?.date
      })
    : unavailable('CPI_YOY', 'ABD TÜFE (Yıllık)', '%', 'FRED_API_KEY tanımlı değil');
  points.push(cpiPoint);
  macro['CPI_YOY'] = cpiPoint;
  if (cpiPoint.status === 'UNAVAILABLE') gaps.push(`ABD TÜFE: ${cpiPoint.note}`);

  const dffRows = await fetchFred('DFF', 5);
  const dff = dffRows?.[0]?.value ?? null;
  const dffPoint = dffRows
    ? makePoint('FED_FUNDS', 'Fed Fonları Efektif Faiz', dff, '%', 'FRED (DFF)', 'PRIMARY', Date.now(), 7 * 24 * 60 * 60 * 1000, {
        period: dffRows[0]?.date
      })
    : unavailable('FED_FUNDS', 'Fed Fonları Efektif Faiz', '%', 'FRED_API_KEY tanımlı değil');
  points.push(dffPoint);
  macro['FED_FUNDS'] = dffPoint;
  if (dffPoint.status === 'UNAVAILABLE') gaps.push(`Fed fonları: ${dffPoint.note}`);

  const unrateRows = await fetchFred('UNRATE', 3);
  const unrate = unrateRows?.[0]?.value ?? null;
  const unratePoint = unrateRows
    ? makePoint('UNRATE', 'ABD İşsizlik Oranı', unrate, '%', 'FRED (UNRATE)', 'PRIMARY', Date.now(), 40 * 24 * 60 * 60 * 1000, {
        period: unrateRows[0]?.date
      })
    : unavailable('UNRATE', 'ABD İşsizlik Oranı', '%', 'FRED_API_KEY tanımlı değil');
  points.push(unratePoint);
  macro['UNRATE'] = unratePoint;
  if (unratePoint.status === 'UNAVAILABLE') gaps.push(`İşsizlik: ${unratePoint.note}`);

  const beRows = await fetchFred('T10YIE', 5);
  const breakeven = beRows?.[0]?.value ?? null;
  const bePoint = beRows
    ? makePoint('BREAKEVEN', '10Y Enflasyon Beklentisi', breakeven, '%', 'FRED (T10YIE)', 'PRIMARY', Date.now(), 7 * 24 * 60 * 60 * 1000, {
        period: beRows[0]?.date
      })
    : unavailable('BREAKEVEN', '10Y Enflasyon Beklentisi', '%', 'FRED_API_KEY tanımlı değil');
  points.push(bePoint);
  macro['BREAKEVEN'] = bePoint;

  const us10 = finite(snapshot?.us10y?.value);
  if (us10 !== null && cpiYoy !== null) {
    const real = makePoint(
      'REAL_10Y',
      'Reel 10Y Faiz (yaklaşık)',
      Number((us10 - cpiYoy).toFixed(2)),
      '%',
      'Türetilmiş: US10Y - CPI YoY',
      'DERIVED',
      asOf,
      30 * 60 * 1000,
      { note: 'Yaklaşık; TIPS getirisi değildir' }
    );
    points.push(real);
    macro['REAL_10Y'] = real;
  } else {
    const real = unavailable('REAL_10Y', 'Reel 10Y Faiz (yaklaşık)', '%', 'US10Y veya CPI eksik');
    points.push(real);
    macro['REAL_10Y'] = real;
  }

  // Fed expectations and Turkey-specific series require paid/authenticated feeds.
  const fedExp = unavailable(
    'FED_EXPECTATION',
    'Fed Faiz Beklentisi (vadeli)',
    '%',
    'CME FedWatch / yetkili veri kaynağı bağlı değil'
  );
  points.push(fedExp);
  macro['FED_EXPECTATION'] = fedExp;
  gaps.push('Fed faiz beklentisi: yetkili kaynak bağlı değil');

  const turkeyPolicy = unavailable(
    'TR_POLICY_RATE',
    'TCMB Politika Faizi',
    '%',
    'TCMB EVDS API anahtarı bağlı değil'
  );
  points.push(turkeyPolicy);
  macro['TR_POLICY_RATE'] = turkeyPolicy;

  const turkeyCpi = unavailable(
    'TR_CPI',
    'Türkiye TÜFE (Yıllık)',
    '%',
    'TÜİK/TCMB veri kaynağı bağlı değil'
  );
  points.push(turkeyCpi);
  macro['TR_CPI'] = turkeyCpi;

  const turkeyCds = unavailable('TR_CDS', 'Türkiye CDS', 'bp', 'CDS veri kaynağı bağlı değil');
  points.push(turkeyCds);
  macro['TR_CDS'] = turkeyCds;
  gaps.push('Türkiye faiz/enflasyon/CDS: yetkili kaynak bağlı değil');

  return { points, macro, gaps };
}

async function buildMarketPoints(): Promise<{
  points: DataPoint[];
  market: Record<string, DataPoint>;
  correlations: { pair: string; value: number | null }[];
  gaps: string[];
}> {
  const symbols = [
    '^GSPC',
    '^NDX',
    '^VIX',
    'DX-Y.NYB',
    '^TNX',
    'GC=F',
    'SI=F',
    'BZ=F',
    'BTC-USD',
    'ETH-USD',
    'TLT',
    'HYG',
    'UUP',
    'USDTRY=X'
  ];
  const quotes = await fetchQuoteMap(symbols);
  const points: DataPoint[] = [];
  const market: Record<string, DataPoint> = {};
  const gaps: string[] = [];

  const defs: Array<[string, string, string, string]> = [
    ['SPX', 'S&P 500', '^GSPC', 'index'],
    ['NDX', 'Nasdaq 100', '^NDX', 'index'],
    ['VIX_Q', 'VIX', '^VIX', 'index'],
    ['DXY_Q', 'DXY', 'DX-Y.NYB', 'index'],
    ['US10Y_Q', 'US10Y', '^TNX', '%'],
    ['GOLD', 'Altın (GC=F)', 'GC=F', 'USD'],
    ['SILVER', 'Gümüş (SI=F)', 'SI=F', 'USD'],
    ['BRENT', 'Brent (BZ=F)', 'BZ=F', 'USD'],
    ['BTC', 'Bitcoin', 'BTC-USD', 'USD'],
    ['ETH', 'Ethereum', 'ETH-USD', 'USD'],
    ['TLT', 'TLT (20Y Tahvil ETF)', 'TLT', 'USD'],
    ['HYG', 'HYG (Yüksek Getirili Kredi)', 'HYG', 'USD'],
    ['UUP', 'UUP (Dolar ETF)', 'UUP', 'USD'],
    ['USDTRY', 'USD/TRY', 'USDTRY=X', 'TRY']
  ];

  for (const [id, label, symbol, unit] of defs) {
    const q = quotes[symbol.toUpperCase()] || quotes[symbol];
    const price = finite(q?.regularMarketPrice);
    const ts = finite(q?.regularMarketTime);
    const asOf = ts ? ts * 1000 : Date.now();
    const p =
      price === null
        ? makePoint(id, label, null, unit, `Yahoo Finance (${symbol})`, 'PRIMARY', asOf, 20 * 60 * 1000, {
            status: 'UNAVAILABLE',
            note: 'Fiyat alınamadı'
          })
        : makePoint(id, label, price, unit, `Yahoo Finance (${symbol})`, 'PRIMARY', asOf, 20 * 60 * 1000, {
            note: finite(q?.regularMarketChangePercent) !== null
              ? `24s değişim: ${Number(q.regularMarketChangePercent).toFixed(2)}%`
              : undefined
          });
    points.push(p);
    market[id] = p;
    if (p.status === 'UNAVAILABLE') gaps.push(`${label}: fiyat yok`);
  }

  // USD/TRY fallback through the existing verified provider.
  if (market['USDTRY']?.status === 'UNAVAILABLE') {
    try {
      const rate = await getUsdTryRate();
      if (Number.isFinite(rate) && rate > 0) {
        const p = makePoint('USDTRY', 'USD/TRY', rate, 'TRY', 'Olympus getUsdTryRate', 'PRIMARY', Date.now(), 20 * 60 * 1000);
        market['USDTRY'] = p;
        const idx = points.findIndex((x) => x.id === 'USDTRY');
        if (idx >= 0) points[idx] = p;
      }
    } catch {
      // remains unavailable
    }
  }

  const corrSpecs: Array<{ pair: string; a: string; b: string }> = [
    { pair: 'SPX/BTC', a: '^GSPC', b: 'BTC-USD' },
    { pair: 'SPX/GOLD', a: '^GSPC', b: 'GC=F' },
    { pair: 'SPX/TLT', a: '^GSPC', b: 'TLT' },
    { pair: 'SPX/BRENT', a: '^GSPC', b: 'BZ=F' },
    { pair: 'SPX/DXY', a: '^GSPC', b: 'DX-Y.NYB' },
    { pair: 'SPX/US10Y', a: '^GSPC', b: '^TNX' },
    { pair: 'SPX/VIX', a: '^GSPC', b: '^VIX' },
    { pair: 'GOLD/DXY', a: 'GC=F', b: 'DX-Y.NYB' },
    { pair: 'BTC/DXY', a: 'BTC-USD', b: 'DX-Y.NYB' }
  ];
  const candleMap = new Map<string, Candle[]>();
  const loadCandles = async (symbol: string): Promise<Candle[]> => {
    if (!candleMap.has(symbol)) {
      candleMap.set(symbol, await getCandles(symbol, 2));
    }
    return candleMap.get(symbol)!;
  };

  const correlations: { pair: string; value: number | null }[] = [];
  for (const spec of corrSpecs) {
    const a = await loadCandles(spec.a);
    const b = await loadCandles(spec.b);
    const value = a.length > 0 && b.length > 0
      ? correlation(dailyReturns(a), dailyReturns(b))
      : null;
    correlations.push({ pair: spec.pair, value });
    if (value === null) gaps.push(`${spec.pair} korelasyonu: yetersiz veri`);
  }

  return { points, market, correlations, gaps };
}

async function buildSignalSnapshot() {
  const all = getSignalsStore();
  const active = all.filter((s) => s.status === 'ACTIVE' || s.status === 'PENDING');
  const curatedTop10 = active.filter((s) => s.isCuratedTop10 === true);
  const closed = all.filter((s) => !['ACTIVE', 'PENDING'].includes(String(s.status)));
  return { all, active, curatedTop10, closed };
}

async function buildUniverseCounts(): Promise<{ counts: Record<string, number>; gaps: string[] }> {
  try {
    const universe = await getAssetUniverse();
    const counts: Record<string, number> = { TOTAL: universe.length };
    for (const a of universe) {
      const key = String(a.assetType);
      counts[key] = (counts[key] || 0) + 1;
    }
    return { counts, gaps: [] };
  } catch (err: any) {
    return { counts: {}, gaps: [`Evren sayısı alınamadı: ${err?.message || err}`] };
  }
}

let datasetCache: { at: number; data: Dataset } | null = null;
const DATASET_TTL_MS = 60 * 1000;

export async function buildDataset(force = false): Promise<Dataset> {
  if (!force && datasetCache && Date.now() - datasetCache.at < DATASET_TTL_MS) {
    return datasetCache.data;
  }

  const macroRes = await buildMacroPoints();
  const marketRes = await buildMarketPoints();
  const universeRes = await buildUniverseCounts();
  const signals = await buildSignalSnapshot();
  let performance;
  try {
    performance = getPerformanceMetrics();
  } catch {
    performance = {
      totalHistoricalSignals: 0,
      activeSignalsCount: 0,
      closedSignalsCount: 0,
      winCount: 0,
      lossCount: 0,
      actualWinRatePercent: 0,
      profitFactor: 0,
      averageRiskReward: 0,
      averageHoldDurationHours: 0,
      assetTypeBreakdown: {
        crypto: { count: 0, winRate: 0 },
        us_stock: { count: 0, winRate: 0 },
        bist: { count: 0, winRate: 0 },
        commodity: { count: 0, winRate: 0 }
      }
    };
  }

  const points = [...macroRes.points, ...marketRes.points];

  // If the combined macro snapshot fails, use the same real Yahoo quotes for
  // DXY/VIX/US10Y. USDT.D and BTC.D have no free fallback and stay N/A.
  const macroAliases: Array<[string, string]> = [
    ['DXY', 'DXY_Q'],
    ['VIX', 'VIX_Q'],
    ['US10Y', 'US10Y_Q']
  ];
  for (const [macroId, marketId] of macroAliases) {
    const current = macroRes.macro[macroId];
    const quote = marketRes.market[marketId];
    if ((!current || current.status !== 'VALID') && quote && quote.status === 'VALID') {
      const replacement: DataPoint = {
        ...quote,
        id: macroId,
        label: current?.label || quote.label,
        source: quote.source
      };
      macroRes.macro[macroId] = replacement;
      const idx = points.findIndex((p) => p.id === macroId);
      if (idx >= 0) points[idx] = replacement;
      else points.push(replacement);
    }
  }

  const gaps = [
    ...macroRes.gaps.filter((g) => !/DXY|US10Y|VIX|Makro snapshot/i.test(g)),
    ...marketRes.gaps,
    ...universeRes.gaps,
    ...points.filter((p) => p.status === 'UNAVAILABLE').map((p) => `${p.label}: ${p.note || 'veri yok'}`)
  ];

  const dataset: Dataset = {
    generatedAt: Date.now(),
    points,
    macro: macroRes.macro,
    market: marketRes.market,
    counts: universeRes.counts,
    signals,
    performance,
    correlations: marketRes.correlations,
    gaps: Array.from(new Set(gaps))
  };

  datasetCache = { at: Date.now(), data: dataset };
  console.log(`[FactoryData] Dataset built at ${nowIso()} — ${points.length} points, ${gaps.length} gaps`);
  return dataset;
}

export function clearDatasetCache(): void {
  datasetCache = null;
  quoteCache.clear();
  histCache.clear();
  fredCache.clear();
}

export function signalEvidence(signal: SignalOpportunity): EvidenceRefLike[] {
  return [
    {
      sourceId: `signal:${signal.id}`,
      label: `${signal.symbol} ${signal.direction}`,
      value: signal.currentPrice ?? signal.entryZone?.currentPrice ?? null,
      asOf: signal.updatedAt || signal.createdAt,
      status: 'VALID'
    }
  ];
}

interface EvidenceRefLike {
  sourceId: string;
  label: string;
  value: number | string | null;
  asOf: number;
  status: 'VALID' | 'ESTIMATED' | 'UNAVAILABLE';
}

export function pointEvidence(p: DataPoint): EvidenceRefLike {
  return {
    sourceId: p.id,
    label: p.label,
    value: p.value,
    asOf: p.asOf,
    status: p.status
  };
}

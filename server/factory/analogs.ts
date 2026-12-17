/**
 * HISTORICAL ANALOG ENGINE
 *
 * Real daily closes only. Similarity is a transparent composite of:
 * return correlation (60%), volatility similarity (20%), drawdown similarity (20%).
 * Forward outcomes are measured on the same real series, never invented.
 */

import { getCandles, correlation, dailyReturns, type Candle } from './data';
import type { HistoricalAnalog } from './types';

const WINDOW = 60;
const STEP = 5;
const FORWARD_SHORT = 20;
const FORWARD_MEDIUM = 60;
const FORWARD_LONG = 120;
const MIN_SIMILARITY = 0.45;
const EXCLUDE_RECENT_BARS = 120;

function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function drawdownFromHigh(candles: Candle[]): number {
  if (candles.length === 0) return 0;
  let peak = -Infinity;
  let worst = 0;
  for (const c of candles) {
    if (c.close > peak) peak = c.close;
    if (peak > 0) {
      const dd = (c.close - peak) / peak;
      if (dd < worst) worst = dd;
    }
  }
  return worst;
}

function windowReturns(candles: Candle[], start: number, end: number): number[] {
  const out: number[] = [];
  for (let i = start + 1; i <= end; i++) {
    const prev = candles[i - 1].close;
    if (prev > 0) out.push((candles[i].close - prev) / prev);
  }
  return out;
}

function volatility(candles: Candle[], start: number, end: number): number {
  return stdev(windowReturns(candles, start, end));
}

function forwardReturn(candles: Candle[], end: number, horizon: number): number | null {
  if (end + horizon >= candles.length) return null;
  const entry = candles[end].close;
  if (entry <= 0) return null;
  return Number((((candles[end + horizon].close - entry) / entry) * 100).toFixed(2));
}

function labelFor(candles: Candle[], start: number, end: number): string {
  const a = new Date(candles[start].time);
  const b = new Date(candles[end].time);
  const fmt = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  return `${fmt(a)} → ${fmt(b)}`;
}

export interface AnalogOptions {
  window?: number;
  step?: number;
  minSimilarity?: number;
  excludeRecentBars?: number;
  maxResults?: number;
}

export function computeAnalogs(
  symbol: string,
  candles: Candle[],
  options: AnalogOptions = {}
): HistoricalAnalog[] {
  const window = options.window ?? WINDOW;
  const step = options.step ?? STEP;
  const minSimilarity = options.minSimilarity ?? MIN_SIMILARITY;
  const excludeRecent = options.excludeRecentBars ?? EXCLUDE_RECENT_BARS;
  const maxResults = options.maxResults ?? 5;


  if (candles.length < window + FORWARD_MEDIUM + 30) return [];

  const currentEnd = candles.length - 1;
  const currentStart = currentEnd - window + 1;
  const currentReturns = windowReturns(candles, currentStart, currentEnd);
  const currentVol = stdev(currentReturns);
  const currentDd = drawdownFromHigh(candles.slice(currentStart, currentEnd + 1));

  const candidates: Array<{
    start: number;
    end: number;
    similarity: number;
    corr: number;
    volSim: number;
    ddSim: number;
    forward20: number | null;
    forward60: number | null;
    forward120: number | null;
    vol: number;
    dd: number;
  }> = [];

  const lastAllowedEnd = candles.length - FORWARD_LONG - 1;
  for (let end = window - 1; end <= lastAllowedEnd; end += step) {
    if (end > currentEnd - excludeRecent) break;
    const start = end - window + 1;
    const returns = windowReturns(candles, start, end);
    const corr = correlation(currentReturns, returns);
    if (corr === null) continue;
    const vol = stdev(returns);
    const dd = drawdownFromHigh(candles.slice(start, end + 1));
    const volSim = 1 - Math.abs(currentVol - vol) / Math.max(currentVol, vol, 1e-9);
    const ddSim = 1 - Math.abs(currentDd - dd) / Math.max(Math.abs(currentDd), Math.abs(dd), 1e-9);
    const similarity = Number(
      (0.6 * Math.max(0, corr) + 0.2 * Math.max(0, volSim) + 0.2 * Math.max(0, ddSim)).toFixed(3)
    );
    if (similarity < minSimilarity) continue;
    candidates.push({
      start,
      end,
      similarity,
      corr,
      volSim: Number(volSim.toFixed(3)),
      ddSim: Number(ddSim.toFixed(3)),
      forward20: forwardReturn(candles, end, FORWARD_SHORT),
      forward60: forwardReturn(candles, end, FORWARD_MEDIUM),
      forward120: forwardReturn(candles, end, FORWARD_LONG),
      vol,
      dd
    });
  }

  candidates.sort((a, b) => b.similarity - a.similarity);

  return candidates.slice(0, maxResults).map((c, idx) => {
    const matches: string[] = [];
    const differences: string[] = [];

    matches.push(`Getiri korelasyonu ${c.corr.toFixed(2)} (60 bar)`);
    if (c.volSim >= 0.75) matches.push('Volatilite rejimi benzer');
    else differences.push(`Volatilite farkı: benzer dönem ${(c.vol * 100).toFixed(2)}% / bugün ${(currentVol * 100).toFixed(2)}%`);

    if (c.ddSim >= 0.75) matches.push('Zirveden düşüş profili benzer');
    else differences.push(`Düşüş profili farklı: benzer dönem ${(c.dd * 100).toFixed(1)}% / bugün ${(currentDd * 100).toFixed(1)}%`);
    if (c.similarity < 0.55) {
      differences.push('Benzerlik düşük (<0.55); bu analog zayıf kanıttır');
    }

    const forwardReturns = [] as { horizonBars: number; returnPct: number }[];
    if (c.forward20 !== null) forwardReturns.push({ horizonBars: FORWARD_SHORT, returnPct: c.forward20 });
    if (c.forward60 !== null) forwardReturns.push({ horizonBars: FORWARD_MEDIUM, returnPct: c.forward60 });
    if (c.forward120 !== null) forwardReturns.push({ horizonBars: FORWARD_LONG, returnPct: c.forward120 });

    return {
      id: `analog-${symbol.replace(/[^A-Za-z0-9]/g, '')}-${c.end}-${idx}`,
      asset: symbol,
      label: labelFor(candles, c.start, c.end),
      startTime: candles[c.start].time,
      endTime: candles[c.end].time,
      similarity: c.similarity,
      matches,
      differences,
      forwardReturns,
      source: `Yahoo Finance ${symbol} günlük kapanışlar`
    } satisfies HistoricalAnalog;
  });
}

export async function buildAnalogReport(): Promise<{
  analogs: HistoricalAnalog[];
  counterExamples: HistoricalAnalog[];
  gaps: string[];
}> {
  const gaps: string[] = [];
  const analogs: HistoricalAnalog[] = [];
  const counterExamples: HistoricalAnalog[] = [];

  const assets: Array<[string, string]> = [
    ['S&P 500', '^GSPC'],
    ['Nasdaq 100', '^NDX'],
    ['Bitcoin', 'BTC-USD'],
    ['Ethereum', 'ETH-USD'],
    ['Altın', 'GC=F']
  ];

  for (const [name, symbol] of assets) {
    const candles = await getCandles(symbol, 12);
    if (candles.length < 300) {
      gaps.push(`${name} analogları: yeterli günlük geçmiş yok (${candles.length} bar)`);
      continue;
    }
    const found = computeAnalogs(symbol, candles, { maxResults: 20 });
    if (found.length === 0) {
      gaps.push(`${name} analogları: benzerlik eşiğini geçen dönem bulunamadı`);
      continue;
    }
    analogs.push(...found.slice(0, 5));

    // Counter-examples: similar starting conditions but the opposite 60-bar outcome.
    const top60 = found[0].forwardReturns.find((f) => f.horizonBars === FORWARD_MEDIUM)?.returnPct ?? null;
    if (top60 !== null && top60 !== 0) {
      const opposite = found.slice(1).filter((a) => {
        const r = a.forwardReturns.find((f) => f.horizonBars === FORWARD_MEDIUM)?.returnPct;
        return typeof r === 'number' && Math.sign(r) !== Math.sign(top60);
      }).slice(0, 2);
      counterExamples.push(...opposite);
    }
  }

  analogs.sort((a, b) => b.similarity - a.similarity);
  counterExamples.sort((a, b) => b.similarity - a.similarity);
  return {
    analogs: analogs.slice(0, 12),
    counterExamples: counterExamples.slice(0, 6),
    gaps
  };
}

export function analogForwardReturns(
  analogs: HistoricalAnalog[],
  horizonBars: number
): number[] {
  return analogs
    .map((a) => a.forwardReturns.find((f) => f.horizonBars === horizonBars)?.returnPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

export function analogStats(analogs: HistoricalAnalog[]): {
  avgVolatilityProxy: number | null;
  sampleSize: number;
} {
  const vals = analogs.map((a) => a.similarity).filter((v) => Number.isFinite(v));
  if (vals.length === 0) return { avgVolatilityProxy: null, sampleSize: 0 };
  return {
    avgVolatilityProxy: Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(3)),
    sampleSize: vals.length
  };
}

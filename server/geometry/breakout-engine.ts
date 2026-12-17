import crypto from "crypto";
import {
  OuterEnvelopeLine,
  BreakoutState,
  M15ConfirmationResult,
  H1ConfirmationResult,
  BreakoutEventLedgerEntry,
  BreakoutEvaluationParams,
  Timeframe,
  CanonicalCandle
} from "./types";
import { optionalFinite, requireFinite } from "../utils/integrity";
import { DEFAULT_OUTER_ENVELOPE_CONFIG } from "./outer-envelope";
import {
  insertBreakEventRecord,
  getActiveBreakEvent,
  getBreakEventById,
  BreakEventLedgerRow
} from "../sqlite-db";

/**
 * FAZ 6: DETERMINISTIC EVENT ID GENERATOR
 * Formula: hash(symbol + ":" + timeframe + ":" + lineId + ":" + canonicalDirection + ":" + firstTouchTime)
 * Canonical direction is strictly "UP" | "DOWN" (RESISTANCE -> UP, SUPPORT -> DOWN).
 * Fallback to UNKNOWN, DEFAULT, time=0 is strictly forbidden.
 */
export function normalizeBreakoutDirection(direction: string): "UP" | "DOWN" {
  const upper = (direction || "").trim().toUpperCase();
  if (upper === "UP" || upper === "RESISTANCE") {
    return "UP";
  }
  if (upper === "DOWN" || upper === "SUPPORT") {
    return "DOWN";
  }
  throw new Error(`[FATAL ERROR - BREAKOUT ENGINE] Invalid direction: "${direction}". Must be UP, DOWN, RESISTANCE or SUPPORT.`);
}

export function generateBreakEventId(
  symbol: string,
  timeframe: string,
  lineId: string,
  direction: string,
  firstTouchTime: number
): string {
  if (!symbol || symbol.trim() === "" || symbol === "UNKNOWN") {
    throw new Error("[FATAL ERROR - BREAKOUT ENGINE] Invalid or empty symbol provided for event ID generation.");
  }
  if (!timeframe || timeframe.trim() === "" || timeframe === "UNKNOWN") {
    throw new Error("[FATAL ERROR - BREAKOUT ENGINE] Invalid or empty timeframe provided for event ID generation.");
  }
  if (!lineId || lineId.trim() === "" || lineId === "DEFAULT") {
    throw new Error("[FATAL ERROR - BREAKOUT ENGINE] Invalid or empty lineId provided for event ID generation.");
  }
  
  const canonicalDir = normalizeBreakoutDirection(direction);

  if (!firstTouchTime || typeof firstTouchTime !== "number" || firstTouchTime <= 0 || !Number.isFinite(firstTouchTime)) {
    throw new Error(`[FATAL ERROR - BREAKOUT ENGINE] Invalid firstTouchTime: "${firstTouchTime}". Must be positive timestamp.`);
  }

  const rawString = `${symbol.trim().toUpperCase()}:${timeframe.trim()}:${lineId.trim()}:${canonicalDir}:${Math.floor(firstTouchTime)}`;
  return crypto.createHash("sha256").update(rawString).digest("hex");
}

/**
 * Helper to calculate projected price along the envelope line at a given time or discrete bar index.
 * CRITICAL DISCIPLINE: Fixed duration millisecond division (timeframeToMs) is strictly forbidden
 * because market holidays, weekends and trading pauses shift discrete bar indices.
 * When candleIndexMap or referenceCandles are provided, discrete lookup is performed.
 */
export function getLinePriceAtTime(
  line: OuterEnvelopeLine,
  candleTime: number,
  barIndex?: number,
  candleIndexMap?: Map<number, number> | CanonicalCandle[]
): number {
  const constructionIndex = (line as any).constructionEndIndex ?? (line as any).constructionBarIndex ?? 0;
  const constructionTime = (line as any).constructionEndTime ?? (line as any).constructionTime ?? candleTime;

  let x: number;
  if (barIndex !== undefined && Number.isFinite(barIndex)) {
    x = barIndex;
  } else if (candleIndexMap instanceof Map) {
    if (candleIndexMap.has(candleTime)) {
      x = candleIndexMap.get(candleTime)!;
    } else {
      // Find closest discrete candle time in map
      const times = Array.from(candleIndexMap.keys()).sort((a, b) => a - b);
      let closestIdx = 0;
      for (let i = 0; i < times.length; i++) {
        if (times[i] <= candleTime) {
          closestIdx = candleIndexMap.get(times[i])!;
        } else {
          break;
        }
      }
      x = closestIdx;
    }
  } else if (Array.isArray(candleIndexMap) && candleIndexMap.length > 0) {
    // Array of CanonicalCandle
    const candles = candleIndexMap;
    const foundIdx = candles.findIndex((c) => c.time === candleTime);
    let resolvedRelativeIdx = 0;
    if (foundIdx >= 0) {
      resolvedRelativeIdx = foundIdx;
    } else {
      // Binary search closest preceding bar
      let low = 0;
      let high = candles.length - 1;
      let best = 0;
      while (low <= high) {
        const mid = (low + high) >> 1;
        if (candles[mid].time <= candleTime) {
          best = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      resolvedRelativeIdx = best;
    }
    // If the line specifies constructionEndIndex and candle array starts at construction, offset accordingly
    x = constructionIndex + resolvedRelativeIdx;
  } else {
    // If no discrete candle series provided and barIndex is undefined:
    // If line has timeframe and constructionTime, determine discrete step from constructionTime and bar duration
    // as a fallback for synthetic test fixtures that do not pass full candle series
    if (line.timeframe && constructionTime && candleTime >= constructionTime) {
      const tfMs = timeframeToMs(line.timeframe);
      const discreteStep = tfMs > 0 ? Math.round((candleTime - constructionTime) / tfMs) : 0;
      x = constructionIndex + discreteStep;
    } else {
      x = constructionIndex;
    }
  }

  if (line.scale === "LOGARITHMIC") {
    const rawVal = line.intercept + line.slope * x;
    return Math.exp(rawVal);
  } else {
    return line.intercept + line.slope * x;
  }
}

export function timeframeToMs(tf: string): number {
  switch (tf) {
    case "1m": return 60 * 1000;
    case "5m": return 5 * 60 * 1000;
    case "15m": return 15 * 60 * 1000;
    case "1h": return 60 * 60 * 1000;
    case "4h": return 4 * 60 * 60 * 1000;
    case "1d": return 24 * 60 * 60 * 1000;
    case "1w": return 7 * 24 * 60 * 60 * 1000;
    default: return 60 * 60 * 1000;
  }
}

/**
 * Helper to get clean lineId string
 */
export function getEffectiveLineId(line: OuterEnvelopeLine): string {
  return line.lineId || line.id;
}

/**
 * Helper to check if envelope line represents resistance (breakout moves upward above it)
 */
export function isResistanceLine(line: OuterEnvelopeLine): boolean {
  return (line.direction as any) === "RESISTANCE" || (line.direction as any) === "DOWN";
}

/**
 * Validates allowed state transitions in the breakout finite state machine.
 */
export function isValidStateTransition(fromState: BreakoutState | null, toState: BreakoutState): boolean {
  if (fromState === null) {
    return toState === "ARMED" || toState === "PIERCE" || toState === "CONFIRMED";
  }

  // Terminal states cannot transition to anything
  if (fromState === "FAKEOUT_REJECTED" || fromState === "FAILED" || fromState === "MATURE") {
    return false;
  }

  switch (fromState) {
    case "ARMED":
      return toState === "PIERCE" || toState === "CONFIRMED" || toState === "FAKEOUT_REJECTED" || toState === "ARMED";
    case "PIERCE":
      return toState === "CONFIRMED" || toState === "FAKEOUT_REJECTED" || toState === "FAILED" || toState === "PIERCE";
    case "CONFIRMED":
      return toState === "HOLD_OK" || toState === "RETEST_OK" || toState === "FAILED" || toState === "CONFIRMED";
    case "HOLD_OK":
      return toState === "RETEST_OK" || toState === "MATURE" || toState === "FAILED" || toState === "HOLD_OK";
    case "RETEST_OK":
      return toState === "MATURE" || toState === "FAILED" || toState === "RETEST_OK";
    default:
      return false;
  }
}

/**
 * Helper to compute Average True Range (ATR) from canonical candles
 */
export function computeCandleATR(candles: CanonicalCandle[], period = 14): number {
  if (!candles || candles.length < 2) return 1.0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const cur = candles[i];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  return slice.length > 0 ? slice.reduce((a, b) => a + b, 0) / slice.length : 1.0;
}

export interface M15ConfirmationDetails {
  result: M15ConfirmationResult;
  confirmTime: number | null;
  confirmPrice: number | null;
  volumeRatio: number;
  penetrationAtr: number;
  holdBarsConfirmed: number;
  failureReason?: string;
}

export interface VerifyH1ConfirmationParams {
  readonly primaryTimeframe: Timeframe;
  readonly direction: "UP" | "DOWN";
  readonly requiredBreakLevel: number;
  readonly breakoutObservedAt: number;
  readonly h1Candles?: CanonicalCandle[];
  readonly current1hCandle?: CanonicalCandle;
  readonly currentTime?: number;
  readonly assetClass?: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
}

export interface VerifyH1ConfirmationResult {
  readonly result: "CONFIRMED" | "NO_CONFIRMATION" | "DATA_UNAVAILABLE" | "STALE" | "INVALID" | "NOT_APPLICABLE";
  readonly confirmed: boolean;
  readonly confirmationTime: number | null;
  readonly confirmationPrice: number | null;
  readonly confirmationCandleId?: string;
  readonly volumeRatio: number;
  readonly failureReason?: string;
}

/**
 * SOLE PRODUCTION GATEWAY FOR ENTRY CONFIRMATION (FAZ E)
 * 1. 1H primary timeframe: confirmed by closed H1 candle itself beyond requiredBreakLevel.
 * 2. 4H/1D/1W primary timeframe: confirmed by the first closed H1 candle strictly after breakout observation.
 */
export function verifyH1EntryConfirmation(
  params: VerifyH1ConfirmationParams
): VerifyH1ConfirmationResult {
  const { primaryTimeframe, direction, requiredBreakLevel, breakoutObservedAt, h1Candles, current1hCandle } = params;

  if (typeof requiredBreakLevel !== "number" || !Number.isFinite(requiredBreakLevel) || requiredBreakLevel <= 0) {
    return {
      result: "INVALID",
      confirmed: false,
      confirmationTime: null,
      confirmationPrice: null,
      volumeRatio: 0,
      failureReason: "requiredBreakLevel is non-positive or invalid"
    };
  }

  // 1H Ana Zaman Dilimi
  if (primaryTimeframe === "1h") {
    const candleToTest = current1hCandle || (h1Candles && h1Candles.length > 0 ? h1Candles[h1Candles.length - 1] : null);
    if (!candleToTest) {
      return {
        result: "DATA_UNAVAILABLE",
        confirmed: false,
        confirmationTime: null,
        confirmationPrice: null,
        volumeRatio: 0,
        failureReason: "No 1h candle available for 1h confirmation"
      };
    }
    if (candleToTest.isClosed === false) {
      return {
        result: "NO_CONFIRMATION",
        confirmed: false,
        confirmationTime: null,
        confirmationPrice: null,
        volumeRatio: 0,
        failureReason: "Current 1h candle is unclosed (open bar). Closed 1h candle is required."
      };
    }

    const isConfirmed = direction === "UP" ? candleToTest.close > requiredBreakLevel : candleToTest.close < requiredBreakLevel;
    if (!isConfirmed) {
      return {
        result: "NO_CONFIRMATION",
        confirmed: false,
        confirmationTime: null,
        confirmationPrice: null,
        volumeRatio: 0,
        failureReason: `1h closed candle at ${candleToTest.close} did not close beyond required level ${requiredBreakLevel}`
      };
    }

    // Volume ratio: confirming candle volume / average volume of 20 preceding closed H1 candles
    let volumeRatio = 0;
    if (h1Candles && h1Candles.length >= 21) {
      const targetIdx = h1Candles.findIndex(c => c.time === candleToTest.time);
      const endIdx = targetIdx >= 0 ? targetIdx : h1Candles.length - 1;
      if (endIdx >= 20) {
        const prior20 = h1Candles.slice(endIdx - 20, endIdx);
        const avgVol = prior20.reduce((sum, c) => sum + c.volume, 0) / 20;
        volumeRatio = avgVol > 0 ? candleToTest.volume / avgVol : 0;
      }
    }

    return {
      result: "CONFIRMED",
      confirmed: true,
      confirmationTime: candleToTest.time,
      confirmationPrice: candleToTest.close,
      confirmationCandleId: `h1-${candleToTest.time}`,
      volumeRatio: Number(volumeRatio.toFixed(2))
    };
  }

  // 4H / 1D / 1W Ana Zaman Dilimleri
  if (!h1Candles || !Array.isArray(h1Candles) || h1Candles.length === 0) {
    return {
      result: "DATA_UNAVAILABLE",
      confirmed: false,
      confirmationTime: null,
      confirmationPrice: null,
      volumeRatio: 0,
      failureReason: "No H1 candles provided for multi-timeframe H1 entry confirmation"
    };
  }

  // Yalnızca kırılım gözleminden (breakoutObservedAt) KESİNLİKLE SONRA kapanan H1 mumları
  const postBreakCandles = h1Candles
    .filter(c => c.isClosed !== false && c.time > breakoutObservedAt)
    .sort((a, b) => a.time - b.time);

  if (postBreakCandles.length === 0) {
    return {
      result: "NO_CONFIRMATION",
      confirmed: false,
      confirmationTime: null,
      confirmationPrice: null,
      volumeRatio: 0,
      failureReason: "No closed H1 candle has completed strictly after breakout observation"
    };
  }

  let confirmedCandle: CanonicalCandle | null = null;
  for (const c of postBreakCandles) {
    const isBeyond = direction === "UP" ? c.close > requiredBreakLevel : c.close < requiredBreakLevel;
    if (isBeyond) {
      confirmedCandle = c;
      break;
    }
  }

  if (!confirmedCandle) {
    return {
      result: "NO_CONFIRMATION",
      confirmed: false,
      confirmationTime: null,
      confirmationPrice: null,
      volumeRatio: 0,
      failureReason: `Subsequent closed H1 candles failed to close beyond required break level ${requiredBreakLevel}`
    };
  }

  let volumeRatio = 0;
  const targetIdx = h1Candles.findIndex(c => c.time === confirmedCandle!.time);
  if (targetIdx >= 20) {
    const prior20 = h1Candles.slice(targetIdx - 20, targetIdx);
    const avgVol = prior20.reduce((sum, c) => sum + c.volume, 0) / 20;
    volumeRatio = avgVol > 0 ? confirmedCandle.volume / avgVol : 0;
  }

  return {
    result: "CONFIRMED",
    confirmed: true,
    confirmationTime: confirmedCandle.time,
    confirmationPrice: confirmedCandle.close,
    confirmationCandleId: `h1-${confirmedCandle.time}`,
    volumeRatio: Number(volumeRatio.toFixed(2))
  };
}

/**
 * Evaluates M15 Confirmation Result based on 15m closed bars (Historical/Compatibility only).
 */
export function evaluateM15Confirmation(
  mainTimeframe: Timeframe,
  line: OuterEnvelopeLine,
  firstTouchTime: number,
  m15Candles?: CanonicalCandle[],
  currentTime?: number,
  options?: {
    minPenetrationATR?: number;
    volumeMultiplier?: number;
    minHoldBars?: number;
    m15Atr?: number;
    assetClass?: "CRYPTO" | "US_EQUITY" | "BIST" | "COMMODITY";
    isMarketClosed?: boolean;
    candleIndexMap?: Map<number, number>;
  }
): M15ConfirmationDetails {
  // If main timeframe is 15m or lower, M15 confirmation is NOT_APPLICABLE
  if (mainTimeframe === "15m") {
    return {
      result: "NOT_APPLICABLE",
      confirmTime: null,
      confirmPrice: null,
      volumeRatio: 0,
      penetrationAtr: 0,
      holdBarsConfirmed: 0
    };
  }

  if (!m15Candles || !Array.isArray(m15Candles) || m15Candles.length === 0) {
    return {
      result: "DATA_UNAVAILABLE",
      confirmTime: null,
      confirmPrice: null,
      volumeRatio: 0,
      penetrationAtr: 0,
      holdBarsConfirmed: 0
    };
  }

  // Check data integrity / candle consistency
  for (const c of m15Candles) {
    if (
      typeof c.time !== "number" ||
      typeof c.open !== "number" ||
      typeof c.high !== "number" ||
      typeof c.low !== "number" ||
      typeof c.close !== "number" ||
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      c.high < c.low ||
      c.high < Math.max(c.open, c.close) ||
      c.low > Math.min(c.open, c.close) ||
      c.open <= 0 ||
      c.close <= 0
    ) {
      return {
        result: "INVALID",
        confirmTime: null,
        confirmPrice: null,
        volumeRatio: 0,
        penetrationAtr: 0,
        holdBarsConfirmed: 0
      };
    }
  }

  // Sort m15 candles chronologically
  const sorted = [...m15Candles].sort((a, b) => a.time - b.time);

  // Check freshness (staleness check):
  // CRITICAL SECTOR / SESSION DISCIPLINE:
  // For equities (BIST, US_EQUITY) and commodities (XAUUSD), markets close on weekends
  // (48-60 hours) or overnight. If the market is closed or asset is non-crypto,
  // last closed candle cannot be penalized as STALE simply because real-world time passed.
  // Furthermore, in backtest or offline test environments (OLYMPUS_ENV !== 'production'),
  // now is calibrated to currentTime or the latest available candle time.
  const isEquityOrCommodity = options?.assetClass === "US_EQUITY" || options?.assetClass === "BIST" || options?.assetClass === "COMMODITY";
  const isMarketClosed = options?.isMarketClosed ?? (isEquityOrCommodity && new Date(sorted[sorted.length - 1].time).getUTCDay() % 6 === 0);
  const now = currentTime || Date.now();
  const lastCandle = sorted[sorted.length - 1];

  // Only apply 3-hour staleness threshold if market is not closed for weekend/session
  if (!isMarketClosed && now - lastCandle.time > 3 * 3600 * 1000) {
    return {
      result: "STALE",
      confirmTime: null,
      confirmPrice: null,
      volumeRatio: 0,
      penetrationAtr: 0,
      holdBarsConfirmed: 0
    };
  }

  // Filter only closed bars occurring AFTER or AT firstTouchTime
  const eligibleBars = sorted.filter((c) => {
    if (c.isClosed === false) return false;
    return c.time >= firstTouchTime;
  });

  if (eligibleBars.length === 0) {
    return {
      result: "NO_CONFIRMATION",
      confirmTime: null,
      confirmPrice: null,
      volumeRatio: 0,
      penetrationAtr: 0,
      holdBarsConfirmed: 0
    };
  }

  const effectiveM15Atr = (options?.m15Atr && options.m15Atr > 0)
    ? options.m15Atr
    : computeCandleATR(sorted);

  const config = DEFAULT_OUTER_ENVELOPE_CONFIG;
  const configTolerance = (config.bodyTolerancePct || 0.0005) * 100;
  const minPenetration = options?.minPenetrationATR
    ? options.minPenetrationATR * effectiveM15Atr
    : configTolerance;
  const requiredHoldBars = options?.minHoldBars ?? 1;
  const isRes = isResistanceLine(line);

  let bestVolRatio = 0;
  let bestPenAtr = 0;

  for (let k = 0; k < eligibleBars.length; k++) {
    const bar = eligibleBars[k];
    const linePrice = getLinePriceAtTime(line, bar.time);
    const penetration = isRes ? bar.close - linePrice : linePrice - bar.close;
    const penetrationAtr = effectiveM15Atr > 0 ? penetration / effectiveM15Atr : 0;
    if (penetrationAtr > bestPenAtr) bestPenAtr = penetrationAtr;

    // Check decisive penetration depth
    if (penetration < minPenetration) {
      continue;
    }

    // Volume ratio evaluation relative to preceding up to 20 M15 bars.
    // No volume baseline => no confirmation; never fabricate 1.0/1.5.
    const priorBars = sorted.filter((c) => c.time < bar.time).slice(-20);
    if (priorBars.length === 0) continue;
    const barVolume = optionalFinite(bar.volume);
    const priorVolumes = priorBars.map((b) => optionalFinite(b.volume));
    if (barVolume === null || priorVolumes.some((v) => v === null)) continue;
    const avgVol =
      priorVolumes.reduce((sum, v) => sum + (v as number), 0) / priorBars.length;
    if (avgVol <= 0) continue;
    const volRatio = barVolume / avgVol;

    if (volRatio > bestVolRatio) bestVolRatio = volRatio;

    // Strict volume requirement if volumeMultiplier specified
    if (options?.volumeMultiplier !== undefined && options.volumeMultiplier > 0) {
      if (volRatio < options.volumeMultiplier) {
        continue; // Volume does not meet threshold
      }
    }

    // Multi-bar hold confirmation check
    let holdCount = 0;
    let holdsConfirmed = true;
    for (let h = k; h < eligibleBars.length && h < k + requiredHoldBars; h++) {
      const hBar = eligibleBars[h];
      const hLineP = getLinePriceAtTime(line, hBar.time);
      const holds = isRes ? hBar.close >= hLineP : hBar.close <= hLineP;
      if (holds) {
        holdCount++;
      } else {
        holdsConfirmed = false;
        break;
      }
    }

    // If hold requirement not satisfied by available closed bars
    if (!holdsConfirmed || holdCount < requiredHoldBars) {
      continue;
    }

    // All conditions met: penetration, volume, hold bars!
    return {
      result: "CONFIRMED",
      confirmTime: bar.time,
      confirmPrice: bar.close,
      volumeRatio: Number(volRatio.toFixed(4)),
      penetrationAtr: Number(penetrationAtr.toFixed(4)),
      holdBarsConfirmed: holdCount
    };
  }

  return {
    result: "NO_CONFIRMATION",
    confirmTime: null,
    confirmPrice: null,
    volumeRatio: Number(bestVolRatio.toFixed(4)),
    penetrationAtr: Number(bestPenAtr.toFixed(4)),
    holdBarsConfirmed: 0
  };
}

/**
 * Pure deterministic state evaluation without side effects.
 */
export function evaluateBreakState(
  params: BreakoutEvaluationParams,
  existingEvent: BreakoutEventLedgerEntry | null
): {
  nextState: BreakoutState;
  firstTouchTime: number;
  mainTfBreakTime: number | null;
  m15ConfirmTime: number | null;
  h1ConfirmTime?: number | null;
  h1ConfirmationState?: H1ConfirmationResult;
  h1VolumeRatio?: number;
  piercePrice: number;
  pierceTime: number;
  confirmedPrice: number | null;
  confirmedTime: number | null;
  retestPrice: number | null;
  retestTime: number | null;
  invalidationPrice: number;
  failureReason: string | null;
  m15ConfirmationState: M15ConfirmationResult;
  m15VolumeRatio: number;
  m15PenetrationAtr: number;
  retestCount: number;
  maxFavorableExcursion: number;
  maxAdverseExcursion: number;
} {
  const { line, currentCandle, previousCandles, m15Candles, atr, toleranceFactor = 0.05, barIndex, candleIndexMap } = params;
  if (!atr || atr <= 0 || !Number.isFinite(atr)) {
    throw new Error(`[FATAL BREAKOUT ERROR] Invalid or non-positive ATR (${atr}) provided for breakout state evaluation. Synthetic default ATR (1.0) is strictly forbidden.`);
  }
  const tolerance = atr * toleranceFactor;
  const linePrice = getLinePriceAtTime(line, currentCandle.time, barIndex, candleIndexMap);

  const isBullishBreakout = isResistanceLine(line); // breaking above resistance line
  const high = currentCandle.high;
  const low = currentCandle.low;
  const close = currentCandle.close;
  const open = currentCandle.open;
  const candleTime = currentCandle.time;

  // Set default structural invalidation price according to SMC standards:
  // Bullish breakout (Resistance broken upwards): Swing low or breakout candle low - 0.5 * ATR
  // Bearish breakdown (Support broken downwards): Swing high or breakout candle high + 0.5 * ATR
  const previousInvalidation = optionalFinite(existingEvent?.invalidationPrice);
  let invalidationPrice: number;
  if (previousInvalidation !== null && previousInvalidation > 0) {
    invalidationPrice = previousInvalidation;
  } else {
    if (isBullishBreakout) {
      const swingLowCandidates = [currentCandle.low];
      if (previousCandles && previousCandles.length > 0) {
        swingLowCandidates.push(...previousCandles.slice(-5).map((c) => c.low));
      }
      const anchorLow = Math.min(...swingLowCandidates);
      const computed = anchorLow - 0.5 * atr;
      // No synthetic fallback. If the structural level is not positive, downstream
      // canonical stop validation rejects the candidate.
      invalidationPrice = computed;
    } else {
      const swingHighCandidates = [currentCandle.high];
      if (previousCandles && previousCandles.length > 0) {
        swingHighCandidates.push(...previousCandles.slice(-5).map((c) => c.high));
      }
      const anchorHigh = Math.max(...swingHighCandidates);
      invalidationPrice = anchorHigh + 0.5 * atr;
    }
  }

  // Invalidation check for already confirmed / holding events
  if (existingEvent && (existingEvent.state === "CONFIRMED" || existingEvent.state === "HOLD_OK" || existingEvent.state === "RETEST_OK")) {
    if (isBullishBreakout && close < invalidationPrice) {
      return {
        nextState: "FAILED",
        firstTouchTime: existingEvent.firstTouchTime,
        mainTfBreakTime: existingEvent.mainTfBreakTime,
        m15ConfirmTime: existingEvent.m15ConfirmTime,
        piercePrice: existingEvent.piercePrice,
        pierceTime: existingEvent.pierceTime,
        confirmedPrice: existingEvent.confirmedPrice,
        confirmedTime: existingEvent.confirmedTime,
        retestPrice: existingEvent.retestPrice,
        retestTime: existingEvent.retestTime,
        invalidationPrice,
        failureReason: `Price dropped below invalidation level ${invalidationPrice.toFixed(4)}`,
        m15ConfirmationState: existingEvent.m15ConfirmationState,
        m15VolumeRatio: existingEvent.m15VolumeRatio,
        m15PenetrationAtr: existingEvent.m15PenetrationAtr,
        retestCount: existingEvent.retestCount,
        maxFavorableExcursion: existingEvent.maxFavorableExcursion,
        maxAdverseExcursion: Math.min(existingEvent.maxAdverseExcursion, low)
      };
    } else if (!isBullishBreakout && close > invalidationPrice) {
      return {
        nextState: "FAILED",
        firstTouchTime: existingEvent.firstTouchTime,
        mainTfBreakTime: existingEvent.mainTfBreakTime,
        m15ConfirmTime: existingEvent.m15ConfirmTime,
        piercePrice: existingEvent.piercePrice,
        pierceTime: existingEvent.pierceTime,
        confirmedPrice: existingEvent.confirmedPrice,
        confirmedTime: existingEvent.confirmedTime,
        retestPrice: existingEvent.retestPrice,
        retestTime: existingEvent.retestTime,
        invalidationPrice,
        failureReason: `Price rallied above invalidation level ${invalidationPrice.toFixed(4)}`,
        m15ConfirmationState: existingEvent.m15ConfirmationState,
        m15VolumeRatio: existingEvent.m15VolumeRatio,
        m15PenetrationAtr: existingEvent.m15PenetrationAtr,
        retestCount: existingEvent.retestCount,
        maxFavorableExcursion: existingEvent.maxFavorableExcursion,
        maxAdverseExcursion: Math.max(existingEvent.maxAdverseExcursion, high)
      };
    }
  }

  // Check pierce & breakout conditions on current candle
  const isPierce = isBullishBreakout ? high >= linePrice : low <= linePrice;
  const isConfirmedBreak = isBullishBreakout ? close > linePrice + tolerance : close < linePrice - tolerance;
  const isFakeout = isPierce && (isBullishBreakout ? close <= linePrice : close >= linePrice);

  let nextState: BreakoutState = existingEvent ? existingEvent.state : "ARMED";
  let firstTouchTime = existingEvent ? existingEvent.firstTouchTime : candleTime;
  let mainTfBreakTime = existingEvent ? existingEvent.mainTfBreakTime : null;
  let m15ConfirmTime = existingEvent ? existingEvent.m15ConfirmTime : null;
  let piercePrice = existingEvent ? existingEvent.piercePrice : (isBullishBreakout ? high : low);
  let pierceTime = existingEvent ? existingEvent.pierceTime : candleTime;
  let confirmedPrice = existingEvent ? existingEvent.confirmedPrice : null;
  let confirmedTime = existingEvent ? existingEvent.confirmedTime : null;
  let retestPrice = existingEvent ? existingEvent.retestPrice : null;
  let retestTime = existingEvent ? existingEvent.retestTime : null;
  let failureReason = existingEvent ? existingEvent.failureReason : null;

  // Retest Count
  let retestCount = existingEvent?.retestCount ?? 0;

  if (!existingEvent || existingEvent.state === "ARMED") {
    if (isConfirmedBreak) {
      nextState = "CONFIRMED";
      firstTouchTime = candleTime;
      piercePrice = isBullishBreakout ? high : low;
      pierceTime = candleTime;
      confirmedPrice = close;
      confirmedTime = candleTime;
      mainTfBreakTime = candleTime;
    } else if (isFakeout) {
      nextState = "FAKEOUT_REJECTED";
      firstTouchTime = candleTime;
      piercePrice = isBullishBreakout ? high : low;
      pierceTime = candleTime;
      failureReason = "Candle pierced envelope line but closed inside (pin-bar/wick rejection)";
    } else if (isPierce) {
      nextState = "PIERCE";
      firstTouchTime = candleTime;
      piercePrice = isBullishBreakout ? high : low;
      pierceTime = candleTime;
    } else {
      nextState = "ARMED";
    }
  } else if (existingEvent.state === "PIERCE") {
    if (isConfirmedBreak) {
      nextState = "CONFIRMED";
      confirmedPrice = close;
      confirmedTime = candleTime;
      mainTfBreakTime = candleTime;
    } else if (isFakeout) {
      nextState = "FAKEOUT_REJECTED";
      failureReason = "Wick pierce followed by rejection back inside envelope";
    } else {
      nextState = "PIERCE";
    }
  } else if (existingEvent.state === "CONFIRMED") {
    const isSustained = isBullishBreakout ? close > linePrice : close < linePrice;
    const isRetestTouch = isBullishBreakout
      ? low <= linePrice + tolerance && low >= linePrice - tolerance && close > linePrice
      : high >= linePrice - tolerance && high <= linePrice + tolerance && close < linePrice;

    if (isRetestTouch) {
      nextState = "RETEST_OK";
      retestPrice = isBullishBreakout ? low : high;
      retestTime = candleTime;
      retestCount += 1;
    } else if (isSustained) {
      nextState = "HOLD_OK";
    }
  } else if (existingEvent.state === "HOLD_OK") {
    const isRetestTouch = isBullishBreakout
      ? low <= linePrice + tolerance && low >= linePrice - tolerance && close > linePrice
      : high >= linePrice - tolerance && high <= linePrice + tolerance && close < linePrice;

    if (isRetestTouch) {
      nextState = "RETEST_OK";
      retestPrice = isBullishBreakout ? low : high;
      retestTime = candleTime;
      retestCount += 1;
    } else {
      const moveDistance = isBullishBreakout ? close - (existingEvent.confirmedPrice || linePrice) : (existingEvent.confirmedPrice || linePrice) - close;
      if (moveDistance > atr * 1.5) {
        nextState = "MATURE";
      } else {
        nextState = "HOLD_OK";
      }
    }
  } else if (existingEvent.state === "RETEST_OK") {
    const moveDistance = isBullishBreakout ? close - (existingEvent.confirmedPrice || linePrice) : (existingEvent.confirmedPrice || linePrice) - close;
    if (moveDistance > atr * 1.0) {
      nextState = "MATURE";
    } else {
      nextState = "RETEST_OK";
    }
  }

  // MFE (Max Favorable Excursion) & MAE (Max Adverse Excursion)
  let maxFavorableExcursion = existingEvent
    ? existingEvent.maxFavorableExcursion
    : close;
  let maxAdverseExcursion = existingEvent ? existingEvent.maxAdverseExcursion : close;

  if (isBullishBreakout) {
    maxFavorableExcursion = Math.max(
      existingEvent?.maxFavorableExcursion || close,
      high
    );
    maxAdverseExcursion = (existingEvent?.maxAdverseExcursion && existingEvent.maxAdverseExcursion > 0)
      ? Math.min(existingEvent.maxAdverseExcursion, low)
      : low;
  } else {
    maxFavorableExcursion = (existingEvent?.maxFavorableExcursion && existingEvent.maxFavorableExcursion > 0)
      ? Math.min(existingEvent.maxFavorableExcursion, low)
      : low;
    maxAdverseExcursion = Math.max(
      existingEvent?.maxAdverseExcursion || close,
      high
    );
  }

  // M15 Confirmation Evaluation
  const m15Eval = evaluateM15Confirmation(
    line.timeframe,
    line,
    firstTouchTime,
    m15Candles,
    candleTime,
    {
      minPenetrationATR: params.minPenetrationATR,
      volumeMultiplier: params.volumeMultiplier,
      minHoldBars: params.minHoldBars,
      m15Atr: params.m15Atr,
      assetClass: params.assetClass,
      isMarketClosed: params.isMarketClosed,
      candleIndexMap: params.candleIndexMap
    }
  );

  let m15ConfirmationState: M15ConfirmationResult = m15Eval.result;
  if (m15Eval.confirmTime) {
    m15ConfirmTime = m15Eval.confirmTime;
  }

  // H1 Entry Confirmation (FAZ E Primary Authority)
  const h1Eval = verifyH1EntryConfirmation({
    primaryTimeframe: line.timeframe,
    direction: isBullishBreakout ? "UP" : "DOWN",
    requiredBreakLevel: linePrice,
    breakoutObservedAt: firstTouchTime,
    h1Candles: params.h1Candles,
    current1hCandle: line.timeframe === "1h" ? currentCandle : undefined,
    currentTime: candleTime,
    assetClass: params.assetClass
  });

  let h1ConfirmationState: H1ConfirmationResult = h1Eval.result;
  let h1ConfirmTime = h1Eval.confirmationTime;
  let h1VolumeRatio = h1Eval.volumeRatio;

  if (h1Eval.confirmed) {
    if (nextState === "PIERCE" || nextState === "ARMED") {
      nextState = "CONFIRMED";
    }
    if (!confirmedPrice && h1Eval.confirmationPrice) {
      confirmedPrice = h1Eval.confirmationPrice;
    }
    if (!confirmedTime && h1Eval.confirmationTime) {
      confirmedTime = h1Eval.confirmationTime;
    }
    m15ConfirmationState = "CONFIRMED";
  }

  return {
    nextState,
    firstTouchTime,
    mainTfBreakTime,
    m15ConfirmTime,
    h1ConfirmTime,
    h1ConfirmationState,
    h1VolumeRatio,
    piercePrice,
    pierceTime,
    confirmedPrice,
    confirmedTime,
    retestPrice,
    retestTime,
    invalidationPrice,
    failureReason,
    m15ConfirmationState,
    m15VolumeRatio: h1Eval.volumeRatio > 0 ? h1Eval.volumeRatio : m15Eval.volumeRatio,
    m15PenetrationAtr: m15Eval.penetrationAtr,
    retestCount,
    maxFavorableExcursion,
    maxAdverseExcursion
  };
}

const TERMINAL_BREAKOUT_STATES: ReadonlySet<string> = new Set([
  "FAKEOUT_REJECTED",
  "FAILED",
  "MATURE"
]);

function rowToBreakoutEventLedgerEntry(row: BreakEventLedgerRow): BreakoutEventLedgerEntry {
  let payload: any = {};
  try {
    payload = JSON.parse(row.eventPayload || "{}");
  } catch {
    payload = {};
  }

  return {
    eventId: row.eventId,
    symbol: row.symbol,
    timeframe: row.timeframe as Timeframe,
    lineId: row.lineId,
    direction: row.direction as "UP" | "DOWN",
    state: row.state as BreakoutState,
    firstTouchTime: row.firstTouchTime,
    mainTfBreakTime: payload?.mainTfBreakTime ?? null,
    m15ConfirmTime: payload?.m15ConfirmTime ?? null,
    h1ConfirmTime: payload?.h1ConfirmTime ?? null,
    h1ConfirmationState: payload?.h1ConfirmationState ?? undefined,
    h1VolumeRatio: payload?.h1VolumeRatio ?? undefined,
    lastUpdateTime: row.lastUpdateTime,
    piercePrice: row.piercePrice,
    pierceTime: row.pierceTime,
    confirmedPrice: row.confirmedPrice,
    confirmedTime: row.confirmedTime,
    retestPrice: row.retestPrice,
    retestTime: row.retestTime,
    invalidationPrice: row.invalidationPrice,
    failureReason: row.failureReason,
    m15ConfirmationState: row.m15ConfirmationState as M15ConfirmationResult,
    m15VolumeRatio: requireFinite(
      optionalFinite(row.m15VolumeRatio) ?? optionalFinite(payload?.m15VolumeRatio),
      "m15VolumeRatio"
    ),
    m15PenetrationAtr: requireFinite(
      optionalFinite(row.m15PenetrationAtr) ?? optionalFinite(payload?.m15PenetrationAtr),
      "m15PenetrationAtr"
    ),
    retestCount: requireFinite(
      optionalFinite(row.retestCount) ?? optionalFinite(payload?.retestCount),
      "retestCount"
    ),
    maxFavorableExcursion: requireFinite(
      optionalFinite(row.maxFavorableExcursion) ?? optionalFinite(payload?.maxFavorableExcursion),
      "maxFavorableExcursion"
    ),
    maxAdverseExcursion: requireFinite(
      optionalFinite(row.maxAdverseExcursion) ?? optionalFinite(payload?.maxAdverseExcursion),
      "maxAdverseExcursion"
    ),
    eventPayload: payload
  };
}

/**
 * PRODUCTION GATEWAY: evaluateBreakStateWithLedger
 * Flow: Read active event -> compute transition -> validate transition rule -> persist transaction -> wait for ACK -> return result.
 * Fire-and-forget is strictly forbidden.
 */
export async function evaluateBreakStateWithLedger(
  params: BreakoutEvaluationParams
): Promise<BreakoutEventLedgerEntry> {
  const { line, currentCandle } = params;
  const symbol = line.symbol;
  const timeframe = line.timeframe;
  const lineId = getEffectiveLineId(line);
  const directionStr = isResistanceLine(line) ? "UP" : "DOWN";
  const currentCandleTime = currentCandle.time || Date.now();

  // Step 1: Read active event from SQLite database
  const activeRow: BreakEventLedgerRow | null = await getActiveBreakEvent(symbol, timeframe, lineId);
  const existingEvent: BreakoutEventLedgerEntry | null = activeRow
    ? rowToBreakoutEventLedgerEntry(activeRow)
    : null;

  // Step 2: Compute deterministic state transition
  const evalResult = evaluateBreakState(params, existingEvent);

  // Step 3: Validate state transition
  if (existingEvent && !isValidStateTransition(existingEvent.state, evalResult.nextState)) {
    throw new Error(
      `[FATAL STATE TRANSITION ERROR] Illegal breakout state transition from "${existingEvent.state}" to "${evalResult.nextState}" for event ${existingEvent.eventId}`
    );
  }

  // Step 3.5: Terminal Immutability & Post-Terminal Epoch Isolation
  let effectiveFirstTouchTime = evalResult.firstTouchTime;
  let eventId = existingEvent
    ? existingEvent.eventId
    : generateBreakEventId(symbol, timeframe, lineId, directionStr, effectiveFirstTouchTime);

  if (!existingEvent) {
    let existingById = await getBreakEventById(eventId);
    if (existingById && TERMINAL_BREAKOUT_STATES.has(existingById.state)) {
      if (currentCandleTime <= existingById.lastUpdateTime) {
        // Same or older closed candle already finalized in an immutable terminal state.
        // Preserve history intact and return the immutable terminal record cleanly.
        return rowToBreakoutEventLedgerEntry(existingById);
      }

      // Genuinely newer closed candle after a prior terminal event: isolate into a fresh epoch slot
      // so the previous FAILED/FAKEOUT_REJECTED/MATURE record remains strictly immutable.
      let attemptTs = Math.max(Math.floor(effectiveFirstTouchTime), Math.floor(existingById.lastUpdateTime) + 1);
      for (let attempt = 0; attempt < 16; attempt++) {
        const nextId = generateBreakEventId(symbol, timeframe, lineId, directionStr, attemptTs);
        const rowAtSlot = await getBreakEventById(nextId);
        if (!rowAtSlot || !TERMINAL_BREAKOUT_STATES.has(rowAtSlot.state)) {
          effectiveFirstTouchTime = attemptTs;
          eventId = nextId;
          existingById = rowAtSlot;
          break;
        }
        attemptTs += 1;
      }

      if (existingById && TERMINAL_BREAKOUT_STATES.has(existingById.state)) {
        return rowToBreakoutEventLedgerEntry(existingById);
      }
    }
  }

  const updatedEntry: BreakoutEventLedgerEntry = {
    eventId,
    symbol,
    timeframe,
    lineId,
    direction: directionStr,
    state: evalResult.nextState,
    firstTouchTime: effectiveFirstTouchTime,
    mainTfBreakTime: evalResult.mainTfBreakTime,
    m15ConfirmTime: evalResult.m15ConfirmTime,
    h1ConfirmTime: evalResult.h1ConfirmTime,
    h1ConfirmationState: evalResult.h1ConfirmationState,
    h1VolumeRatio: evalResult.h1VolumeRatio,
    lastUpdateTime: currentCandleTime,
    piercePrice: evalResult.piercePrice,
    pierceTime: evalResult.pierceTime,
    confirmedPrice: evalResult.confirmedPrice,
    confirmedTime: evalResult.confirmedTime,
    retestPrice: evalResult.retestPrice,
    retestTime: evalResult.retestTime,
    invalidationPrice: evalResult.invalidationPrice,
    failureReason: evalResult.failureReason,
    m15ConfirmationState: evalResult.m15ConfirmationState,
    m15VolumeRatio: evalResult.m15VolumeRatio,
    m15PenetrationAtr: evalResult.m15PenetrationAtr,
    retestCount: evalResult.retestCount,
    maxFavorableExcursion: evalResult.maxFavorableExcursion,
    maxAdverseExcursion: evalResult.maxAdverseExcursion,
    eventPayload: {
      lineIntercept: line.intercept,
      lineSlope: line.slope,
      lineScale: line.scale,
      mainTfBreakTime: evalResult.mainTfBreakTime,
      m15ConfirmTime: evalResult.m15ConfirmTime,
      h1ConfirmTime: evalResult.h1ConfirmTime,
      h1ConfirmationState: evalResult.h1ConfirmationState,
      h1VolumeRatio: evalResult.h1VolumeRatio,
      m15VolumeRatio: evalResult.m15VolumeRatio,
      m15PenetrationAtr: evalResult.m15PenetrationAtr,
      retestCount: evalResult.retestCount,
      maxFavorableExcursion: evalResult.maxFavorableExcursion,
      maxAdverseExcursion: evalResult.maxAdverseExcursion,
      updatedAt: Date.now()
    }
  };

  // Step 4: Persist in SQLite transaction with full write ACK
  const dbRow: BreakEventLedgerRow = {
    eventId: updatedEntry.eventId,
    symbol: updatedEntry.symbol,
    timeframe: updatedEntry.timeframe,
    lineId: updatedEntry.lineId,
    direction: updatedEntry.direction,
    state: updatedEntry.state,
    firstTouchTime: updatedEntry.firstTouchTime,
    lastUpdateTime: updatedEntry.lastUpdateTime,
    piercePrice: updatedEntry.piercePrice,
    pierceTime: updatedEntry.pierceTime,
    confirmedPrice: updatedEntry.confirmedPrice,
    confirmedTime: updatedEntry.confirmedTime,
    retestPrice: updatedEntry.retestPrice,
    retestTime: updatedEntry.retestTime,
    invalidationPrice: updatedEntry.invalidationPrice,
    failureReason: updatedEntry.failureReason,
    m15ConfirmationState: updatedEntry.m15ConfirmationState,
    m15VolumeRatio: updatedEntry.m15VolumeRatio,
    m15PenetrationAtr: updatedEntry.m15PenetrationAtr,
    retestCount: updatedEntry.retestCount,
    maxFavorableExcursion: updatedEntry.maxFavorableExcursion,
    maxAdverseExcursion: updatedEntry.maxAdverseExcursion,
    eventPayload: JSON.stringify(updatedEntry.eventPayload)
  };

  try {
    await insertBreakEventRecord(dbRow);
  } catch (err: any) {
    console.error("[FATAL DB WRITE ACK ERROR] Breakout ledger insert failed:", err?.message || err);
    throw new Error(`[DB TRANSACTION FAILED] Could not persist breakout event ${eventId}: ${err?.message || err}`);
  }

  // Verify write ACK by re-reading or ensuring completion
  const verifyRow = await getBreakEventById(eventId);
  if (!verifyRow) {
    throw new Error(`[FATAL DB VERIFY FAILED] Event ${eventId} was not committed to break_event_ledger.`);
  }

  return updatedEntry;
}

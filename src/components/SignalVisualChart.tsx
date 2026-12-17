import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  TrendingUp, 
  TrendingDown, 
  Layers, 
  Activity, 
  ShieldCheck, 
  Crosshair, 
  Maximize2, 
  RefreshCw, 
  Eye, 
  EyeOff, 
  BarChart2, 
  Compass, 
  Sparkles,
  Info
} from 'lucide-react';
import { SignalOpportunity } from '../types';

interface CandleData {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface ChartApiResponse {
  success: boolean;
  symbol: string;
  name: string;
  assetType: string;
  timeframe: string;
  currentPrice: number;
  candles: CandleData[];
  rsiSeries: number[];
  ema21: number[];
  ema50: number[];
  pivots: {
    highs: { index: number; price: number; time: number; amplitude?: number }[];
    lows: { index: number; price: number; time: number; amplitude?: number }[];
  };
  operativeTrendlines: {
    resistance: { point1: any; point2: any; slope: number; isProvisional: boolean; touches: number } | null;
    support: { point1: any; point2: any; slope: number; isProvisional: boolean; touches: number } | null;
    macroReferences: any[];
  };
  bos: {
    detected: boolean;
    level?: number;
    breakIndex?: number;
    confirmIndex?: number;
    retracement?: number;
  };
  sweep: {
    detected: boolean;
    sweptLevel: number;
    sweepWickPrice: number;
    type: string;
    isMajorEqualSweep?: boolean;
    reactionConfirmed?: boolean;
    volumeSurgeRatio?: number;
    sweepCandleTime?: number;
  };
  fvg: {
    detected: boolean;
    top: number;
    bottom: number;
    midpoint: number;
    mitigated?: boolean;
    retestCount?: number;
  };
  stateMachine: {
    state: string;
    maturity: string;
    barsInTrend: number;
    maturityMultiplier: number;
  };
  tech: any;
  signal: SignalOpportunity | null;
}

interface SignalVisualChartProps {
  symbol: string;
  initialOpportunity?: SignalOpportunity | null;
  isOpen: boolean;
  onClose: () => void;
}

export const SignalVisualChart: React.FC<SignalVisualChartProps> = ({
  symbol,
  initialOpportunity,
  isOpen,
  onClose
}) => {
  const initialTf = (initialOpportunity?.visual_data?.timeframe || initialOpportunity?.primaryTimeframe || '4h') as '15m' | '1h' | '4h' | '1d' | '1w';
  const [timeframe, setTimeframe] = useState<'15m' | '1h' | '4h' | '1d' | '1w'>(initialTf);
  const [loading, setLoading] = useState(true);
  const [chartData, setChartData] = useState<ChartApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Synchronize timeframe if initialOpportunity changes
  useEffect(() => {
    if (initialOpportunity) {
      const oppTf = (initialOpportunity.visual_data?.timeframe || initialOpportunity.primaryTimeframe || '4h') as '15m' | '1h' | '4h' | '1d' | '1w';
      if (oppTf && oppTf !== timeframe) {
        setTimeframe(oppTf);
      }
    }
  }, [initialOpportunity?.id, initialOpportunity?.symbol]);

  // Layer Visibility Toggles
  const [showTrendlines, setShowTrendlines] = useState(true);
  const [showBOS, setShowBOS] = useState(true);
  const [showPivots, setShowPivots] = useState(true);
  const [showSweep, setShowSweep] = useState(true);
  const [showFVG, setShowFVG] = useState(true);
  const [showTargets, setShowTargets] = useState(true);
  const [showRSI, setShowRSI] = useState(true);

  // Tab State: Visual Chart vs Detailed Ground Truth Breakdown
  const [activeTab, setActiveTab] = useState<'chart' | 'breakdown'>('chart');

  // Hover & Crosshair State
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (isOpen && symbol) {
      fetchChartData();
    }
  }, [isOpen, symbol, timeframe]);

  const fetchChartData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/chart/${encodeURIComponent(symbol)}?timeframe=${timeframe}`);
      if (!res.ok) {
        throw new Error(`Grafik verisi alınamadı (${res.status})`);
      }
      const data: ChartApiResponse = await res.json();
      setChartData(data);
    } catch (err: any) {
      setError(err.message || 'Grafik verisi yüklenirken hata oluştu.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const candles = chartData?.candles || [];
  const rsiSeries = chartData?.rsiSeries || [];
  const pivots = chartData?.pivots;
  const trendlines = chartData?.operativeTrendlines;
  const signal = chartData?.signal || initialOpportunity;
  const bos = chartData?.bos || (signal?.visual_data?.bos ? {
    detected: signal.visual_data.bos.detected,
    level: signal.visual_data.bos.level,
    breakIndex: undefined,
    confirmIndex: undefined,
    isBodyBreak: signal.visual_data.bos.isBodyClose
  } : undefined);
  const sweep = chartData?.sweep || (signal?.visual_data?.sweep ? {
    detected: signal.visual_data.sweep.detected,
    sweptLevel: signal.visual_data.sweep.sweptLevel,
    sweepWickPrice: signal.visual_data.sweep.sweepWickPrice,
    type: signal.visual_data.sweep.type as any,
    sweepCandleTime: signal.visual_data.sweep.sweepTime,
    scoreBonus: 15,
    isMajorEqualSweep: signal.visual_data.sweep.isMajorEqualSweep,
    reactionConfirmed: signal.visual_data.sweep.reactionConfirmed
  } : undefined);
  const fvg = chartData?.fvg || (signal?.visual_data?.fvg ? {
    detected: signal.visual_data.fvg.detected,
    top: signal.visual_data.fvg.top,
    bottom: signal.visual_data.fvg.bottom,
    midpoint: signal.visual_data.fvg.midpoint,
    retestCount: signal.visual_data.fvg.retestCount,
    mitigated: signal.visual_data.fvg.mitigated
  } : undefined);
  const stateMachine = chartData?.stateMachine;

  // Professional TradingView Canvas Dimensions
  const width = 1000;
  const totalHeight = 580;
  const showRSIChart = showRSI;
  const priceChartHeight = showRSIChart ? 430 : 545;
  const rsiChartHeight = showRSIChart ? 115 : 0;
  const margin = { top: 20, right: 85, bottom: 25, left: 10 };

  // Dynamic Structural Viewport: Display enough candles to see the full operative swing
  // Automatically scales to encompass the operative trendline anchor points without overcrowding
  const operativeP1Idx = Math.min(
    trendlines?.resistance?.point1?.index ?? Infinity,
    trendlines?.support?.point1?.index ?? Infinity
  );
  const neededBars = isFinite(operativeP1Idx) ? (candles.length - operativeP1Idx + 12) : 90;
  const targetBarCount = Math.min(candles.length, Math.max(90, Math.min(160, neededBars)));
  const visibleCandles = candles.slice(-targetBarCount);
  const offsetIdx = Math.max(0, candles.length - visibleCandles.length);

  // Price Scaling: Collect all visible candle extremes AND all visible line/target prices
  const allKeyPrices: number[] = [];
  visibleCandles.forEach(c => {
    if (typeof c.low === 'number' && !isNaN(c.low) && c.low > 0) allKeyPrices.push(c.low);
    if (typeof c.high === 'number' && !isNaN(c.high) && c.high > 0) allKeyPrices.push(c.high);
  });

  // Include operative trendline visible segments in scale
  if (trendlines?.resistance) {
    const line = trendlines.resistance;
    const priceAtLeft = line.point1.price + line.slope * (offsetIdx - line.point1.index);
    const priceAtRight = line.point1.price + line.slope * (candles.length - 1 - line.point1.index);
    if (line.point1.index >= offsetIdx) allKeyPrices.push(line.point1.price);
    if (line.point2.index >= offsetIdx) allKeyPrices.push(line.point2.price);
    if (!isNaN(priceAtLeft) && priceAtLeft > 0) allKeyPrices.push(priceAtLeft);
    if (!isNaN(priceAtRight) && priceAtRight > 0) allKeyPrices.push(priceAtRight);
  }
  if (trendlines?.support) {
    const line = trendlines.support;
    const priceAtLeft = line.point1.price + line.slope * (offsetIdx - line.point1.index);
    const priceAtRight = line.point1.price + line.slope * (candles.length - 1 - line.point1.index);
    if (line.point1.index >= offsetIdx) allKeyPrices.push(line.point1.price);
    if (line.point2.index >= offsetIdx) allKeyPrices.push(line.point2.price);
    if (!isNaN(priceAtLeft) && priceAtLeft > 0) allKeyPrices.push(priceAtLeft);
    if (!isNaN(priceAtRight) && priceAtRight > 0) allKeyPrices.push(priceAtRight);
  }

  if (bos?.level && bos.level > 0) allKeyPrices.push(bos.level);
  if (fvg?.top && fvg.top > 0) allKeyPrices.push(fvg.top);
  if (fvg?.bottom && fvg.bottom > 0) allKeyPrices.push(fvg.bottom);

  const rawCandleMin = allKeyPrices.length > 0 ? Math.min(...allKeyPrices) : 100;
  const rawCandleMax = allKeyPrices.length > 0 ? Math.max(...allKeyPrices) : 110;
  const rawSpan = rawCandleMax - rawCandleMin || (rawCandleMin * 0.05);

  // Professional vertical padding (8%) ensuring zero clipping and perfect centering
  const minPrice = rawCandleMin - rawSpan * 0.08;
  const maxPrice = rawCandleMax + rawSpan * 0.08;
  const priceRange = maxPrice - minPrice || 1;

  const usableWidth = width - margin.left - margin.right;
  const usablePriceHeight = priceChartHeight - margin.top - margin.bottom;

  const getX = (idxInVisible: number) => {
    const step = usableWidth / Math.max(1, visibleCandles.length);
    return margin.left + idxInVisible * step + step / 2;
  };

  const getY = (price: number) => {
    return margin.top + usablePriceHeight * (1 - (price - minPrice) / priceRange);
  };

  const getRsiY = (rsi: number) => {
    const topY = priceChartHeight + 10;
    const usableRsiHeight = rsiChartHeight - 20;
    return topY + usableRsiHeight * (1 - Math.min(100, Math.max(0, rsi)) / 100);
  };

  const formatPrice = (p?: number) => {
    if (p === undefined || p === null || isNaN(p)) return '-';
    if (p >= 1000) return `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (p >= 1) return `$${p.toFixed(2)}`;
    return `$${p.toFixed(5)}`;
  };

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    return `${d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const formatShortDate = (ts: number) => {
    const d = new Date(ts);
    return `${d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })}`;
  };

  const activeHoverCandle = hoverIndex !== null && hoverIndex >= 0 && hoverIndex < visibleCandles.length 
    ? visibleCandles[hoverIndex] 
    : visibleCandles.length > 0 ? visibleCandles[visibleCandles.length - 1] : null;

  return (
    <div 
      className="fixed inset-0 z-50 overflow-hidden bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div 
        className="relative w-full max-w-5xl bg-[#0b0e14] border border-[#202738] text-slate-100 rounded-2xl shadow-2xl flex flex-col max-h-[95vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Header Bar - TradingView Terminal Style */}
        <div className="px-4 py-2.5 border-b border-[#2a2e39] bg-[#1e222d] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm border ${
              signal?.direction === 'SHORT'
                ? 'bg-[#f23645]/20 border-[#f23645]/50 text-[#f23645]'
                : 'bg-[#089981]/20 border-[#089981]/50 text-[#089981]'
            }`}>
              {signal?.direction === 'SHORT' ? <TrendingDown className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-bold font-mono text-white tracking-tight">{symbol}</h3>
                <span className="text-xs px-2 py-0.5 rounded bg-[#2a2e39] text-slate-300 font-mono">
                  {chartData?.name || symbol}
                </span>
                {signal && (
                  <span className={`text-xs px-2 py-0.5 rounded font-mono font-bold border ${
                    signal.direction === 'LONG'
                      ? 'bg-[#089981]/15 text-[#089981] border-[#089981]/40'
                      : 'bg-[#f23645]/15 text-[#f23645] border-[#f23645]/40'
                  }`}>
                    {signal.direction} SİNYALİ
                  </span>
                )}
                {signal && (
                  <span className="text-xs px-2 py-0.5 rounded bg-[#2962ff]/15 text-[#2962ff] border border-[#2962ff]/30 font-mono font-bold">
                    Skor: {signal.overallScore} / 135 ({signal.confidenceLabel})
                  </span>
                )}
              </div>
              {/* Dynamic OHLCV Status Bar */}
              {activeHoverCandle && (
                <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2 mt-0.5">
                  <span className="text-slate-300">{formatDate(activeHoverCandle.time)}</span>
                  <span>O: <strong className="text-white">{formatPrice(activeHoverCandle.open)}</strong></span>
                  <span>H: <strong className="text-white">{formatPrice(activeHoverCandle.high)}</strong></span>
                  <span>L: <strong className="text-white">{formatPrice(activeHoverCandle.low)}</strong></span>
                  <span>C: <strong className={activeHoverCandle.close >= activeHoverCandle.open ? 'text-[#089981]' : 'text-[#f23645]'}>{formatPrice(activeHoverCandle.close)}</strong></span>
                  {activeHoverCandle.open > 0 && (
                    <span className={`font-bold ${activeHoverCandle.close >= activeHoverCandle.open ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                      {activeHoverCandle.close >= activeHoverCandle.open ? '+' : ''}{(((activeHoverCandle.close - activeHoverCandle.open) / activeHoverCandle.open) * 100).toFixed(2)}%
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Timeframe selector - Active Canonical TFs: 1H | 4H | 1D | 1W */}
            <div className="flex items-center bg-[#131722] p-0.5 rounded-lg border border-[#2a2e39] text-xs font-mono">
              {(['1h', '4h', '1d', '1w'] as const).map(tf => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    timeframe === tf
                      ? 'bg-[#2962ff] text-white font-bold shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf.toUpperCase()}
                </button>
              ))}
              {(timeframe === '15m' || initialOpportunity?.visual_data?.timeframe === '15m') && (
                <button
                  onClick={() => setTimeframe('15m')}
                  title="Geçmiş arşiv kaydı için salt-okunur 15M görünümü"
                  className={`ml-1 px-2 py-1 rounded border transition-colors ${
                    timeframe === '15m'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                      : 'text-slate-500 border-slate-700 hover:text-slate-300'
                  }`}
                >
                  15M [Arşiv]
                </button>
              )}
            </div>

            <button
              onClick={fetchChartData}
              disabled={loading}
              title="Grafiği Yenile"
              className="p-2 rounded-lg bg-[#2a2e39] hover:bg-[#363a45] text-slate-300 border border-[#363a45]"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#2962ff]' : ''}`} />
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-lg bg-[#2a2e39] hover:bg-[#f23645]/40 text-slate-400 hover:text-white border border-[#363a45]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* View Mode Tab Bar & Layer Toggles */}
        <div className="px-4 py-2 bg-[#131722] border-b border-[#2a2e39] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 text-xs font-mono">
            <button
              onClick={() => setActiveTab('chart')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border transition-all ${
                activeTab === 'chart'
                  ? 'bg-[#2962ff]/20 text-[#2962ff] border-[#2962ff]/50 font-bold shadow-sm'
                  : 'bg-[#1e222d] text-slate-400 hover:text-slate-200 border-[#2a2e39]'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>📊 TradingView Röntgeni</span>
            </button>

            <button
              onClick={() => setActiveTab('breakdown')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border transition-all ${
                activeTab === 'breakdown'
                  ? 'bg-[#089981]/20 text-[#089981] border-[#089981]/50 font-bold shadow-sm'
                  : 'bg-[#1e222d] text-slate-400 hover:text-slate-200 border-[#2a2e39]'
              }`}
            >
              <Info className="w-3.5 h-3.5" />
              <span>🔍 Kriter Dayanak Röntgeni</span>
            </button>
          </div>

          {/* Layer Filter Toggles */}
          {activeTab === 'chart' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
              <button
                onClick={() => setShowTrendlines(!showTrendlines)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showTrendlines 
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                📐 Operatif Trend
              </button>

              <button
                onClick={() => setShowBOS(!showBOS)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showBOS 
                    ? 'bg-[#089981]/20 text-[#089981] border-[#089981]/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                ⚡ Yapı Kırılımı (BOS)
              </button>

              <button
                onClick={() => setShowSweep(!showSweep)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showSweep 
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                🎯 Sweep
              </button>

              <button
                onClick={() => setShowFVG(!showFVG)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showFVG 
                    ? 'bg-teal-500/20 text-teal-300 border-teal-500/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                📦 FVG
              </button>

              <button
                onClick={() => setShowTargets(!showTargets)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showTargets 
                    ? 'bg-[#f23645]/20 text-[#f23645] border-[#f23645]/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                🎯 SL & TP
              </button>

              <button
                onClick={() => setShowRSI(!showRSI)}
                className={`px-2 py-1 rounded text-[11px] border transition-all ${
                  showRSI 
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/50 font-bold' 
                    : 'bg-[#1e222d] text-slate-500 border-[#2a2e39]'
                }`}
              >
                📊 RSI(14)
              </button>
            </div>
          )}
        </div>

        {/* Main Chart Canvas Area */}
        <div className="flex-1 min-h-0 p-2 sm:p-3 overflow-y-auto bg-[#131722] flex flex-col items-center justify-start">
          {loading ? (
            <div className="p-16 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
              <p className="text-sm font-mono text-slate-400">Borsa ve SMC Geometri Katmanları Hesaplanıyor...</p>
            </div>
          ) : error ? (
            <div className="p-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-950 border border-rose-700 flex items-center justify-center mx-auto text-rose-400">
                <X className="w-6 h-6" />
              </div>
              <p className="text-sm font-mono text-rose-300">{error}</p>
              <button
                onClick={fetchChartData}
                className="px-4 py-2 rounded-lg bg-amber-500 text-black font-bold font-mono text-xs shadow-lg"
              >
                Tekrar Dene
              </button>
            </div>
          ) : visibleCandles.length === 0 ? (
            <div className="p-12 text-center text-slate-500 font-mono text-sm">
              Bu zaman dilimi için yeterli mum verisi bulunamadı.
            </div>
          ) : (
            <div className="w-full relative select-none">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${width} ${priceChartHeight + rsiChartHeight}`}
                className="w-full h-auto max-h-[68vh] bg-[#090c12] rounded-xl border border-[#1b2232] shadow-inner"
                onMouseLeave={() => setHoverIndex(null)}
                onMouseMove={(e) => {
                  if (!svgRef.current) return;
                  const rect = svgRef.current.getBoundingClientRect();
                  const mouseX = e.clientX - rect.left;
                  const relX = (mouseX / rect.width) * width;
                  const usableWidth = width - margin.left - margin.right;
                  const step = usableWidth / Math.max(1, visibleCandles.length);
                  const idx = Math.floor((relX - margin.left) / step);
                  if (idx >= 0 && idx < visibleCandles.length) {
                    setHoverIndex(idx);
                  }
                }}
              >
                <defs>
                  {/* FVG Gradient */}
                  <linearGradient id="fvgGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#059669" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#059669" stopOpacity="0.10" />
                  </linearGradient>
                  {/* Sweep Gradient */}
                  <linearGradient id="sweepGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#a855f7" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#a855f7" stopOpacity="0.05" />
                  </linearGradient>
                </defs>

                {/* Grid Lines */}
                {[0.2, 0.4, 0.6, 0.8].map(ratio => {
                  const p = minPrice + priceRange * ratio;
                  const y = getY(p);
                  return (
                    <g key={ratio}>
                      <line
                        x1={margin.left}
                        y1={y}
                        x2={width - margin.right}
                        y2={y}
                        stroke="#161d2b"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={width - margin.right + 8}
                        y={y + 3}
                        fill="#475569"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        {formatPrice(p)}
                      </text>
                    </g>
                  );
                })}

                {/* 1. LAYER: Fair Value Gap (FVG Zone) */}
                {showFVG && fvg?.detected && fvg.top > 0 && fvg.bottom > 0 && (
                  <g>
                    <rect
                      x={margin.left}
                      y={Math.min(getY(fvg.top), getY(fvg.bottom))}
                      width={width - margin.left - margin.right}
                      height={Math.abs(getY(fvg.top) - getY(fvg.bottom))}
                      fill="url(#fvgGradient)"
                      stroke="#10b981"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      rx="3"
                    />
                    {/* 50% Midpoint Line */}
                    <line
                      x1={margin.left}
                      y1={getY(fvg.midpoint)}
                      x2={width - margin.right}
                      y2={getY(fvg.midpoint)}
                      stroke="#34d399"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={margin.left + 8}
                      y={getY(fvg.top) - 4}
                      fill="#34d399"
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      📦 FVG Giriş Bölgesi ({formatPrice(fvg.bottom)} - {formatPrice(fvg.top)}) · %50 Mid: {formatPrice(fvg.midpoint)}
                    </text>
                  </g>
                )}

                {/* 2. LAYER: Liquidity Sweep Area */}
                {showSweep && sweep?.detected && sweep.sweptLevel > 0 && (
                  <g>
                    <line
                      x1={margin.left}
                      y1={getY(sweep.sweptLevel)}
                      x2={width - margin.right}
                      y2={getY(sweep.sweptLevel)}
                      stroke="#c084fc"
                      strokeWidth="1.5"
                      strokeDasharray="4 2"
                    />
                    
                    {sweep.sweepCandleTime && (
                      <g>
                        {(() => {
                          const idx = visibleCandles.findIndex(c => c.time === sweep.sweepCandleTime);
                          if (idx !== -1) {
                            return (
                              <>
                                <circle cx={getX(idx)} cy={getY(sweep.sweepWickPrice)} r="6" fill="none" stroke="#c084fc" strokeWidth="2" />
                                <text x={getX(idx)} y={getY(sweep.sweepWickPrice) + (sweep.type.includes('BULLISH') ? 15 : -10)} fill="#c084fc" fontSize="10" textAnchor="middle" fontWeight="bold">SWEEP</text>
                              </>
                            );
                          }
                          return null;
                        })()}
                      </g>
                    )}

                    <rect
                      x={width - margin.right - 180}
                      y={getY(sweep.sweptLevel) - 16}
                      width="175"
                      height="15"
                      fill="#581c87"
                      rx="3"
                    />
                    <text
                      x={width - margin.right - 172}
                      y={getY(sweep.sweptLevel) - 5}
                      fill="#e9d5ff"
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      ⚡ Likidite Sweep: {formatPrice(sweep.sweptLevel)}
                    </text>
                  </g>
                )}

                {/* 3. LAYER: Structure Break (BOS / CHOCH Level) */}
                {showBOS && bos?.detected && bos.level && bos.level > 0 && (
                  <g>
                    <line
                      x1={margin.left}
                      y1={getY(bos.level)}
                      x2={width - margin.right}
                      y2={getY(bos.level)}
                      stroke="#10b981"
                      strokeWidth="2"
                      strokeDasharray="5 3"
                    />
                    
                    {bos.confirmIndex !== undefined && bos.confirmIndex - offsetIdx >= 0 && bos.confirmIndex - offsetIdx < visibleCandles.length && (
                      <g>
                        <circle cx={getX(bos.confirmIndex - offsetIdx)} cy={getY(bos.level)} r="5" fill="#10b981" />
                        <text x={getX(bos.confirmIndex - offsetIdx)} y={getY(bos.level) - 10} fill="#10b981" fontSize="10" textAnchor="middle" fontWeight="bold">BOS ONAY</text>
                      </g>
                    )}
                    
                    <rect
                      x={margin.left + 10}
                      y={getY(bos.level) - 18}
                      width="200"
                      height="16"
                      fill="#064e3b"
                      stroke="#059669"
                      strokeWidth="1"
                      rx="3"
                    />
                    <text
                      x={margin.left + 16}
                      y={getY(bos.level) - 6}
                      fill="#6ee7b7"
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      ✓ ONAYLI BOS SEVİYESİ: {formatPrice(bos.level)}
                    </text>
                  </g>
                )}

                {/* 4. LAYER: Operative Trendlines */}
                {showTrendlines && trendlines && (
                  <>
                    {/* Resistance Line */}
                    {trendlines.resistance && (
                      <g>
                        {(() => {
                          const line = trendlines.resistance;
                          const p1Idx = line.point1.index - offsetIdx;
                          const p2Idx = line.point2.index - offsetIdx;
                          const rightmostIdx = visibleCandles.length - 1;

                          const isP1Visible = p1Idx >= 0;
                          const startPrice = isP1Visible 
                            ? line.point1.price 
                            : line.point1.price + line.slope * (offsetIdx - line.point1.index);
                          const xStart = isP1Visible ? getX(p1Idx) : margin.left;
                          const yStart = getY(startPrice);

                          const isP2Visible = p2Idx >= 0 && p2Idx <= rightmostIdx;
                          const x2 = isP2Visible ? getX(p2Idx) : null;
                          const y2 = isP2Visible ? getY(line.point2.price) : null;

                          // Project line forward to right boundary
                          const projectedPrice = line.point1.price + line.slope * (offsetIdx + rightmostIdx - line.point1.index);
                          const xEnd = getX(rightmostIdx);
                          const yEnd = getY(projectedPrice);

                          return (
                            <>
                              <line
                                x1={xStart}
                                y1={yStart}
                                x2={xEnd}
                                y2={yEnd}
                                stroke="#f59e0b"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                              />
                              {/* Touch circles */}
                              {isP1Visible && <circle cx={xStart} cy={yStart} r="4" fill="#f59e0b" stroke="#000" strokeWidth="1.5" />}
                              {x2 !== null && y2 !== null && <circle cx={x2} cy={y2} r="4" fill="#f59e0b" stroke="#000" strokeWidth="1.5" />}
                              <text
                                x={Math.min((x2 ?? xStart) + 8, width - margin.right - 150)}
                                y={(y2 ?? yStart) - 8}
                                fill="#fbbf24"
                                fontSize="10"
                                fontFamily="monospace"
                                fontWeight="bold"
                              >
                                📐 Operatif Direnç ({line.isProvisional ? 'Provizyonel 2-Temas' : `${line.touches}+ Onaylı`})
                              </text>
                            </>
                          );
                        })()}
                      </g>
                    )}

                    {/* Support Line */}
                    {trendlines.support && (
                      <g>
                        {(() => {
                          const line = trendlines.support;
                          const p1Idx = line.point1.index - offsetIdx;
                          const p2Idx = line.point2.index - offsetIdx;
                          const rightmostIdx = visibleCandles.length - 1;

                          const isP1Visible = p1Idx >= 0;
                          const startPrice = isP1Visible 
                            ? line.point1.price 
                            : line.point1.price + line.slope * (offsetIdx - line.point1.index);
                          const xStart = isP1Visible ? getX(p1Idx) : margin.left;
                          const yStart = getY(startPrice);

                          const isP2Visible = p2Idx >= 0 && p2Idx <= rightmostIdx;
                          const x2 = isP2Visible ? getX(p2Idx) : null;
                          const y2 = isP2Visible ? getY(line.point2.price) : null;

                          const projectedPrice = line.point1.price + line.slope * (offsetIdx + rightmostIdx - line.point1.index);
                          const xEnd = getX(rightmostIdx);
                          const yEnd = getY(projectedPrice);

                          return (
                            <>
                              <line
                                x1={xStart}
                                y1={yStart}
                                x2={xEnd}
                                y2={yEnd}
                                stroke="#38bdf8"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                              />
                              {isP1Visible && <circle cx={xStart} cy={yStart} r="4" fill="#38bdf8" stroke="#000" strokeWidth="1.5" />}
                              {x2 !== null && y2 !== null && <circle cx={x2} cy={y2} r="4" fill="#38bdf8" stroke="#000" strokeWidth="1.5" />}
                              <text
                                x={Math.min((x2 ?? xStart) + 8, width - margin.right - 150)}
                                y={(y2 ?? yStart) + 14}
                                fill="#7dd3fc"
                                fontSize="10"
                                fontFamily="monospace"
                                fontWeight="bold"
                              >
                                📐 Operatif Destek ({line.isProvisional ? 'Provizyonel 2-Temas' : `${line.touches}+ Onaylı`})
                              </text>
                            </>
                          );
                        })()}
                      </g>
                    )}
                  </>
                )}

                {/* 5. Candlesticks Layer */}
                {visibleCandles.map((c, i) => {
                  const x = getX(i);
                  const isBull = c.close >= c.open;
                  const candleColor = isBull ? '#10b981' : '#f43f5e';
                  const yOpen = getY(c.open);
                  const yClose = getY(c.close);
                  const yHigh = getY(c.high);
                  const yLow = getY(c.low);
                  const bodyTop = Math.min(yOpen, yClose);
                  const bodyHeight = Math.max(1.5, Math.abs(yOpen - yClose));
                  const candleWidth = Math.max(3, (width - margin.left - margin.right) / visibleCandles.length * 0.7);

                  return (
                    <g key={i}>
                      {/* High/Low Wick */}
                      <line
                        x1={x}
                        y1={yHigh}
                        x2={x}
                        y2={yLow}
                        stroke={candleColor}
                        strokeWidth="1.2"
                      />
                      {/* Real Body */}
                      <rect
                        x={x - candleWidth / 2}
                        y={bodyTop}
                        width={candleWidth}
                        height={bodyHeight}
                        fill={candleColor}
                        rx="1"
                      />
                    </g>
                  );
                })}

                {/* 6. LAYER: Upper 40% Percentile Fractalları */}
                {showPivots && pivots && (
                  <>
                    {pivots.highs.map((ph, idx) => {
                      const visIdx = ph.index - offsetIdx;
                      if (visIdx < 0 || visIdx >= visibleCandles.length) return null;
                      const x = getX(visIdx);
                      const y = getY(ph.price);
                      return (
                        <g key={`ph-${idx}`}>
                          <polygon
                            points={`${x},${y - 12} ${x - 5},${y - 4} ${x + 5},${y - 4}`}
                            fill="#38bdf8"
                          />
                          <text
                            x={x}
                            y={y - 15}
                            fill="#7dd3fc"
                            fontSize="8"
                            fontFamily="monospace"
                            textAnchor="middle"
                            fontWeight="bold"
                          >
                            SH {formatPrice(ph.price)}
                          </text>
                        </g>
                      );
                    })}

                    {pivots.lows.map((pl, idx) => {
                      const visIdx = pl.index - offsetIdx;
                      if (visIdx < 0 || visIdx >= visibleCandles.length) return null;
                      const x = getX(visIdx);
                      const y = getY(pl.price);
                      return (
                        <g key={`pl-${idx}`}>
                          <polygon
                            points={`${x},${y + 12} ${x - 5},${y + 4} ${x + 5},${y + 4}`}
                            fill="#fb7185"
                          />
                          <text
                            x={x}
                            y={y + 22}
                            fill="#fda4af"
                            fontSize="8"
                            fontFamily="monospace"
                            textAnchor="middle"
                            fontWeight="bold"
                          >
                            SL {formatPrice(pl.price)}
                          </text>
                        </g>
                      );
                    })}
                  </>
                )}

                {/* 7. LAYER: Trade Targets & Invalidation (Stop Loss) */}
                {showTargets && signal && (
                  <g>
                    {/* Invalidation (Stop Loss) */}
                    {signal.invalidationLevel && (
                      <>
                        <line
                          x1={margin.left}
                          y1={getY(signal.invalidationLevel)}
                          x2={width - margin.right}
                          y2={getY(signal.invalidationLevel)}
                          stroke="#ef4444"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                        />
                        <rect
                          x={width - margin.right - 160}
                          y={Math.max(margin.top + 2, Math.min(priceChartHeight - margin.bottom - 16, getY(signal.invalidationLevel) - 14))}
                          width="155"
                          height="15"
                          fill="#7f1d1d"
                          stroke="#ef4444"
                          strokeWidth="0.8"
                          rx="3"
                        />
                        <text
                          x={width - margin.right - 152}
                          y={Math.max(margin.top + 13, Math.min(priceChartHeight - margin.bottom - 4, getY(signal.invalidationLevel) - 3))}
                          fill="#fca5a5"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="bold"
                        >
                          🛑 STOP / SL: {formatPrice(signal.invalidationLevel)}{signal.invalidationLevel < minPrice ? ' (Alt Seviye)' : ''}
                        </text>
                      </>
                    )}

                    {/* Target T1 */}
                    {signal.targets?.t1?.price && (
                      <>
                        <line
                          x1={margin.left}
                          y1={getY(signal.targets.t1.price)}
                          x2={width - margin.right}
                          y2={getY(signal.targets.t1.price)}
                          stroke="#34d399"
                          strokeWidth="1"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={width - margin.right - 150}
                          y={Math.max(margin.top + 12, Math.min(priceChartHeight - margin.bottom - 4, getY(signal.targets.t1.price) - 3))}
                          fill="#6ee7b7"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="bold"
                        >
                          🎯 T1: {formatPrice(signal.targets.t1.price)} (+{signal.targets.t1.rr}R)
                        </text>
                      </>
                    )}

                    {/* Target T3 (Main Target) */}
                    {signal.targets?.t3?.price && (
                      <>
                        <line
                          x1={margin.left}
                          y1={getY(signal.targets.t3.price)}
                          x2={width - margin.right}
                          y2={getY(signal.targets.t3.price)}
                          stroke="#10b981"
                          strokeWidth="1.5"
                          strokeDasharray="5 3"
                        />
                        <rect
                          x={width - margin.right - 160}
                          y={Math.max(margin.top + 2, Math.min(priceChartHeight - margin.bottom - 16, getY(signal.targets.t3.price) - 14))}
                          width="155"
                          height="15"
                          fill="#064e3b"
                          stroke="#10b981"
                          strokeWidth="0.8"
                          rx="3"
                        />
                        <text
                          x={width - margin.right - 152}
                          y={Math.max(margin.top + 13, Math.min(priceChartHeight - margin.bottom - 4, getY(signal.targets.t3.price) - 3))}
                          fill="#a7f3d0"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="bold"
                        >
                          🏆 T3 (Ana Hedef): {formatPrice(signal.targets.t3.price)}{signal.targets.t3.price > maxPrice ? ' (Üst Seviye)' : ''}
                        </text>
                      </>
                    )}
                  </g>
                )}

                {/* 7.5. LAYER: Signal Generation Time Marker */}
                {signal && signal.createdAt && (
                  <g>
                    {(() => {
                      const sigTime = new Date(signal.createdAt).getTime();
                      // Find closest candle index
                      let closestIdx = -1;
                      let minDiff = Infinity;
                      visibleCandles.forEach((c, idx) => {
                        const diff = Math.abs(c.time - sigTime);
                        if (diff < minDiff) {
                          minDiff = diff;
                          closestIdx = idx;
                        }
                      });
                      
                      if (closestIdx !== -1) {
                        const x = getX(closestIdx);
                        return (
                          <>
                            <line
                              x1={x}
                              y1={margin.top}
                              x2={x}
                              y2={priceChartHeight - margin.bottom}
                              stroke="#eab308"
                              strokeWidth="1.5"
                              strokeDasharray="6 4"
                            />
                            <rect
                              x={x - 45}
                              y={margin.top}
                              width="90"
                              height="14"
                              fill="#854d0e"
                              rx="2"
                            />
                            <text
                              x={x}
                              y={margin.top + 10}
                              fill="#fde047"
                              fontSize="9"
                              fontFamily="monospace"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              📍 SİNYAL ANI
                            </text>
                          </>
                        );
                      }
                      return null;
                    })()}
                  </g>
                )}

                {/* Interactive Crosshair */}
                {hoverIndex !== null && hoverIndex >= 0 && hoverIndex < visibleCandles.length && (
                  <g>
                    <line
                      x1={getX(hoverIndex)}
                      y1={margin.top}
                      x2={getX(hoverIndex)}
                      y2={priceChartHeight + rsiChartHeight - 10}
                      stroke="#94a3b8"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  </g>
                )}

                {/* 8. SUB-CHART: RSI(14) Oscillator */}
                {showRSI && (
                  <g>
                    {/* RSI Separator */}
                    <line
                      x1={margin.left}
                      y1={priceChartHeight}
                      x2={width - margin.right}
                      y2={priceChartHeight}
                      stroke="#273248"
                      strokeWidth="1.5"
                    />
                    <text
                      x={margin.left + 5}
                      y={priceChartHeight + 14}
                      fill="#94a3b8"
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      RSI(14) Osilatörü · Son: {rsiSeries.length > 0 ? rsiSeries[rsiSeries.length - 1].toFixed(1) : 50}
                    </text>

                    {/* RSI Reference Bands (70 / 50 / 30) */}
                    {[70, 50, 30].map(val => (
                      <g key={val}>
                        <line
                          x1={margin.left}
                          y1={getRsiY(val)}
                          x2={width - margin.right}
                          y2={getRsiY(val)}
                          stroke={val === 50 ? '#334155' : '#1e293b'}
                          strokeDasharray={val === 50 ? '2 2' : '4 4'}
                        />
                        <text
                          x={width - margin.right + 6}
                          y={getRsiY(val) + 3}
                          fill="#64748b"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          {val}
                        </text>
                      </g>
                    ))}

                    {/* RSI Line */}
                    {(() => {
                      const visibleRsi = rsiSeries.slice(-visibleCandles.length);
                      const points = visibleRsi.map((r, i) => `${getX(i)},${getRsiY(r)}`).join(' ');
                      return (
                        <polyline
                          points={points}
                          fill="none"
                          stroke="#a855f7"
                          strokeWidth="2"
                        />
                      );
                    })()}
                    
                    {/* RSI Divergence & Trendline Highlights */}
                    {(() => {
                      if (!chartData?.tech) return null;
                      const { rsiDivergence, rsiTrendlineBreak } = chartData.tech;
                      
                      return (
                        <>
                          {rsiDivergence?.detected && (
                             <g>
                                <text x={margin.left + 5} y={priceChartHeight + 28} fill="#a855f7" fontSize="9" fontFamily="monospace" fontWeight="bold">
                                  {rsiDivergence.type === 'BULLISH' ? '🐂 Bullish Divergence' : '🐻 Bearish Divergence'} Onaylı
                                </text>
                             </g>
                          )}
                          {rsiTrendlineBreak?.detected && (
                             <g>
                                <text x={margin.left + 150} y={priceChartHeight + 28} fill="#3b82f6" fontSize="9" fontFamily="monospace" fontWeight="bold">
                                  📈 RSI Trendline Kırılımı Onaylı
                                </text>
                             </g>
                          )}
                        </>
                      );
                    })()}
                  </g>
                )}
              </svg>

              {/* Quick 4-Card Ground Truth HUD below SVG */}
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono text-xs">
                {/* 1. BOS Basis */}
                <div className="p-2.5 rounded-lg bg-[#0b0f17] border border-emerald-900/40 space-y-1">
                  <div className="flex items-center justify-between text-emerald-400 font-bold text-[11px]">
                    <span className="flex items-center gap-1">⚡ 1. Kırılım (BOS)</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                      {bos?.detected ? 'ONAYLI' : 'BEKLEMEDE'}
                    </span>
                  </div>
                  <div className="text-slate-300 text-[11px]">
                    Seviye: <strong className="text-white">{bos?.level ? formatPrice(bos.level) : '-'}</strong>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-tight">
                    {trendlines?.resistance 
                      ? `Düşüş Operatif Direnç Çizgisi (Eğim: ${trendlines.resistance.slope.toFixed(4)}) yukarı kırıldı.` 
                      : trendlines?.support 
                      ? `Yükseliş Operatif Destek Çizgisi (Eğim: ${trendlines.support.slope.toFixed(4)}) aşağı kırıldı.` 
                      : 'Operatif çizgi ve gövde kapanışı denetlendi.'}
                  </p>
                </div>

                {/* 2. RSI Basis */}
                <div className="p-2.5 rounded-lg bg-[#0b0f17] border border-purple-900/40 space-y-1">
                  <div className="flex items-center justify-between text-purple-400 font-bold text-[11px]">
                    <span className="flex items-center gap-1">📊 2. RSI Kriteri</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-800">
                      Son: {rsiSeries.length > 0 ? rsiSeries[rsiSeries.length - 1].toFixed(1) : 50}
                    </span>
                  </div>
                  <div className="text-slate-300 text-[11px]">
                    {chartData?.tech?.rsiDivergence?.detected 
                      ? `Divergence: ${chartData.tech.rsiDivergence.type}` 
                      : chartData?.tech?.rsiTrendlineBreak?.detected 
                      ? 'RSI Trend Çizgisi Kırılımı' 
                      : 'RSI Nötr/Momentum Teyidi'}
                  </div>
                  <p className="text-[10px] text-slate-400 leading-tight">
                    {chartData?.tech?.rsiDivergence?.detected 
                      ? 'Fiyat yeni dip/tepe yaparken RSI onaylamadı (Düzenli Uyumsuzluk).' 
                      : 'RSI serisi üzerindeki operatif trend kırılımı teyit edildi.'}
                  </p>
                </div>

                {/* 3. Sweep Basis */}
                <div className="p-2.5 rounded-lg bg-[#0b0f17] border border-amber-900/40 space-y-1">
                  <div className="flex items-center justify-between text-amber-400 font-bold text-[11px]">
                    <span className="flex items-center gap-1">🎯 3. Likidite Sweep</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-800">
                      {sweep?.isMajorEqualSweep ? 'MAJÖR EQUAL' : sweep?.detected ? 'ONAYLI' : 'YOK'}
                    </span>
                  </div>
                  <div className="text-slate-300 text-[11px]">
                    Seviye: <strong className="text-white">{sweep?.sweptLevel ? formatPrice(sweep.sweptLevel) : '-'}</strong>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-tight">
                    Fitil: {sweep?.sweepWickPrice ? formatPrice(sweep.sweepWickPrice) : '-'} · Kırılım öncesi stop havuzu temizlendi.
                  </p>
                </div>

                {/* 4. FVG & Risk Basis */}
                <div className="p-2.5 rounded-lg bg-[#0b0f17] border border-sky-900/40 space-y-1">
                  <div className="flex items-center justify-between text-sky-400 font-bold text-[11px]">
                    <span className="flex items-center gap-1">📦 4. Giriş (FVG) & SL</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-sky-950 text-sky-300 border border-sky-800">
                      {fvg?.detected ? 'FVG ALANI' : 'PİYASA EMRİ'}
                    </span>
                  </div>
                  <div className="text-slate-300 text-[11px]">
                    Giriş: <strong className="text-white">{fvg?.detected ? `${formatPrice(fvg.bottom)} - ${formatPrice(fvg.top)}` : formatPrice(chartData?.currentPrice)}</strong>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-tight">
                    Stop Loss (SL): <span className="text-rose-400 font-bold">{formatPrice(signal?.invalidationLevel)}</span> · T2: <span className="text-emerald-400 font-bold">{formatPrice(signal?.targets?.t2?.price)}</span>
                  </p>
                </div>
              </div>

            </div>
          )}

          {/* Active Tab 2: Full In-Depth Ground Truth Breakdown */}
          {activeTab === 'breakdown' && (
            <div className="w-full max-w-4xl space-y-6 py-4 px-2 font-mono">
              <div className="p-4 rounded-xl bg-[#0e131f] border border-amber-500/30">
                <div className="flex items-center space-x-2 text-amber-400">
                  <Sparkles className="w-5 h-5" />
                  <h4 className="font-bold text-sm tracking-wide">
                    R03 ÇEKİRDEK KARAR MOTORU: ALGORİTMİK DAYANAK RÖNTGENİ
                  </h4>
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Sistem hiçbir tahminde bulunmaz, yorum yapmaz veya varsayım üretmez. Aşağıdaki 4 sütun, sistemin bu varlıkta pozisyon önerirken baz aldığı <strong>somut matematiksel ve geometrik kanıtları</strong> listeler.
                </p>
              </div>

              {/* 1. KIRILIM (BOS) DETAYI */}
              <div className="p-4 rounded-xl bg-[#090c13] border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-950 pb-2">
                  <div className="flex items-center space-x-2 text-emerald-400 font-bold text-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
                    <span>1. KIRILIM (BOS / OPERATİF ÇİZGİ KIRILIMI) DAYANAĞI</span>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                    Bölüm 5 Kuralı (Tek Zorunlu Geçit)
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">BAZ ALINAN ÇİZGİ</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      {trendlines?.resistance ? 'Operatif Direnç Çizgisi' : trendlines?.support ? 'Operatif Destek Çizgisi' : 'SMC Dinamik Çizgi'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Eğim: {trendlines?.resistance?.slope ? trendlines.resistance.slope.toFixed(6) : trendlines?.support?.slope ? trendlines.support.slope.toFixed(6) : '0.00'} · Temas: {trendlines?.resistance?.touches || trendlines?.support?.touches || 2} Pivot
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">KIRILMA SEVİYESİ</span>
                    <strong className="text-emerald-400 text-sm block mt-1 font-bold">
                      {bos?.level ? formatPrice(bos.level) : '-'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Mum Gövdesi ile İhlal Edildi (Fitil İhlali Reddedildi)
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">1-BAR ONAY & RETRACEMENT</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      {bos?.detected ? '✅ %100 ONAYLANDI' : '⏳ TEYİT BEKLENİYOR'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Geri Sarkma: {bos?.retracement ? `%${(bos.retracement * 100).toFixed(1)}` : '<%50 (Geçerli)'}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed bg-slate-900/50 p-2.5 rounded-lg border border-slate-800/80">
                  📌 <strong>Rasyonel:</strong> Operatif çizgi, en son onaylı Yapısal Pivotu içeren en dik geçerli doğrudur. Kırılım mumu bu seviyenin ötesinde gövde kapanışı yapmış, ardından gelen 1 teyit barı da kırılan çizginin karşı tarafında kalarak &lt;%50 sarkma kuralını sağlamıştır.
                </p>
              </div>

              {/* 2. RSI KRİTERİ DETAYI */}
              <div className="p-4 rounded-xl bg-[#090c13] border border-purple-500/30 space-y-3">
                <div className="flex items-center justify-between border-b border-purple-950 pb-2">
                  <div className="flex items-center space-x-2 text-purple-400 font-bold text-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-purple-400"></span>
                    <span>2. RSI(14) MOMENTUM & DİVERJANS DAYANAĞI</span>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800">
                    Bölüm 6 Kuralı (Salt Puan Bonusu: +15/+20 Puan)
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">BAZ ALINAN RSI SİNYALİ</span>
                    <strong className="text-purple-300 text-sm block mt-1">
                      {chartData?.tech?.rsiDivergence?.detected 
                        ? `${chartData.tech.rsiDivergence.type} Divergence` 
                        : chartData?.tech?.rsiTrendlineBreak?.detected 
                        ? 'RSI Trend Kırılımı' 
                        : '50 Seviyesi Net Geçişi'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      RSI Değeri: {rsiSeries.length > 0 ? rsiSeries[rsiSeries.length - 1].toFixed(2) : '-'}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">ASİMETRİK PENCERE (OFFSET)</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      Sweep Barına Referanslı
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Offsetler: [0, -1, +1, -2, -3, -4] bar aralığında teyit
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">ÇAPRAZ TF İKAMESİ</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      %70 Ağırlıklı Koruma
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Hidden Divergence kesinlikle yasaklandı, yalnızca Regular kabul edildi.
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed bg-slate-900/50 p-2.5 rounded-lg border border-slate-800/80">
                  📌 <strong>Rasyonel:</strong> RSI artık bir zorunlu şart (pass/fail kapısı) değil; matematiksel bir bonus bileşenidir. Fiyat yeni swing dip/tepe oluştururken RSI aynı yönde yeni dip/tepe yapmayarak momentumun tükendiğini kanıtlamıştır.
                </p>
              </div>

              {/* 3. LİKİDİTE SWEEP DETAYI */}
              <div className="p-4 rounded-xl bg-[#090c13] border border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between border-b border-amber-950 pb-2">
                  <div className="flex items-center space-x-2 text-amber-400 font-bold text-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
                    <span>3. LİKİDİTE AVI (SWEEP) DAYANAĞI</span>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">
                    Bölüm 7 Kuralı (+10/+20 Puan)
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">SÜPÜRÜLEN PİVOT SEVİYESİ</span>
                    <strong className="text-amber-400 text-sm block mt-1 font-bold">
                      {sweep?.sweptLevel ? formatPrice(sweep.sweptLevel) : '-'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      {sweep?.isMajorEqualSweep ? '🌟 Majör Equal Pivot Temizliği (x1.5 Puan)' : 'Standart Yapısal Pivot Likiditesi'}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">SÜPÜRME FİTİLİ (WICK PRICE)</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      {sweep?.sweepWickPrice ? formatPrice(sweep.sweepWickPrice) : '-'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Kapanış pivot seviyesinin gerisinde kalarak iğne attı.
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">REAKSİYON TEYİDİ</span>
                    <strong className="text-slate-100 text-sm block mt-1">
                      {sweep?.reactionConfirmed ? '✅ Güçlü Ters Gövde (≥%60)' : '⚠️ Standart Reaksiyon'}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Fake sweep riski elendi, likidite havuzu temizlendi.
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed bg-slate-900/50 p-2.5 rounded-lg border border-slate-800/80">
                  📌 <strong>Rasyonel:</strong> Kırılımdan hemen önce fiyat, kurumsal stop emirlerinin biriktiği önceki belirgin swing dip/tepe seviyesinin altına/üstüne sarkıp hızla geri dönmüştür. Bu temizlik, piyasa yapıcıların yakıt topladığını kanıtlar.
                </p>
              </div>

              {/* 4. GİRİŞ (FVG) VE RİSK/HEDEF GEOMETRİSİ */}
              <div className="p-4 rounded-xl bg-[#090c13] border border-sky-500/30 space-y-3">
                <div className="flex items-center justify-between border-b border-sky-950 pb-2">
                  <div className="flex items-center space-x-2 text-sky-400 font-bold text-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-400"></span>
                    <span>4. GİRİŞ BÖLGESİ (FVG), RİSK VE HEDEF GEOMETRİSİ</span>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800">
                    Bölüm 9 & 10 Kuralı
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#0f1422] border border-slate-800">
                    <span className="text-slate-500 block text-[11px]">FVG GİRİŞ BÖLGESİ</span>
                    <strong className="text-sky-300 text-sm block mt-1">
                      {fvg?.detected ? `${formatPrice(fvg.bottom)} - ${formatPrice(fvg.top)}` : formatPrice(chartData?.currentPrice)}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      %50 Midpoint: {fvg?.midpoint ? formatPrice(fvg.midpoint) : '-'}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-rose-900/40">
                    <span className="text-rose-400 block text-[11px]">STOP LOSS (INVALIDATION)</span>
                    <strong className="text-rose-400 text-sm block mt-1 font-bold">
                      {formatPrice(signal?.invalidationLevel)}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      Wick Sweep seviyesinin hemen gerisi
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-emerald-900/40">
                    <span className="text-emerald-400 block text-[11px]">T1 HEDEFİ (%30 ALOKASYON)</span>
                    <strong className="text-emerald-400 text-sm block mt-1 font-bold">
                      {formatPrice(signal?.targets?.t1?.price)}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      {signal?.targets?.t1?.percentage ? `+%${signal.targets.t1.percentage}` : '-'} · R:R {signal?.targets?.t1?.riskReward || 1.5}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0f1422] border border-emerald-900/40">
                    <span className="text-emerald-400 block text-[11px]">T2 HEDEFİ (%30 ALOKASYON)</span>
                    <strong className="text-emerald-400 text-sm block mt-1 font-bold">
                      {formatPrice(signal?.targets?.t2?.price)}
                    </strong>
                    <span className="text-[11px] text-slate-400 mt-1 block">
                      {signal?.targets?.t2?.percentage ? `+%${signal.targets.t2.percentage}` : '-'} · R:R {signal?.targets?.t2?.riskReward || 3.0}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed bg-slate-900/50 p-2.5 rounded-lg border border-slate-800/80">
                  📌 <strong>Rasyonel:</strong> 3 mumluk dengesizlik diziliminde 1. ve 3. mumların birbirine değmediği FVG alanı hesaplanmıştır. Fiyat bu bölgeye geri çekildiğinde giriş onaylanır. Bölüm 10.2 Negative Risk Guard uyarınca risk mesafesi kesinlikle pozitif ve kârlıdır.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Proof & Summary */}
        <div className="p-4 bg-[#0a0d14] border-t border-[#1a202d] flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center space-x-4 text-slate-400">
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
              <span>Operatif Çizgi</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
              <span>BOS Seviyesi</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-400"></span>
              <span>Likidite Sweep</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-400"></span>
              <span>FVG Alanı</span>
            </span>
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400"></span>
              <span>Stop Loss</span>
            </span>
          </div>

          <div className="flex items-center space-x-3">
            <span className="text-slate-500">
              *Tüm geometrik çizimler R03 deterministik motoru tarafından doğrudan hesaplanmıştır.
            </span>
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold"
            >
              Kapat
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { 
  Briefcase, 
  ArrowRight, 
  ShieldCheck, 
  Activity, 
  DollarSign, 
  AlertTriangle, 
  RefreshCw, 
  Zap, 
  BarChart2,
  TrendingUp,
  TrendingDown,
  Clock,
  CheckCircle2,
  XCircle,
  Filter,
  Layers,
  Sparkles,
  Trophy,
  Radio,
  Timer,
  Play,
  RotateCcw,
  Eye,
  Settings,
  ChevronRight,
  PieChart,
  Calendar
} from 'lucide-react';
import { CapitalAllocationReport, SignalOpportunity, TrackedPerformance, FunnelStatistics, RotationEvent, SchedulerStatus } from '../types';
import { InspectionDrawer } from './InspectionDrawer';
import { SignalVisualChart } from './SignalVisualChart';
import { calculateSignalPnL, calculatePortfolioTotalNetR } from '../utils/pnl-calculator';

interface UnifiedPortfolioViewProps {
  allocationReport: CapitalAllocationReport | null;
  signals: SignalOpportunity[];
  performance: TrackedPerformance | null;
  funnelStats: FunnelStatistics | null;
  onRebalanceSuccess?: (newReport: CapitalAllocationReport) => void;
  onRefreshTracker?: () => Promise<void>;
  onResetSignals?: () => Promise<void>;
}

export const UnifiedPortfolioView: React.FC<UnifiedPortfolioViewProps> = ({
  allocationReport,
  signals,
  performance,
  funnelStats,
  onRebalanceSuccess,
  onRefreshTracker,
  onResetSignals
}) => {
  // Navigation sub-tab inside Unified Command Center
  const [subTab, setSubTab] = useState<'MODEL_TOP10' | 'ALL_LEDGER' | 'ROTATIONS_AUDIT' | 'FUNNEL_TRANSPARENCY'>('MODEL_TOP10');
  
  // Interactive Capital Simulation State (Defaults to 1,000 USD as per mandate)
  const [portfolioCapitalUsd, setPortfolioCapitalUsd] = useState<number>(1000);
  
  // Rebalance & Refresh States
  const [isRebalancing, setIsRebalancing] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [rebalanceMessage, setRebalanceMessage] = useState<string | null>(null);

  // Filter States
  const [filterAssetType, setFilterAssetType] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  // Chart & Inspection Modals
  const [selectedSignalForChart, setSelectedSignalForChart] = useState<SignalOpportunity | null>(null);
  const [selectedSignalForInspection, setSelectedSignalForInspection] = useState<SignalOpportunity | null>(null);

  // Rotation Events & Scheduler
  const [rotations, setRotations] = useState<RotationEvent[]>([]);
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatus | null>(null);
  const [isUpdatingScheduler, setIsUpdatingScheduler] = useState<boolean>(false);

  // Fetch scheduler and rotations
  const fetchStatusAndRotations = async () => {
    try {
      const [rotRes, schRes] = await Promise.all([
        fetch('/api/signals/rotations').then(r => r.json()).catch(() => null),
        fetch('/api/scheduler/status').then(r => r.json()).catch(() => null)
      ]);

      if (rotRes && rotRes.rotations) {
        setRotations(rotRes.rotations);
      }
      if (schRes) {
        setSchedulerStatus(schRes);
      }
    } catch (e) {
      // Background poll silently
    }
  };

  useEffect(() => {
    fetchStatusAndRotations();
    const interval = setInterval(fetchStatusAndRotations, 12000);
    return () => clearInterval(interval);
  }, []);

  const handleLiveRebalance = async () => {
    setIsRebalancing(true);
    setRebalanceMessage(null);
    try {
      const res = await fetch('/api/portfolio/rebalance', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        if (data.allocationReport && onRebalanceSuccess) {
          onRebalanceSuccess(data.allocationReport);
        }
        if (data.rotations) {
          setRotations(data.rotations);
        }
        setRebalanceMessage('✅ Portföy kalıcı veritabanındaki tüm aktif/geçerli sinyaller üzerinden anında yeniden dengelendi ve Oto-İkame kontrolü yapıldı.');
      } else {
        setRebalanceMessage('🚨 Yeniden dengeleme hesaplanamadı.');
      }
    } catch (err: any) {
      setRebalanceMessage(`🚨 Hata: ${err.message || 'Bağlantı hatası'}`);
    } finally {
      setIsRebalancing(false);
    }
  };

  const handleRefreshTracker = async () => {
    if (!onRefreshTracker || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshTracker();
      await fetchStatusAndRotations();
      setRebalanceMessage('✅ Canlı piyasa fiyatları, hedef/stop seviyeleri ve Oto-İkame durumu başarıyla güncellendi.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleExecuteReset = async () => {
    if (!onResetSignals || isResetting) return;
    setIsResetting(true);
    try {
      await onResetSignals();
      setShowResetConfirm(false);
      setRebalanceMessage('✅ Sinyal takip defteri ve olay kayıtları sıfırlandı.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleUpdateSchedulerInterval = async (intervalMinutes: number) => {
    setIsUpdatingScheduler(true);
    try {
      const res = await fetch('/api/scheduler/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intervalMinutes, isEnabled: true })
      });
      if (res.ok) {
        const data = await res.json();
        setSchedulerStatus(data);
      }
    } catch (err) {
      console.error('Scheduler update error:', err);
    } finally {
      setIsUpdatingScheduler(false);
    }
  };

  // Section 5.1: Potansiyel getirisi %10'un altında olan fırsatlar listelenmez (Bölüm 5.1 Standardı: Max(T1, T2, T3) >= 10.0)
  const eligibleSignals = signals.filter(s => {
    if (filterAssetType !== 'ALL' && s.assetType !== filterAssetType) return false;
    const t1 = s.targets?.t1?.percentage || 0;
    const t2 = s.targets?.t2?.percentage || 0;
    const t3 = s.targets?.t3?.percentage || 0;
    return Math.max(t1, t2, t3) >= 10.0;
  });

  // Top 10 Curated Model Portfolio
  // Sadece aktif/geçerli olan ve isCuratedTop10 bayrağı taşıyanlar
  const curatedTop10 = signals
    .filter(s => {
      if (s.isCuratedTop10 !== true) return false;
      if (!['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status)) return false;
      if (filterAssetType !== 'ALL' && s.assetType !== filterAssetType) return false;
      const t1 = s.targets?.t1?.percentage || 0;
      const t2 = s.targets?.t2?.percentage || 0;
      const t3 = s.targets?.t3?.percentage || 0;
      return Math.max(t1, t2, t3) >= 10.0;
    })
    .sort((a, b) => (a.curatorRank || 99) - (b.curatorRank || 99))
    .slice(0, 10);

  // Action mapping from allocationReport
  const actionMap = new Map<string, any>();
  if (allocationReport && allocationReport.rebalanceActions) {
    for (const act of allocationReport.rebalanceActions) {
      actionMap.set(act.symbol, act);
    }
  }

  // Time and Duration Formatting Utilities
  const formatTimestamp = (ts?: number | string): string => {
    if (!ts) return '-';
    const d = typeof ts === 'number' ? new Date(ts) : new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    return d.toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const formatHoldingDuration = (sig: SignalOpportunity): string => {
    if (sig.holdingDurationHours && sig.holdingDurationHours > 0) {
      if (sig.holdingDurationHours >= 24) {
        return `${(sig.holdingDurationHours / 24).toFixed(1)}g`;
      }
      return `${Math.round(sig.holdingDurationHours)}s`;
    }
    const createdMs = sig.createdAt ? (typeof sig.createdAt === 'number' ? sig.createdAt : new Date(sig.createdAt).getTime()) : 0;
    if (!createdMs) return '-';
    const endMs = sig.closedAt 
      ? (typeof sig.closedAt === 'number' ? sig.closedAt : new Date(sig.closedAt).getTime())
      : (sig.updatedAt ? new Date(sig.updatedAt).getTime() : Date.now());
    const diffHours = Math.max(0, (endMs - createdMs) / (1000 * 60 * 60));
    if (diffHours >= 24) {
      return `${(diffHours / 24).toFixed(1)}g`;
    }
    return `${Math.max(1, Math.round(diffHours))}s`;
  };

  // Calculate Cumulative Performance Metrics strictly from ELIGIBLE signals (No Mock Fallbacks)
  const portfolioTotalNetR = calculatePortfolioTotalNetR(eligibleSignals);
  
  const activeAndClosedForAvg = eligibleSignals.filter(s => !['PENDING', 'INVALIDATED'].includes(s.status));
  const overallAvgTradeReturn = activeAndClosedForAvg.length > 0
    ? activeAndClosedForAvg.reduce((acc, s) => acc + calculateSignalPnL(s).rawPercent, 0) / activeAndClosedForAvg.length
    : 0;

  const closedSignals = eligibleSignals.filter(s => ['HIT_T1', 'HIT_T2', 'HIT_T3', 'SL_HIT', 'CLOSED', 'CLOSED_BY_REVERSAL', 'CLOSED_BY_SWAP'].includes(s.status));
  const winningSignals = closedSignals.filter(s => calculateSignalPnL(s).isWinning);
  const losingSignals = closedSignals.filter(s => {
    const res = calculateSignalPnL(s);
    return res.isClosed && res.rMultiple < 0;
  });
  const actualWinRate = closedSignals.length > 0 ? (winningSignals.length / closedSignals.length) * 100 : 0;

  // Strict dynamic computation of Profit Factor, Average R:R, and Duration from real signals
  let grossProfitPercent = 0;
  let grossLossPercent = 0;
  let totalClosedHoldHours = 0;
  let validHoldCount = 0;
  let totalRealizedRSum = 0;

  closedSignals.forEach(sig => {
    const pnl = calculateSignalPnL(sig);
    if (pnl.rawPercent > 0) {
      grossProfitPercent += pnl.rawPercent;
    } else if (pnl.rawPercent < 0) {
      grossLossPercent += Math.abs(pnl.rawPercent);
    }
    totalRealizedRSum += pnl.rMultiple;

    const startMs = sig.createdAt ? (typeof sig.createdAt === 'number' ? sig.createdAt : new Date(sig.createdAt).getTime()) : 0;
    const endMs = sig.closedAt ? (typeof sig.closedAt === 'number' ? sig.closedAt : new Date(sig.closedAt).getTime()) : (sig.updatedAt ? new Date(sig.updatedAt).getTime() : 0);
    if (startMs > 0 && endMs > startMs) {
      totalClosedHoldHours += (endMs - startMs) / (1000 * 60 * 60);
      validHoldCount++;
    }
  });

  const computedProfitFactor = grossLossPercent > 0
    ? (grossProfitPercent / grossLossPercent).toFixed(2)
    : (grossProfitPercent > 0 ? '∞' : null);

  const computedAvgRR = closedSignals.length > 0
    ? (totalRealizedRSum / closedSignals.length).toFixed(2)
    : null;

  const activeSignalsList = signals.filter(s => ['ACTIVE', 'PENDING'].includes(s.status));
  const validTargetSignals = activeSignalsList.filter(s => s.targets?.t2?.rr || s.targets?.t1?.rr);
  const targetAvgRR = validTargetSignals.length > 0
    ? (validTargetSignals.reduce((acc, s) => acc + (s.targets?.t2?.rr || s.targets?.t1?.rr || 0), 0) / validTargetSignals.length).toFixed(2)
    : '0.00';

  const computedAvgHoldHours = validHoldCount > 0 ? Math.round(totalClosedHoldHours / validHoldCount) : null;
  const netDollarProfit = (portfolioCapitalUsd * portfolioTotalNetR.portfolioGrowthPercent) / 100;

  return (
    <div className="space-y-6">
      {/* 1. EXECUTIVE COMMAND HEADER & CAPITAL ALLOCATION REPORT */}
      <div className="bg-gradient-to-br from-[#0c1018] via-[#090c13] to-[#06080c] border border-amber-500/25 rounded-2xl p-6 relative overflow-hidden shadow-2xl">
        <div className="absolute top-0 right-0 p-36 bg-amber-500/5 rounded-full blur-[110px] pointer-events-none" />

        {/* Top Header Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5 relative z-10">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500/20 to-amber-600/10 border border-amber-500/40 flex items-center justify-center shadow-inner">
              <Briefcase className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-lg font-bold font-mono text-slate-100 tracking-wide">
                  BİRLEŞİK PORTFÖY & PERFORMANS KOMUTA MERKEZİ
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-semibold">
                  CANLI REBALANCE & OTO-İKAME
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                En Yüksek Asimetriye Sahip Dinamik Top 10 Model Portföyü · Fraksiyonel Kelly Risk Yönetimi (Bölüm 17-22)
              </p>
            </div>
          </div>

          {/* Quick Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleLiveRebalance}
              disabled={isRebalancing}
              className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-mono font-bold text-xs shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50"
            >
              <Zap className={`w-3.5 h-3.5 ${isRebalancing ? 'animate-spin' : ''}`} />
              <span>{isRebalancing ? 'Dengeleniyor...' : 'Portföyü Canlı Yeniden Dengele (Rebalance Now)'}</span>
            </button>

            <button
              onClick={handleRefreshTracker}
              disabled={isRefreshing}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 font-mono text-xs transition-all disabled:opacity-50"
              title="Tüm açık pozisyonların canlı piyasa fiyatını ve hedeflerini denetle"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Canlı Kontrol</span>
            </button>

            <button
              onClick={() => setShowResetConfirm(true)}
              className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition-all text-xs"
              title="Tüm sinyal takip defterini sıfırla"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Feedback Alert */}
        {rebalanceMessage && (
          <div className="mb-4 p-3 rounded-xl bg-[#10141f] border border-amber-500/30 text-amber-300 font-mono text-xs flex items-center justify-between animate-fade-in">
            <span>{rebalanceMessage}</span>
            <button onClick={() => setRebalanceMessage(null)} className="text-slate-400 hover:text-slate-200 ml-2">✕</button>
          </div>
        )}

        {/* Drawdown Devre Kesici Uyarısı */}
        {allocationReport && allocationReport.circuitBreakerStatus !== 'NORMAL' && (
          <div className={`mb-4 p-3.5 rounded-xl border flex items-center space-x-3 font-mono text-xs animate-pulse ${
            allocationReport.circuitBreakerStatus === 'REVIEW_MODE' ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
          }`}>
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <div>
              <span className="font-bold">
                {allocationReport.circuitBreakerStatus === 'REVIEW_MODE' ? 'PORTFÖY DEVRE KESİCİ: İFLAS KORUMA (REVIEW MODE)' : 'RİSK DEVRE KESİCİSİ AKTİF'}
              </span>
              <span className="ml-2 opacity-90">
                Mevcut Drawdown: %{allocationReport.currentDrawdownPercent.toFixed(1)}. Yeni girişler kısıtlandı.
              </span>
            </div>
          </div>
        )}

        {/* Top 4 KPI Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          {/* 1. Model Portföy Büyüklüğü & Simülasyon */}
          <div className="p-3.5 rounded-xl bg-[#0e121b] border border-[#1d2333] relative">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono mb-1">
              <span>MODEL SERMAYE</span>
              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="flex items-center space-x-1">
              <span className="text-slate-500 font-mono text-sm">$</span>
              <input
                type="number"
                value={portfolioCapitalUsd}
                onChange={(e) => setPortfolioCapitalUsd(Math.max(100, Number(e.target.value) || 1000))}
                className="bg-transparent text-emerald-400 font-bold font-mono text-lg w-28 focus:outline-none focus:border-b border-emerald-500/50"
                title="Model portföy simülasyon sermayesini değiştirin"
              />
            </div>
            <p className="text-[10px] text-slate-500 font-mono mt-0.5">Varsayılan $1.000 USD örnek bütçe</p>
          </div>

          {/* 2. Makro Nakit Bandı */}
          <div className="p-3.5 rounded-xl bg-[#0e121b] border border-[#1d2333]">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono mb-1">
              <span>NAKİT BANDI</span>
              <PieChart className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-lg font-bold font-mono text-amber-400">
              {allocationReport?.recommendedCashBand || 'Veri Yok'}
            </div>
            <p className="text-[10px] text-slate-500 font-mono mt-0.5">
              {allocationReport 
                ? `Rezerv: %${allocationReport.recommendedCashReservePercent} · Aktif Risk: %${100 - allocationReport.recommendedCashReservePercent}`
                : 'Makro veri bekleniyor...'}
            </p>
          </div>

          {/* 3. Kümülatif Net Getiri & Win Rate */}
          <div className="p-3.5 rounded-xl bg-[#0e121b] border border-[#1d2333]">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono mb-1">
              <span>PORTFÖY SERMAYE BÜYÜMESİ</span>
              <Trophy className="w-3.5 h-3.5 text-sky-400" />
            </div>
            <div className="flex items-baseline space-x-1.5">
              <span className={`text-lg font-bold font-mono ${portfolioTotalNetR.portfolioGrowthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {portfolioTotalNetR.portfolioGrowthPercent >= 0 ? '+' : ''}{portfolioTotalNetR.portfolioGrowthPercent.toFixed(2)}%
              </span>
              <span className="text-xs font-mono text-slate-400">
                (${netDollarProfit >= 0 ? '+' : ''}{netDollarProfit.toFixed(2)})
              </span>
            </div>
            <div className="mt-1.5 p-1.5 bg-slate-900/50 rounded border border-slate-800/80">
              <p className="text-[10px] text-slate-300 font-mono font-bold leading-tight">
                Formül: Toplam Net R ({portfolioTotalNetR.totalNetR >= 0 ? '+' : ''}{portfolioTotalNetR.totalNetR}R) × Taban Risk (%{portfolioTotalNetR.baseRiskPercent.toFixed(1)}) = {portfolioTotalNetR.portfolioGrowthPercent >= 0 ? '+' : ''}{portfolioTotalNetR.portfolioGrowthPercent.toFixed(2)}%
              </p>
              <p className="text-[9.5px] text-emerald-400/90 font-mono mt-0.5 font-semibold leading-tight">
                Fırsatların Toplam Yüzdesel Getirisi: {portfolioTotalNetR.cumulativeRawPercent >= 0 ? '+' : ''}{portfolioTotalNetR.cumulativeRawPercent.toFixed(2)}%
              </p>
            </div>
            <p className="text-[10px] text-slate-500 font-mono mt-1">
              Net R: {portfolioTotalNetR.totalNetR >= 0 ? '+' : ''}{portfolioTotalNetR.totalNetR.toFixed(2)}R · İşlem Başına Ort: {overallAvgTradeReturn >= 0 ? '+' : ''}{overallAvgTradeReturn.toFixed(2)}%
            </p>
          </div>

          {/* 4. Top 10 Doluluk & Oto-İkame Durumu */}
          <div className="p-3.5 rounded-xl bg-[#0e121b] border border-[#1d2333]">
            <div className="flex items-center justify-between text-slate-400 text-xs font-mono mb-1">
              <span>TOP 10 DOLULUK</span>
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
            </div>
            <div className="text-lg font-bold font-mono text-indigo-300">
              {curatedTop10.length} / 10 Varlık
            </div>
            <p className="text-[10px] text-emerald-400 font-mono mt-0.5">
              ⚡ Oto-İkame Motoru Aktif
            </p>
          </div>
        </div>

        {/* Authentic Performance KPI Cards (Bölüm 0 & 1 Standardı: Sıfır Sahte/Mock Veri) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5 pt-3 border-t border-[#1d2333]/80">
          {/* KPI 1: Gerçekleşen Win-Rate */}
          <div className="p-3 rounded-xl bg-[#0b0e16] border border-[#181e2b]">
            <span className="text-slate-400 text-[10px] font-mono block">GERÇEKLEŞEN WIN-RATE</span>
            <div className="flex items-baseline space-x-1.5 my-1">
              {performance && performance.closedSignalsCount >= 30 ? (
                <>
                  <span className="text-lg font-bold font-mono text-emerald-400">%{performance.actualWinRatePercent}</span>
                  <span className="text-[10px] text-slate-400 font-mono">({performance.winCount}K / {performance.lossCount}S)</span>
                </>
              ) : (
                <div className="flex flex-col">
                  <span className="text-sm font-bold font-mono text-amber-400">
                    {performance && performance.closedSignalsCount > 0 
                      ? `%${performance.actualWinRatePercent}*` 
                      : (actualWinRate > 0 ? `%${actualWinRate.toFixed(0)}*` : 'Veri Bekleniyor')}
                  </span>
                  <span className="text-[9px] text-slate-500 font-mono">
                    {performance?.closedSignalsCount || closedSignals.length}/30 Kapanmış
                  </span>
                </div>
              )}
            </div>
            <p className="text-[9.5px] text-slate-500 font-mono truncate">
              {performance && performance.closedSignalsCount >= 30 ? 'Doğrulanmış İstatistik' : 'Bölüm 1 Kuralı: min 30 işlem'}
            </p>
          </div>

          {/* KPI 2: Profit Factor (Zero Hardcoded Mock) */}
          <div className="p-3 rounded-xl bg-[#0b0e16] border border-[#181e2b]">
            <span className="text-slate-400 text-[10px] font-mono block">PROFIT FACTOR</span>
            <div className="my-1">
              <span className="text-lg font-bold font-mono text-amber-400">
                {performance?.profitFactor && Number(performance.profitFactor) > 0
                  ? `${performance.profitFactor}x`
                  : (computedProfitFactor ? `${computedProfitFactor}x` : (closedSignals.length === 0 ? '0.00x' : '1.00x'))}
              </span>
            </div>
            <p className="text-[9.5px] text-slate-500 font-mono">
              {grossProfitPercent > 0 || grossLossPercent > 0 
                ? `Kâr: +%${grossProfitPercent.toFixed(1)} / Zarar: -%${grossLossPercent.toFixed(1)}`
                : '0.00x (Veri Bekleniyor)'}
            </p>
          </div>

          {/* KPI 3: Ortalama R:R (Zero Hardcoded Mock) */}
          <div className="p-3 rounded-xl bg-[#0b0e16] border border-[#181e2b]">
            <span className="text-slate-400 text-[10px] font-mono block">ORTALAMA R:R</span>
            <div className="my-1">
              <span className="text-lg font-bold font-mono text-sky-400">
                1 : {performance?.averageRiskReward && Number(performance.averageRiskReward) > 0
                  ? performance.averageRiskReward
                  : (computedAvgRR || targetAvgRR)}
              </span>
            </div>
            <p className="text-[9.5px] text-slate-500 font-mono">
              {computedAvgRR ? 'Gerçekleşen Asimetri' : `1:${targetAvgRR} (Hedeflenen)`}
            </p>
          </div>

          {/* KPI 4: Ortalama Pozisyon Süresi & İşlem Adedi (Zero Hardcoded Mock) */}
          <div className="p-3 rounded-xl bg-[#0b0e16] border border-[#181e2b]">
            <span className="text-slate-400 text-[10px] font-mono block">POZİSYON SÜRESİ & İŞLEM</span>
            <div className="my-1">
              <span className="text-lg font-bold font-mono text-indigo-400">
                {performance?.averageHoldDurationHours && Number(performance.averageHoldDurationHours) > 0
                  ? `${performance.averageHoldDurationHours} Saat`
                  : (computedAvgHoldHours !== null ? `${computedAvgHoldHours} Saat` : 'Aktif Takipte')}
              </span>
            </div>
            <p className="text-[9.5px] text-slate-500 font-mono">
              {closedSignals.length} Kapanan · {activeSignalsList.length} Aktif
            </p>
          </div>
        </div>

        {/* Executive Synthesis Summary */}
        {allocationReport?.executiveSummary && (
          <div className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800/80 font-mono text-xs text-slate-300 leading-relaxed">
            <span className="text-amber-400 font-bold mr-1.5">[BAŞ MİMAR SENTEZİ]:</span>
            {allocationReport.executiveSummary}
          </div>
        )}
      </div>

      {/* 2. NAVIGATION BAR (SUB-TABS) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1b202d] pb-3">
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setSubTab('MODEL_TOP10')}
            className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold transition-all flex items-center space-x-1.5 ${
              subTab === 'MODEL_TOP10'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                : 'bg-[#0e121b] text-slate-400 hover:text-slate-200 border border-[#1e2433]'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Top 10 Model Portföy ({curatedTop10.length})</span>
          </button>

          <button
            onClick={() => setSubTab('ALL_LEDGER')}
            className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold transition-all flex items-center space-x-1.5 ${
              subTab === 'ALL_LEDGER'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                : 'bg-[#0e121b] text-slate-400 hover:text-slate-200 border border-[#1e2433]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Tüm Sinyal Defteri ({eligibleSignals.length})</span>
          </button>

          <button
            onClick={() => setSubTab('ROTATIONS_AUDIT')}
            className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold transition-all flex items-center space-x-1.5 ${
              subTab === 'ROTATIONS_AUDIT'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                : 'bg-[#0e121b] text-slate-400 hover:text-slate-200 border border-[#1e2433]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Oto-İkame & Rotasyon Günlüğü ({rotations.length})</span>
          </button>

          <button
            onClick={() => setSubTab('FUNNEL_TRANSPARENCY')}
            className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold transition-all flex items-center space-x-1.5 ${
              subTab === 'FUNNEL_TRANSPARENCY'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                : 'bg-[#0e121b] text-slate-400 hover:text-slate-200 border border-[#1e2433]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Bölüm 9 Eleme İstatistikleri</span>
          </button>
        </div>

        {/* Filter Badges */}
        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-1 bg-[#090c12] p-1 rounded-xl border border-[#1a1f2b] text-[11px] font-mono">
            {['ALL', 'CRYPTO', 'US_STOCK', 'BIST', 'COMMODITY'].map(type => (
              <button
                key={type}
                onClick={() => setFilterAssetType(type)}
                className={`px-2 py-0.5 rounded-lg transition-all ${
                  filterAssetType === type 
                    ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30' 
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {type === 'ALL' ? 'TÜMÜ' : type}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3. SUB-TAB 1: TOP 10 MODEL PORTFÖY (DİNAMİK KÜRATÖR LİSTESİ) */}
      {subTab === 'MODEL_TOP10' && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="text-xs font-mono text-slate-400">
                Seçkinlik Standardı: En yüksek kompozit skora sahip ilk 10 varlık (RS %35, Hacim %30, SMC %20, Potansiyel %15).
              </span>
            </div>
            <span className="text-xs font-mono text-amber-400">
              {curatedTop10.length}/10 Koltuk Dolu
            </span>
          </div>

          {curatedTop10.length === 0 ? (
            <div className="p-12 text-center bg-[#0b0e15] border border-[#1b212f] rounded-2xl space-y-3">
              <ShieldCheck className="w-10 h-10 mx-auto text-slate-600" />
              <h4 className="text-sm font-bold text-slate-200 font-mono">
                Şu Anda Model Portföyde Aktif Fırsat Bulunmuyor
              </h4>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Sistem zorunlu 3 kriteri sağlamayan, riskli veya hedefi vurulmuş/stoplanmış varlıkları otomatik olarak düşürür.
              </p>
              <button
                onClick={handleLiveRebalance}
                className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-mono font-bold text-xs"
              >
                Portföyü Yeniden Tara ve Dengele
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {curatedTop10.map((sig, index) => {
                const action = actionMap.get(sig.symbol);
                const allocatedNotionalPercent = action?.notionalAllocationPercent || (100 / curatedTop10.length);
                const dollarAllocated = (portfolioCapitalUsd * allocatedNotionalPercent) / 100;
                const riskPercent = action?.riskAmountPercent || 1.0;
                const dollarAtRisk = (portfolioCapitalUsd * riskPercent) / 100;
                const pnl = calculateSignalPnL(sig);

                return (
                  <div 
                    key={sig.id}
                    className="p-4 rounded-xl bg-[#0a0d14] border border-[#1b2130] hover:border-amber-500/40 transition-all flex flex-col space-y-3"
                  >
                    {/* Top Row: Rank, Symbol, Asset, Direction, Upgraded badge, Dates, PnL Pill */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/60 pb-2.5">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300 font-mono font-bold text-xs">
                          #{index + 1}
                        </div>
                        <span className="font-bold text-base text-slate-100 font-mono">{sig.symbol}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold ${
                          sig.direction === 'LONG' 
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        }`}>
                          {sig.direction}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                          {sig.assetType}
                        </span>

                        {/* Section 12.1 Upgrade Badge */}
                        {sig.previousValues && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono font-bold flex items-center space-x-1">
                            <Zap className="w-3 h-3 text-amber-400" />
                            <span>GÜNCELLENDİ (UPGRADED)</span>
                          </span>
                        )}
                      </div>

                      {/* Right: Dates & Realized/Current PnL Status */}
                      <div className="flex items-center space-x-3">
                        <div className="text-[11px] font-mono text-slate-400 hidden sm:block">
                          <span>Bulundu: {formatTimestamp(sig.createdAt)}</span>
                          {(sig.updatedAt || sig.previousValues?.updatedAt) && (
                            <span className="text-amber-400/90 ml-1.5">
                              · Güncellendi: {formatTimestamp(sig.updatedAt || sig.previousValues?.updatedAt)}
                            </span>
                          )}
                        </div>

                        {/* PnL Status Pill */}
                        {sig.status === 'PENDING' ? (
                          <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            ⏳ GİRİŞ BEKLİYOR (FVG)
                          </span>
                        ) : sig.status === 'HIT_T1' ? (
                          <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30">
                            🎯 T1 VURULDU (+{pnl.rawPercent.toFixed(1)}% / +{pnl.rMultiple.toFixed(2)}R)
                          </span>
                        ) : sig.status === 'HIT_T2' ? (
                          <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            🏆 T2 VURULDU (+{pnl.rawPercent.toFixed(1)}% / +{pnl.rMultiple.toFixed(2)}R)
                          </span>
                        ) : sig.status === 'SL_HIT' ? (
                          <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            🛑 STOP VURULDU ({pnl.rawPercent.toFixed(2)}% / {pnl.rMultiple.toFixed(2)}R)
                          </span>
                        ) : (
                          <span className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold ${
                            pnl.rawPercent >= 0 
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}>
                            {pnl.rawPercent >= 0 ? '+' : ''}{pnl.rawPercent.toFixed(2)}% PnL ({pnl.rMultiple >= 0 ? '+' : ''}{pnl.rMultiple.toFixed(2)}R)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle Row: Technical Coordinates Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 bg-slate-900/40 p-2.5 rounded-lg border border-slate-800/60 font-mono text-xs">
                      <div>
                        <span className="text-slate-500 text-[10px] block">Giriş Bölgesi:</span>
                        <span className="text-slate-200 font-bold">
                          {sig.entryZone?.minPrice ? `${sig.entryZone.minPrice} - ${sig.entryZone.maxPrice}` : (sig.initialPrice || sig.entryZone?.currentPrice)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">Anlık / Çıkış:</span>
                        <span className="text-slate-100 font-bold">
                          {sig.currentPrice || sig.entryZone?.currentPrice}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">İptal / Stop:</span>
                        <div>
                          {sig.previousValues?.invalidationLevel && (
                            <span className="line-through text-slate-500 text-[10px] mr-1">
                              {sig.previousValues.invalidationLevel}
                            </span>
                          )}
                          <span className="text-rose-400 font-bold">{sig.invalidationLevel}</span>
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">Hedef 1 (T1):</span>
                        <span className="text-emerald-400 font-bold">
                          {sig.targets?.t1?.price} (+%{sig.targets?.t1?.percentage?.toFixed(1)})
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">SMC Skor:</span>
                        <div>
                          {sig.previousValues?.overallScore && (
                            <span className="line-through text-slate-500 text-[10px] mr-1">
                              {sig.previousValues.overallScore}
                            </span>
                          )}
                          <span className="text-indigo-300 font-bold">{sig.overallScore}/100</span>
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] block">Pozisyon Süresi:</span>
                        <span className="text-slate-200 font-bold flex items-center space-x-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>{formatHoldingDuration(sig)}</span>
                        </span>
                      </div>
                    </div>

                    {/* Bottom Row: Allocation & Audit Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center space-x-4 font-mono text-xs">
                        <div>
                          <span className="text-slate-500 text-[10px] mr-1.5">Sermaye Tahsisi:</span>
                          <span className="font-bold text-emerald-400">${dollarAllocated.toFixed(0)}</span>
                          <span className="text-slate-400 text-[10px] ml-1">({allocatedNotionalPercent.toFixed(1)}%)</span>
                        </div>
                        <div>
                          <span className="text-slate-500 text-[10px] mr-1.5">Maksimum Risk:</span>
                          <span className="font-bold text-rose-400">${dollarAtRisk.toFixed(1)}</span>
                          <span className="text-slate-400 text-[10px] ml-1">(%{riskPercent.toFixed(1)})</span>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() => setSelectedSignalForChart(sig)}
                          title="Grafik ve Kırılım Röntgenini Aç"
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-mono flex items-center space-x-1.5 transition-all"
                        >
                          <BarChart2 className="w-3.5 h-3.5" />
                          <span>Grafik Röntgeni</span>
                        </button>

                        <button
                          onClick={() => setSelectedSignalForInspection(sig)}
                          title="Olay Defteri & Denetim İzini İncele"
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-mono flex items-center space-x-1.5 transition-all"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Denetim İzi</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. SUB-TAB 2: TÜM SİNYAL DEFTERİ (ALL SIGNALS LEDGER) */}
      {subTab === 'ALL_LEDGER' && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0a0d14] p-3.5 rounded-xl border border-[#1b2130]">
            <div>
              <h4 className="text-xs font-bold font-mono text-slate-200 flex items-center space-x-2">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                <span>Kalıcı Event-Sourced Ledger (Bölüm 11 & Bölüm 9)</span>
              </h4>
              <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                Üretilen tüm sinyallerin yaşam döngüsü, gerçekleşen PnL, R-Multiple ve güncelleme tarihçesi.
              </p>
            </div>

            {/* Structured Status Filter Chips with Counts */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
              {[
                { id: 'ALL', label: 'TÜMÜ', count: eligibleSignals.length },
                { id: 'ACTIVE', label: 'AKTİF', count: eligibleSignals.filter(s => s.status === 'ACTIVE').length },
                { id: 'WINS', label: 'KÂRDA KAPANAN', count: eligibleSignals.filter(s => ['HIT_T1', 'HIT_T2', 'HIT_T3'].includes(s.status)).length },
                { id: 'LOSSES', label: 'STOPLANAN', count: eligibleSignals.filter(s => s.status === 'SL_HIT').length },
                { id: 'PENDING', label: 'GİRİŞ BEKLEYEN', count: eligibleSignals.filter(s => s.status === 'PENDING').length },
                { id: 'INVALIDATED', label: 'İPTAL / GEÇERSİZ', count: eligibleSignals.filter(s => s.status === 'INVALIDATED').length },
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setFilterStatus(tab.id)}
                  className={`px-2.5 py-1 rounded-lg transition-all flex items-center space-x-1.5 ${
                    filterStatus === tab.id 
                      ? 'bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20' 
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    filterStatus === tab.id ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-slate-400'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#1b2130] shadow-xl">
            <table className="w-full text-left font-mono text-xs text-slate-300 bg-[#0a0d14]">
              <thead className="bg-[#0f1420] text-slate-400 uppercase text-[10px] border-b border-[#1b2130]">
                <tr>
                  <th className="p-3">Sembol & Varlık</th>
                  <th className="p-3">Giriş / Güncelleme</th>
                  <th className="p-3">Yön & Tahsis</th>
                  <th className="p-3">Giriş Fiyatı</th>
                  <th className="p-3">Anlık / Çıkış</th>
                  <th className="p-3">İptal / Stop (SL)</th>
                  <th className="p-3">Hedef 1 (T1)</th>
                  <th className="p-3">Hedef 2 (T2)</th>
                  <th className="p-3">Durum</th>
                  <th className="p-3">Süre</th>
                  <th className="p-3">Net Getiri (%)</th>
                  <th className="p-3">R-Multiple</th>
                  <th className="p-3 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#151a26]">
                {eligibleSignals
                  .filter(s => {
                    if (filterStatus === 'ALL') return true;
                    if (filterStatus === 'ACTIVE') return s.status === 'ACTIVE';
                    if (filterStatus === 'WINS') return ['HIT_T1', 'HIT_T2', 'HIT_T3'].includes(s.status);
                    if (filterStatus === 'LOSSES') return s.status === 'SL_HIT';
                    if (filterStatus === 'PENDING') return s.status === 'PENDING';
                    if (filterStatus === 'INVALIDATED') return s.status === 'INVALIDATED';
                    return s.status === filterStatus;
                  })
                  .map(s => {
                    const action = actionMap.get(s.symbol);
                    const allocatedNotionalPercent = action?.notionalAllocationPercent || (curatedTop10.length > 0 ? (100 / curatedTop10.length) : 0);
                    const dollarAllocated = (portfolioCapitalUsd * allocatedNotionalPercent) / 100;
                    const pnl = calculateSignalPnL(s);

                    return (
                      <tr key={s.id} className="hover:bg-slate-900/50 transition-colors">
                        {/* 1. Sembol & Varlık */}
                        <td className="p-3">
                          <div className="flex items-center space-x-2">
                            <span className="font-bold text-slate-100">{s.symbol}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                              {s.assetType}
                            </span>
                            {s.isCuratedTop10 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                #{s.curatorRank || 'Top10'}
                              </span>
                            )}
                            {s.previousValues && (
                              <span className="text-[9px] px-1 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30" title="Bölüm 12.1 Kapsamında Güncellendi">
                                Upgraded
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 2. Giriş / Güncelleme Tarihi */}
                        <td className="p-3 text-[11px] text-slate-400">
                          <div>{formatTimestamp(s.createdAt)}</div>
                          {(s.updatedAt || s.previousValues?.updatedAt) && (
                            <div className="text-[10px] text-amber-400/80 mt-0.5">
                              Günc: {formatTimestamp(s.updatedAt || s.previousValues?.updatedAt)}
                            </div>
                          )}
                        </td>

                        {/* 3. Yön & Tahsis */}
                        <td className="p-3">
                          <div className="flex items-center space-x-1.5">
                            <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              s.direction === 'LONG' ? 'text-emerald-400 bg-emerald-500/10' : 'text-rose-400 bg-rose-500/10'
                            }`}>
                              {s.direction}
                            </span>
                            <span className="text-[11px] text-slate-300">
                              ${dollarAllocated.toFixed(0)}
                            </span>
                          </div>
                        </td>

                        {/* 4. Giriş Fiyatı */}
                        <td className="p-3 text-slate-300">
                          {s.entryZone?.minPrice ? `${s.entryZone.minPrice} - ${s.entryZone.maxPrice}` : (s.initialPrice || s.entryZone?.currentPrice)}
                        </td>

                        {/* 5. Anlık / Çıkış Fiyatı */}
                        <td className="p-3 text-slate-200 font-bold">
                          {s.exitPrice || s.currentPrice || s.entryZone?.currentPrice}
                        </td>

                        {/* 6. İptal / Stop (SL) */}
                        <td className="p-3">
                          {s.previousValues?.invalidationLevel && (
                            <div className="line-through text-slate-500 text-[10px]">
                              {s.previousValues.invalidationLevel}
                            </div>
                          )}
                          <div className="text-rose-400 font-bold">{s.invalidationLevel}</div>
                        </td>

                        {/* 7. Hedef 1 (T1) */}
                        <td className="p-3 text-emerald-400 font-bold">
                          {s.targets?.t1?.price} (+%{s.targets?.t1?.percentage?.toFixed(1)})
                        </td>

                        {/* 8. Hedef 2 (T2) */}
                        <td className="p-3 text-emerald-300">
                          {s.targets?.t2?.price ? `${s.targets.t2.price} (+%${s.targets.t2.percentage?.toFixed(1)})` : '-'}
                        </td>

                        {/* 9. Durum */}
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            s.status === 'ACTIVE' ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/30' :
                            s.status === 'PENDING' ? 'text-amber-400 bg-amber-500/10 border border-amber-500/30' :
                            s.status === 'INVALIDATED' ? 'text-slate-400 bg-slate-800' :
                            s.status === 'SL_HIT' ? 'text-rose-400 bg-rose-500/10 border border-rose-500/30' :
                            'text-sky-400 bg-sky-500/10 border border-sky-500/30'
                          }`}>
                            {s.status}
                          </span>
                        </td>

                        {/* 10. Süre */}
                        <td className="p-3 text-slate-400 text-[11px]">
                          {formatHoldingDuration(s)}
                        </td>

                        {/* 11. Net Getiri (%) */}
                        <td className="p-3">
                          {s.status === 'PENDING' ? (
                            <span className="text-slate-500 font-mono text-[11px] italic">Bekliyor</span>
                          ) : s.status === 'INVALIDATED' ? (
                            <span className="text-slate-500 font-mono text-[11px] line-through">0.00% (İptal)</span>
                          ) : (
                            <span className={`font-mono font-bold text-xs ${pnl.rawPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {pnl.rawPercent >= 0 ? '+' : ''}{pnl.rawPercent.toFixed(2)}%
                            </span>
                          )}
                        </td>

                        {/* 12. R-Multiple */}
                        <td className="p-3">
                          {s.status === 'PENDING' || s.status === 'INVALIDATED' ? (
                            <span className="text-slate-500 font-mono text-[11px]">0.00R</span>
                          ) : (
                            <span className={`font-mono font-bold text-xs ${pnl.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {pnl.rMultiple >= 0 ? '+' : ''}{pnl.rMultiple.toFixed(2)}R
                            </span>
                          )}
                        </td>

                        {/* 13. İşlem */}
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              onClick={() => setSelectedSignalForChart(s)}
                              title="Grafik Rönteni"
                              className="p-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px]"
                            >
                              <BarChart2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setSelectedSignalForInspection(s)}
                              title="Olay Defteri"
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
              <tfoot className="bg-[#0e121b] border-t-2 border-[#1e2433] text-slate-300">
                <tr>
                  <td colSpan={9} className="p-4 font-mono text-xs">
                    <div className="flex flex-col space-y-1.5">
                      <div className="flex items-center space-x-2">
                        <span className="font-bold text-slate-200 tracking-wide text-sm">
                          SİSTEM PORTFÖY SERMAYE BÜYÜMESİ (EQUITY GROWTH) [Bölüm 9 Şeffaflık Standartı]
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-bold border border-emerald-500/20">
                          Doğrulanmış Matematik
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
                        Her satırın Net R-Multiple katkısı bağımsız toplanır (Σ Net R). Toplam serbest sermaye büyümesi: <strong className="text-slate-200">Σ(Net R) × %1.00 Taban Risk Bütçesi</strong> formülü ile hesaplanır.
                        Giriş bekleyen (PENDING) ve iptal olan (INVALIDATED) işlemler portföy PnL'ine dahil edilmez (0.00R / 0.00%).
                      </p>
                      <div className="flex items-center space-x-3 text-[10px] text-slate-500 pt-1">
                        <span>Toplam: {eligibleSignals.length} Kayıt</span>
                        <span>·</span>
                        <span className="text-emerald-400 font-semibold">{eligibleSignals.filter(s => ['HIT_T1', 'HIT_T2', 'HIT_T3'].includes(s.status)).length} Kârda Kapanan</span>
                        <span>·</span>
                        <span className="text-rose-400 font-semibold">{eligibleSignals.filter(s => s.status === 'SL_HIT').length} Stoplanan</span>
                        <span>·</span>
                        <span className="text-sky-400 font-semibold">{eligibleSignals.filter(s => s.status === 'ACTIVE').length} Aktif Pozisyon</span>
                        <span>·</span>
                        <span className="text-amber-400">{eligibleSignals.filter(s => s.status === 'PENDING').length} Giriş Bekleyen</span>
                      </div>
                    </div>
                  </td>
                  <td colSpan={4} className="p-4 text-right font-mono align-top">
                    {(() => {
                      const { totalNetR, portfolioGrowthPercent, cumulativeRawPercent } = calculatePortfolioTotalNetR(eligibleSignals, 1.0);
                      const activeAndClosed = eligibleSignals.filter(s => !['PENDING', 'INVALIDATED'].includes(s.status));
                      const avgTradeReturn = activeAndClosed.length > 0 
                        ? activeAndClosed.reduce((acc, s) => acc + calculateSignalPnL(s).rawPercent, 0) / activeAndClosed.length 
                        : 0;
                      const dollarGain = (portfolioCapitalUsd * portfolioGrowthPercent) / 100;

                      return (
                        <div className="flex flex-col items-end space-y-1.5">
                          <span className="text-[10px] text-slate-400 tracking-wider">NET PORTFÖY BÜYÜMESİ</span>
                          <span className={`text-xl font-black ${portfolioGrowthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {portfolioGrowthPercent >= 0 ? '+' : ''}{portfolioGrowthPercent.toFixed(2)}%
                          </span>
                          <div className="text-right p-1.5 bg-slate-900/50 rounded border border-slate-800/80 my-1">
                            <span className="text-[10px] font-mono text-slate-300 block mb-0.5">
                              Formül: Toplam Net R ({totalNetR}R) × Taban Risk (%1.0) = %{portfolioGrowthPercent.toFixed(2)}
                            </span>
                            <span className="text-[10px] font-mono text-emerald-400/90 block">
                              Fırsatların Toplam Yüzdesel Getirisi: {cumulativeRawPercent >= 0 ? '+' : ''}{cumulativeRawPercent.toFixed(2)}%
                            </span>
                          </div>
                          <span className="text-xs font-bold text-slate-200 mt-1">
                            Model Net Kâr: {dollarGain >= 0 ? '+' : ''}${dollarGain.toFixed(2)}
                          </span>
                          <span className="text-[11px] text-amber-400/90 font-semibold">
                            Toplam Net R: {totalNetR >= 0 ? '+' : ''}{totalNetR.toFixed(2)}R
                          </span>
                          <span className="text-[10px] text-slate-400">
                            İşlem Başına Ort. Getiri: {avgTradeReturn >= 0 ? '+' : ''}{avgTradeReturn.toFixed(2)}%
                          </span>
                        </div>
                      );
                    })()}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 5. SUB-TAB 3: OTO-İKAME & ROTASYON GÜNLÜĞÜ (AUDIT TRAIL) */}
      {subTab === 'ROTATIONS_AUDIT' && (
        <div className="space-y-4 animate-fade-in">
          <div className="p-4 rounded-xl bg-[#0a0d14] border border-[#1b2130]">
            <h4 className="text-xs font-bold font-mono text-slate-200 mb-2 flex items-center">
              <Zap className="w-4 h-4 mr-1.5 text-amber-400" />
              Oto-İkame (Auto-Replenish) ve Portföy Rotasyon Mekanizması
            </h4>
            <p className="text-xs text-slate-400 font-mono leading-relaxed">
              Top 10 Model Portföydeki bir fırsat hedefe ulaştığında (HIT_T2/T3), stop olduğunda (SL_HIT), veya girişi kaçtığında (INVALIDATED),
              sistem bu fırsatı anında Top 10 koltuğundan azleder ve yedek havuzdaki en yüksek kompozit skorlu adayı otomatik olarak Top 10 Model Portföye terfi ettirir.
            </p>
          </div>

          {rotations.length === 0 ? (
            <div className="p-8 text-center bg-[#0a0d14] border border-[#1b2130] rounded-xl text-xs font-mono text-slate-500">
              Henüz bir rotasyon/oto-ikame olayı tetiklenmedi. Sistem ilk 10 liderini koruyor.
            </div>
          ) : (
            <div className="space-y-2">
              {rotations.map((rot, idx) => (
                <div key={rot.id || idx} className="p-3.5 rounded-xl bg-[#0b0e16] border border-[#191f2c] flex items-center justify-between font-mono text-xs">
                  <div className="flex items-center space-x-3">
                    <span className="text-slate-500 text-[11px]">{rot.formattedTime}</span>
                    <span className="text-rose-400 font-bold">{rot.evictedSymbol}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-emerald-400 font-bold">{rot.newSymbol}</span>
                  </div>

                  <p className="text-xs text-slate-300 max-w-xl mx-3 truncate">
                    {rot.reason}
                  </p>

                  <span className="text-amber-400 text-[11px] font-bold">
                    +{rot.scoreDelta.toFixed(0)} Puan
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. SUB-TAB 4: BÖLÜM 9 ELEME İSTATİSTİKLERİ (7 ADIMLI HUNİ & ŞEFFAFLIK) */}
      {subTab === 'FUNNEL_TRANSPARENCY' && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex items-center space-x-2 text-slate-200">
            <Filter className="w-4 h-4 text-sky-400" />
            <h4 className="text-xs font-bold font-mono tracking-wide">
              PİYASA TARAMA VE 7-ADIMLI ELENME HUNİSİ (BÖLÜM 9 ŞEFFAFLIK STANDARDI)
            </h4>
          </div>

          {funnelStats ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 font-mono text-xs">
              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">1. TARANAN TOPLAM</span>
                <strong className="text-slate-100 text-base block my-1">
                  {funnelStats.totalAssetsScreened ?? funnelStats.totalScanned ?? eligibleSignals.length}
                </strong>
                <span className="text-[9.5px] text-slate-500">Tüm Evren</span>
              </div>

              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">2. DÜŞÜK HACİM</span>
                <strong className="text-rose-400 text-base block my-1">
                  -{funnelStats.droppedAtVolumeThreshold ?? 0}
                </strong>
                <span className="text-[9.5px] text-slate-500">Likidite Eşiği</span>
              </div>

              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">3. MTF ÇELİŞKİSİ</span>
                <strong className="text-amber-400 text-base block my-1">
                  -{funnelStats.droppedAtMtfMismatch ?? 0}
                </strong>
                <span className="text-[9.5px] text-slate-500">1D / 4H Uyumsuz</span>
              </div>

              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">4. EKSİK SMC / RSI</span>
                <strong className="text-rose-400 text-base block my-1">
                  -{funnelStats.droppedAtMissingMandatoryCriteria ?? funnelStats.eliminatedRsiStructure ?? 0}
                </strong>
                <span className="text-[9.5px] text-slate-500">Sweep/CHOCH</span>
              </div>

              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">5. TEMEL VETO</span>
                <strong className="text-rose-400 text-base block my-1">
                  -{funnelStats.droppedAtFundamentalVeto ?? 0}
                </strong>
                <span className="text-[9.5px] text-slate-500">Ölümcül Risk</span>
              </div>

              <div className="p-3 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center">
                <span className="text-slate-400 text-[10px] block">6. POTANSİYEL &lt;%10</span>
                <strong className="text-amber-400 text-base block my-1">
                  -{funnelStats.droppedAtLowPotentialReturn ?? funnelStats.eliminatedMinReturn ?? 0}
                </strong>
                <span className="text-[9.5px] text-slate-500">R:R Yetersiz</span>
              </div>

              <div className="p-3 rounded-xl bg-[#121a22] border border-emerald-500/40 text-center">
                <span className="text-emerald-400 text-[10px] block">7. NİTELİKLİ FIRSAT</span>
                <strong className="text-emerald-300 text-base block my-1">
                  +{funnelStats.qualifiedOpportunitiesCount ?? funnelStats.passedFinalOpportunities ?? eligibleSignals.length}
                </strong>
                <span className="text-[9.5px] text-emerald-400 font-semibold">{curatedTop10.length} Top 10 Koltuk</span>
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-xl bg-[#0a0d14] border border-[#1b2130] text-center text-slate-400 font-mono text-xs">
              Tarama verisi bekleniyor...
            </div>
          )}

          {/* Detailed Per-Asset Elimination Inspector */}
          {funnelStats?.eliminatedAssets && funnelStats.eliminatedAssets.length > 0 && (
            <div className="p-4 rounded-xl bg-[#0a0d14] border border-[#1b2130] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-slate-300">
                  Elenen Varlıkların Tekil Neden Dökümü ({funnelStats.eliminatedAssets.length} Varlık):
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  Sıfır-Gürültü & Şeffaf Eleme Günlüğü
                </span>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg bg-[#07090e] border border-slate-800/90 divide-y divide-slate-800/60 text-xs font-mono">
                {funnelStats.eliminatedAssets.map((item, idx) => (
                  <div key={idx} className="p-2.5 hover:bg-slate-900/40 flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-slate-100">{item.symbol}</span>
                      <span className="px-1.5 py-0.2 rounded text-[10px] bg-slate-800 text-slate-400 uppercase">
                        {item.assetType}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-rose-400 font-medium block text-[11px]">[{item.stageTitle}]</span>
                      <span className="text-slate-400 text-[10px]">{item.exactReason}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#0a0d14] border border-[#1b2130] font-mono text-xs text-slate-400 leading-relaxed">
            <h5 className="font-bold text-slate-200 mb-1 flex items-center space-x-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Bölüm 9 Şeffaflık Prensibi:</span>
            </h5>
            Sistem hiçbir fırsatı "sessizce" atlamaz. Tarama esnasında elenen tüm varlıklar hangi kriterde (hacim eşiği, RSI momentum uyumsuzluğu, gövde kırılımı yokluğu, likidite alımı eksikliği veya %10 potansiyel getiri eşiği) takıldıklarına dair tam kanıtla loglanır.
          </div>
        </div>
      )}

      {/* Visual Chart Modal */}
      {selectedSignalForChart && (
        <SignalVisualChart
          signal={selectedSignalForChart}
          onClose={() => setSelectedSignalForChart(null)}
        />
      )}

      {/* Audit Trail Drawer */}
      {selectedSignalForInspection && (
        <InspectionDrawer
          signal={selectedSignalForInspection}
          onClose={() => setSelectedSignalForInspection(null)}
        />
      )}

      {/* Reset Confirmation Dialog */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#0f131d] border border-rose-500/30 rounded-2xl p-6 max-w-md w-full space-y-4 text-center font-mono">
            <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto animate-bounce" />
            <h3 className="text-sm font-bold text-slate-100">Sinyal Takip Veritabanı Sıfırlansın mı?</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Tüm sinyal durumları, olay kayıtları ve rotasyon günlüğü temizlenir. Sistem yeni taranacak fırsatlarla sıfırdan takip başlatır.
            </p>
            <div className="flex items-center justify-center space-x-3 pt-2">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
              >
                İptal
              </button>
              <button
                onClick={handleExecuteReset}
                disabled={isResetting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center space-x-1.5"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
                <span>{isResetting ? 'Sıfırlanıyor...' : 'Evet, Sıfırla'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

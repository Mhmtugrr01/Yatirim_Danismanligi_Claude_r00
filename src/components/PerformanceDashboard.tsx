import React, { useState, useEffect } from 'react';
import { 
  BarChart3, 
  ShieldCheck, 
  TrendingUp, 
  TrendingDown, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Filter, 
  AlertTriangle,
  Layers,
  ArrowRight,
  RefreshCw,
  Sparkles,
  Trophy,
  Radio,
  Timer,
  Play,
  Settings,
  Trash2,
  RotateCcw,
  Eye,
  BarChart2
} from 'lucide-react';
import { TrackedPerformance, SignalOpportunity, FunnelStatistics, SchedulerStatus } from '../types';
import { InspectionDrawer } from './InspectionDrawer';
import { SignalVisualChart } from './SignalVisualChart';
import { calculateSignalPnL, calculatePortfolioTotalNetR } from '../utils/pnl-calculator';

interface PerformanceDashboardProps {
  performance: TrackedPerformance | null;
  signals: SignalOpportunity[];
  funnelStats: FunnelStatistics | null;
  onRefreshTracker?: () => Promise<void>;
  onResetSignals?: () => Promise<void>;
}

export const PerformanceDashboard: React.FC<PerformanceDashboardProps> = ({
  performance,
  signals,
  funnelStats,
  onRefreshTracker,
  onResetSignals
}) => {
  const [filterAssetType, setFilterAssetType] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [dashboardView, setDashboardView] = useState<'CURATED_TOP10' | 'ALL_ARCHIVE'>('CURATED_TOP10');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatus | null>(null);
  const [isUpdatingScheduler, setIsUpdatingScheduler] = useState<boolean>(false);

  const [rotations, setRotations] = useState<any[]>([]);
  const [selectedSignalForInspection, setSelectedSignalForInspection] = useState<SignalOpportunity | null>(null);
  const [selectedSignalForChart, setSelectedSignalForChart] = useState<SignalOpportunity | null>(null);

  // Fetch scheduler status & rotations on mount and interval
  const fetchSchedulerStatus = async () => {
    try {
      const res = await fetch('/api/scheduler/status');
      if (res.ok) {
        const data = await res.json();
        setSchedulerStatus(data);
      }
      const rotRes = await fetch('/api/signals/rotations');
      if (rotRes.ok) {
        const rotData = await rotRes.json();
        if (rotData.rotations) {
          setRotations(rotData.rotations);
        }
      }
    } catch {
      // Ignore network errors in preview
    }
  };

  useEffect(() => {
    fetchSchedulerStatus();
    const interval = setInterval(fetchSchedulerStatus, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleUpdateInterval = async (intervalMinutes: number) => {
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

  const handleRefresh = async () => {
    if (!onRefreshTracker || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshTracker();
      await fetchSchedulerStatus();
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
    } finally {
      setIsResetting(false);
    }
  };

  if (!performance) {
    return (
      <div className="p-8 text-center bg-[#0c0e14] border border-slate-800 rounded-xl text-slate-500 text-xs">
        Performans verileri yükleniyor...
      </div>
    );
  }

  // Bölüm 5.1 & Madde 4: Potansiyel getirisi %10'un altında olan hiçbir fırsat listelenmez
  const baseFilteredSignals = signals.filter((s) => {
    if (filterAssetType !== 'ALL' && s.assetType !== filterAssetType) return false;
    
    const t1 = s.targets?.t1?.percentage || 0;
    const t2 = s.targets?.t2?.percentage || 0;
    const t3 = s.targets?.t3?.percentage || 0;
    return Math.max(t1, t2, t3) >= 10.0;
  });

  // Seçkin Model Portföy (Top 10 Lider): Yalnızca isCuratedTop10: true olan ve aktif/canlı liderler
  const curatedTop10Signals = baseFilteredSignals
    .filter((s) => s.isCuratedTop10 === true && (filterStatus === 'ALL' || s.status === filterStatus))
    .sort((a, b) => {
      const activeA = ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(a.status) ? 1 : 0;
      const activeB = ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(b.status) ? 1 : 0;
      if (activeA !== activeB) return activeB - activeA;
      return (b.overallScore || 0) - (a.overallScore || 0);
    })
    .slice(0, 10);

  // Tüm Tarama & Geçmiş İşlem Arşivi
  const archiveSignals = baseFilteredSignals.filter((s) => {
    if (filterStatus !== 'ALL' && s.status !== filterStatus) return false;
    return true;
  });

  const displayedSignals = dashboardView === 'CURATED_TOP10' ? curatedTop10Signals : archiveSignals;

  const getStatusBadge = (status: SignalOpportunity['status']) => {
    switch (status) {
      case 'HIT_T1':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-semibold">T1 VURULDU</span>;
      case 'HIT_T2':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/30 text-emerald-300 border border-emerald-500/50 font-mono font-bold">T2 VURULDU (A+)</span>;
      case 'HIT_T3':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/30 text-amber-300 border border-amber-500/50 font-mono font-bold">T3 MAKSİMUM</span>;
      case 'ACTIVE':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono animate-pulse font-semibold">AÇIK CANLI</span>;
      case 'PENDING':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono font-semibold">GİRİŞ BEKLİYOR</span>;
      case 'SL_HIT':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 font-mono font-semibold">STOP-LOSS (-1R)</span>;
      case 'INVALIDATED':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">FIRSAT KAÇTI / İPTAL</span>;
      case 'ROTATED_OUT':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800/80 text-amber-300 border border-amber-500/40 font-mono font-semibold">ROTASYONLA ÇIKARILDI</span>;
      case 'CLOSED_BY_REVERSAL':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-rose-950/60 text-rose-300 border border-rose-500/40 font-mono font-semibold">TERS YÖN İNFAZ</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400 font-mono">KAPALI</span>;
    }
  };

  const formatCountdown = (nextRun: number | null) => {
    if (!nextRun) return 'Devre Dışı';
    const diff = Math.max(0, nextRun - Date.now());
    const mins = Math.floor(diff / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    return `${mins}dk ${secs}sn sonra`;
  };

  return (
    <div className="space-y-6">
      {/* 7/24 Live Engine & Transparency Status Header */}
      <div className="bg-[#0e111a] border border-[#1e2434] rounded-2xl p-6 shadow-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
              <BarChart3 className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-bold text-slate-100 font-mono tracking-wide">
                  DOĞRULANMIŞ SİNYAL TAKİP & 7/24 CANLI MOTOR (BÖLÜM 9)
                </h3>
                <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10.5px] font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  <span>7/24 Canlı İzleme</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Hiçbir veri silinmez; yeni taramalarda mevcut sinyallerin başlangıç fiyatı ve zamanı korunarak sadece yeni keşifler entegre edilir.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onRefreshTracker && (
              <button
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 text-xs font-mono transition-all disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Fiyatlar Kontrol Ediliyor...' : 'Canlı Fiyatları Kontrol Et'}</span>
              </button>
            )}

            <div className="flex items-center space-x-2 text-xs font-mono bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800 text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Kapanmış Örneklem: <strong className="text-slate-100">{performance.closedSignalsCount} Sinyal</strong></span>
            </div>
          </div>
        </div>

        {/* Scheduler Config & Interval Selector Bar */}
        {schedulerStatus && (
          <div className="pt-3 border-t border-[#1a202c] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center space-x-2 text-slate-300">
              <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span>Otomatik Tarama Sıklığı:</span>
              <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                <button
                  onClick={() => handleUpdateInterval(15)}
                  disabled={isUpdatingScheduler}
                  className={`px-2.5 py-1 rounded text-xs transition-colors ${schedulerStatus.intervalMinutes === 15 ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  15 Dk (Canlı)
                </button>
                <button
                  onClick={() => handleUpdateInterval(30)}
                  disabled={isUpdatingScheduler}
                  className={`px-2.5 py-1 rounded text-xs transition-colors ${schedulerStatus.intervalMinutes === 30 ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  30 Dk
                </button>
                <button
                  onClick={() => handleUpdateInterval(60)}
                  disabled={isUpdatingScheduler}
                  className={`px-2.5 py-1 rounded text-xs transition-colors ${schedulerStatus.intervalMinutes === 60 ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  1 Saat
                </button>
              </div>
            </div>

            <div className="flex items-center space-x-4 text-slate-400 text-[11px]">
              <span className="flex items-center space-x-1">
                <Timer className="w-3.5 h-3.5 text-sky-400" />
                <span>Sonraki Otomatik Tarama: <strong className="text-sky-300">{formatCountdown(schedulerStatus.nextRunTime)}</strong></span>
              </span>
              <span className="hidden md:inline text-slate-600">|</span>
              <span className="text-slate-400">
                Otonom Çalışma: <strong className="text-slate-200">{schedulerStatus.totalAutomatedRunsCount} Tur</strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Top Authentic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#0c0f16] border border-[#1c2230] flex flex-col justify-between">
          <span className="text-slate-400 text-xs font-mono block">GERÇEKLEŞEN WIN-RATE (KAZANMA ORANI)</span>
          <div className="flex items-baseline space-x-2 my-2">
            {performance.closedSignalsCount >= 30 ? (
              <>
                <span className="text-2xl font-bold font-mono text-emerald-400">%{performance.actualWinRatePercent}</span>
                <span className="text-xs text-slate-400 font-mono">({performance.winCount} Kazanç / {performance.lossCount} Stop)</span>
              </>
            ) : (
              <div className="flex flex-col">
                <span className="text-lg font-bold font-mono text-amber-400">
                  {performance.closedSignalsCount > 0 ? `%${performance.actualWinRatePercent}*` : 'Örneklem Toplanıyor'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  {performance.closedSignalsCount}/30 Kapanmış İşlem
                </span>
              </div>
            )}
          </div>
          <p className="text-[10.5px] text-slate-400 leading-tight border-t border-slate-800/80 pt-2">
            {performance.closedSignalsCount >= 30 
              ? 'T1 veya T2 seviyesine ulaşan sinyaller kazanç sayılır.' 
              : 'Bölüm 1 Kuralı: Yeterli istatistiksel örneklem (min 30 işlem) birikmeden kesin başarı oranı vaat edilmez.'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#0c0f16] border border-[#1c2230] flex flex-col justify-between">
          <span className="text-slate-400 text-xs font-mono block">PROFIT FACTOR (KÂR FAKTÖRÜ)</span>
          <div className="flex items-baseline space-x-2 my-2">
            <span className="text-2xl font-bold font-mono text-amber-400">{performance.profitFactor}x</span>
            <span className="text-xs text-slate-400 font-mono">(Brüt Kâr / Brüt Zarar)</span>
          </div>
          <p className="text-[10.5px] text-slate-400 leading-tight border-t border-slate-800/80 pt-2">
            Pozitif asimetrik getiri dağılımı.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#0c0f16] border border-[#1c2230] flex flex-col justify-between">
          <span className="text-slate-400 text-xs font-mono block">ORTALAMA RİSK/ÖDÜL ORANI</span>
          <div className="flex items-baseline space-x-2 my-2">
            <span className="text-2xl font-bold font-mono text-sky-400">1 : {performance.averageRiskReward}</span>
            <span className="text-xs text-slate-400 font-mono">(Hedef / SL)</span>
          </div>
          <p className="text-[10.5px] text-slate-400 leading-tight border-t border-slate-800/80 pt-2">
            Zorunlu min 1:1.5 R:R kuralı.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#0c0f16] border border-[#1c2230] flex flex-col justify-between">
          <span className="text-slate-400 text-xs font-mono block">ORTALAMA POZİSYON SÜRESİ</span>
          <div className="flex items-baseline space-x-2 my-2">
            <span className="text-2xl font-bold font-mono text-indigo-400">{performance.averageHoldDurationHours !== undefined ? `${performance.averageHoldDurationHours} Saat` : 'Hesaplanıyor'}</span>
            <span className="text-xs text-slate-400 font-mono">({performance.averageHoldDurationHours !== undefined ? Math.round(performance.averageHoldDurationHours / 24) + ' Gün' : ''})</span>
          </div>
          <p className="text-[10.5px] text-slate-400 leading-tight border-t border-slate-800/80 pt-2">
            Orta vadeli (Swing) işlem ufku.
          </p>
        </div>
      </div>

      {/* Asset Universe Funnel Breakdown (Section 9) */}
      {funnelStats && (
        <div className="p-5 rounded-2xl bg-[#0c0f17] border border-[#1b2230] shadow-md space-y-4">
          <div className="flex items-center space-x-2 text-slate-200">
            <Layers className="w-4 h-4 text-sky-400" />
            <h4 className="text-xs font-bold font-mono tracking-wide">
              PİYASA TARAMA VE ELENME HUNİSİ (TOPLAM {funnelStats.totalAssetsScreened} VARLIK)
            </h4>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 font-mono">
            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">1. TARANAN TOPLAM</span>
              <strong className="text-slate-200 text-lg block my-1">{funnelStats.totalAssetsScreened}</strong>
              <span className="text-[10px] text-slate-400">Tüm Evren</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">2. DÜŞÜK HACİM</span>
              <strong className="text-rose-400 text-lg block my-1">-{funnelStats.droppedAtVolumeThreshold}</strong>
              <span className="text-[10px] text-slate-400">Min $10M Altı</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">3. MTF ÇELİŞKİSİ</span>
              <strong className="text-amber-400 text-lg block my-1">-{funnelStats.droppedAtMtfMismatch}</strong>
              <span className="text-[10px] text-slate-400">1D / 4H Uyuşmazlığı</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">4. EKSİK SMC KRİTERİ</span>
              <strong className="text-rose-400 text-lg block my-1">-{funnelStats.droppedAtMissingMandatoryCriteria}</strong>
              <span className="text-[10px] text-slate-400">Sweep/CHOCH/FVG</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">5. TEMEL VETO</span>
              <strong className="text-rose-400 text-lg block my-1">-{funnelStats.droppedAtFundamentalVeto}</strong>
              <span className="text-[10px] text-slate-400">Haber / Bilanço Riski</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-center">
              <span className="text-slate-400 text-[10.5px] block">6. POTANSİYEL &lt;%10</span>
              <strong className="text-rose-400 text-lg block my-1">-{funnelStats.droppedAtLowPotentialReturn ?? "-"}</strong>
              <span className="text-[10px] text-slate-400">Risk/Ödül Yetersiz</span>
            </div>

            <div className="p-3 rounded-lg bg-[#141d24] border border-emerald-500/40 text-center">
              <span className="text-emerald-400 text-[10.5px] block">7. NİTELİKLİ SİNYAL</span>
              <strong className="text-emerald-300 text-lg block my-1">+{funnelStats.qualifiedOpportunitiesCount}</strong>
              <span className="text-[10px] text-emerald-400 font-semibold">{funnelStats.clusteredThemesCount} Tematik Küme</span>
            </div>
          </div>

          {/* Detailed Per-Asset Elimination Inspector */}
          {funnelStats.eliminatedAssets && funnelStats.eliminatedAssets.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-800/80">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-mono font-semibold text-slate-300">
                  Elenen Varlıkların Tekil Neden Dökümü ({funnelStats.eliminatedAssets.length} Varlık):
                </span>
                <span className="text-[10.5px] text-slate-400 font-mono">
                  Sıfır-Gürültü & Şeffaf Filtreleme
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
                      <span className="text-slate-400 text-[10.5px]">{item.exactReason}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Primary Curated Model Portfolio vs Full Archive Dual Tabs */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0e111a] border border-[#1e2434] p-2.5 rounded-2xl">
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setDashboardView('CURATED_TOP10')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                dashboardView === 'CURATED_TOP10'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-md shadow-amber-500/5'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
              }`}
            >
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Aktif Elit Portföy (Azami 10)</span>
              <span className="px-2 py-0.5 text-[10.5px] rounded-full bg-amber-400/20 text-amber-300 font-mono">
                {curatedTop10Signals.length}/10
              </span>
            </button>

            <button
              onClick={() => setDashboardView('ALL_ARCHIVE')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-mono font-bold transition-all ${
                dashboardView === 'ALL_ARCHIVE'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-md shadow-sky-500/5'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
              }`}
            >
              <Layers className="w-4 h-4 text-sky-400" />
              <span>Arşiv ve Radar Havuzu (Gözlem)</span>
              <span className="px-2 py-0.5 text-[10.5px] rounded-full bg-slate-800 text-slate-400 font-mono">
                {archiveSignals.length}
              </span>
            </button>
          </div>

          <div className="text-right px-2">
            <span className="text-[11px] font-mono text-slate-400">
              {dashboardView === 'CURATED_TOP10' ? (
                <span className="text-amber-300/90 font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Dinamik Küratör Onaylı Global 10 Asimetrik Lider
                </span>
              ) : (
                <span className="text-slate-400">
                  Tarihsel Değiştirilemez Olay Zinciri & Radar Havuzu
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Global Elit Portföy Kapasite Göstergesi (Görev 5.1) */}
        {dashboardView === 'CURATED_TOP10' && (
          <div className="px-4 py-2 rounded-xl bg-[#0a0c13] border border-[#1b212f] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
            <div className="flex items-center space-x-2">
              <span className={`w-2 h-2 rounded-full ${curatedTop10Signals.length >= 10 ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} />
              <span className="text-slate-300 font-bold">Global Elit Portföy Kapasite Durumu:</span>
              <span className="text-amber-400 font-bold">{curatedTop10Signals.length} / 10 Varlık</span>
            </div>
            {curatedTop10Signals.length >= 10 ? (
              <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                Portföy Kapasitesi: 10/10 (Dolu - Sadece Üstün Asimetrili Fırsatlar Rotasyonla Girebilir)
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Portföy Kapasitesi: {curatedTop10Signals.length}/10 ({10 - curatedTop10Signals.length} Açık Kontenjan Mevcut)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Signals History Table */}
      <div className="bg-[#0b0e15] border border-[#1b212f] rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-[#181d27] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold font-mono text-slate-100 flex items-center gap-2">
              {dashboardView === 'CURATED_TOP10' ? (
                <>
                  <span className="text-amber-400">AKTİF ELİT PORTFÖY (AZAMİ 10 VARLIK)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    {displayedSignals.length} / 10 Pozisyon
                  </span>
                </>
              ) : (
                <>
                  <span>ARŞİV VE RADAR HAVUZU (GÖZLEM)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300">
                    {displayedSignals.length} Kayıt
                  </span>
                </>
              )}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {dashboardView === 'CURATED_TOP10'
                ? 'Palantir kurumsal standartlarında en yüksek SMC ve asimetri skorlu, canlı takip edilen global 10 lider pozisyon. Rotasyon yalnızca Çift Eşikli Histerezis (+5.0 Skor, +0.5R) ile gerçekleşir.'
                : 'Sistemin geçmişte taradığı, kapattığı, rotasyonla düşürdüğü veya radar havuzunda gözlemlediği tüm varlıkların şeffaf denetim izi.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={filterAssetType}
              onChange={(e) => setFilterAssetType(e.target.value)}
              className="bg-[#131722] text-slate-300 border border-[#232838] px-3 py-1.5 rounded-lg text-xs font-mono outline-none"
            >
              <option value="ALL">Tüm Varlık Türleri</option>
              <option value="crypto">Kripto</option>
              <option value="us_stock">ABD Hisse</option>
              <option value="bist">BIST</option>
              <option value="commodity">Emtia</option>
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-[#131722] text-slate-300 border border-[#232838] px-3 py-1.5 rounded-lg text-xs font-mono outline-none"
            >
              <option value="ALL">Tüm Durumlar</option>
              <option value="ACTIVE">Aktif Pozisyonlar</option>
              <option value="PENDING">Giriş Bekleyenler</option>
              <option value="HIT_T1">Hit T1 (Kâr)</option>
              <option value="HIT_T2">Hit T2 (A+)</option>
              <option value="HIT_T3">Hit T3 (Maks)</option>
              <option value="SL_HIT">Stop-Loss (-1R)</option>
              <option value="INVALIDATED">Fırsat Kaçtı / İptal</option>
              <option value="CLOSED_BY_REVERSAL">Ters Yön İnfaz</option>
            </select>

            {onResetSignals && (
              <div className="relative">
                {showResetConfirm ? (
                  <div className="flex items-center space-x-1.5 bg-rose-950/80 border border-rose-700/60 px-2 py-1 rounded-lg">
                    <span className="text-[11px] text-rose-200 font-mono">Tüm veriler sıfırlansın mı?</span>
                    <button
                      onClick={handleExecuteReset}
                      disabled={isResetting}
                      className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-bold font-mono transition-colors disabled:opacity-50"
                    >
                      {isResetting ? 'Siliniyor...' : 'Evet, Sıfırla'}
                    </button>
                    <button
                      onClick={() => setShowResetConfirm(false)}
                      disabled={isResetting}
                      className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-mono transition-colors"
                    >
                      İptal
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowResetConfirm(true)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-[#171b26] hover:bg-rose-950/40 text-slate-400 hover:text-rose-300 border border-[#232838] hover:border-rose-900/60 rounded-lg text-xs font-mono transition-colors"
                    title="Geçmiş sinyal ve olay kayıtlarını temizleyip sıfırdan takip başlat"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400/80" />
                    <span>Verileri Sıfırla</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[#10131d] text-slate-400 border-b border-[#1a1f2c]">
              <tr>
                <th className="p-3.5">Varlık</th>
                <th className="p-3.5">Kayıt Tarihi</th>
                <th className="p-3.5">Yön</th>
                <th className="p-3.5">Giriş / Başlangıç</th>
                <th className="p-3.5">Anlık / Çıkış Fiyatı</th>
                <th className="p-3.5">Geçersizlik (SL)</th>
                <th className="p-3.5">T2 Hedefi</th>
                <th className="p-3.5">Durum</th>
                <th className="p-3.5">Aktif Süre</th>
                <th className="p-3.5">Gerçekleşen R:R</th>
                <th className="p-3.5 text-right">Net Getiri (%) / R</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#151924] text-slate-300">
              {displayedSignals.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-10 text-center text-slate-400 text-xs font-mono bg-[#0c0e14]/50">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <div className="w-9 h-9 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
                        <RotateCcw className="w-4 h-4 text-slate-400" />
                      </div>
                      <span className="text-slate-300 font-bold">Kayıtlı Sinyal Bulunmuyor</span>
                      <span className="text-slate-500 text-[11px] max-w-lg leading-relaxed">
                        {dashboardView === 'CURATED_TOP10'
                          ? 'Seçkin model portföyde şu an kriterleri tam sağlayan onaylı lider sinyal bulunmuyor veya tarama bekleniyor.'
                          : 'Tüm eski veriler sıfırlandı veya arama kriterine uygun geçmiş sinyal bulunmuyor.'}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                displayedSignals.map((sig) => {
                const entryInitialPrice = sig.initialPrice || (sig.entryZone ? sig.entryZone.currentPrice : 0);
                const liveCurrentPrice = sig.exitPrice || sig.currentPrice || (sig.entryZone ? sig.entryZone.currentPrice : entryInitialPrice);
                const formattedDate = sig.createdAtFormatted || new Date(sig.createdAt).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
                const durationStr = sig.elapsedActiveTimeStr || (sig.holdingDurationHours ? `${sig.holdingDurationHours}s` : 'Canlı');

                return (
                  <tr 
                    key={sig.id} 
                    onClick={() => setSelectedSignalForChart(sig)}
                    title="Grafik ve Kırılım Röntgenini Açmak İçin Satıra Tıklayın"
                    className="hover:bg-slate-900/80 cursor-pointer transition-colors group"
                  >
                    <td className="p-3.5">
                      <div className="flex items-center space-x-1.5">
                        <span className="font-bold text-slate-100 group-hover:text-amber-400 transition-colors">{sig.symbol}</span>
                        {sig.isSocialMediaEndorsed && (
                          <span title={`Süper Lig Analist Teyitli (${sig.endorsedByAnalyst})`}>
                            <Sparkles className="w-3 h-3 text-amber-400" />
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSignalForChart(sig);
                          }}
                          title="Grafik ve Kırılım Röntgeni"
                          className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[10px] font-mono flex items-center gap-1 transition-all"
                        >
                          <BarChart2 className="w-3 h-3 text-amber-400" />
                          <span>Grafik</span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSignalForInspection(sig);
                          }}
                          title="5-Katmanlı Ajan Denetimi"
                          className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-emerald-400 transition-colors ml-1 opacity-60 group-hover:opacity-100"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-[10.5px] text-slate-500 block">{sig.name}</span>
                    </td>
                    <td className="p-3.5 text-slate-400 whitespace-nowrap">
                      {formattedDate}
                    </td>
                    <td className="p-3.5">
                      <span className={`font-semibold ${sig.direction === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {sig.direction}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div>
                        <span className="font-bold text-slate-200">{entryInitialPrice}</span>
                        <span className="text-[10px] text-slate-500 block">FVG: {sig.entryZone?.min}-{sig.entryZone?.max}</span>
                      </div>
                    </td>
                    <td className="p-3.5">
                      <span className={`font-bold ${sig.status === 'ACTIVE' ? 'text-sky-300' : 'text-slate-200'}`}>
                        {liveCurrentPrice}
                      </span>
                    </td>
                    <td className="p-3.5 text-rose-400 font-semibold">{sig.invalidationLevel}</td>
                    <td className="p-3.5 text-emerald-400 font-semibold">{sig.targets?.t2?.price}</td>
                    <td className="p-3.5">{getStatusBadge(sig.status)}</td>
                    <td className="p-3.5 text-slate-400 whitespace-nowrap">
                      {durationStr}
                    </td>
                    <td className="p-3.5 font-bold">
                      {sig.realizedRR !== undefined ? (
                        <span className={sig.realizedRR > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {sig.realizedRR > 0 ? `+${sig.realizedRR}R` : `${sig.realizedRR}R`}
                        </span>
                      ) : (
                        <span className="text-slate-500">1:{sig.targets?.t2?.riskReward} (Bekleniyor)</span>
                      )}
                    </td>
                    <td className="p-3.5 text-right font-bold">
                      {(() => {
                        if (sig.status === 'PENDING') {
                          return (
                            <div className="flex flex-col items-end">
                              <span className="text-slate-500 font-normal">Giriş Bekliyor</span>
                              <span className="text-[10px] font-mono mt-0.5 px-1.5 py-0.5 rounded bg-[#151924] text-slate-500 border border-[#1a1f2c]">-</span>
                            </div>
                          );
                        }

                        if (sig.status === 'INVALIDATED') {
                          return (
                            <div className="flex flex-col items-end">
                              <span className="text-amber-400/90 font-medium">İptal / Girilmedi</span>
                              {sig.invalidationReason && (
                                <span className="text-[9.5px] text-amber-300/80 max-w-[140px] truncate" title={sig.invalidationReason}>
                                  {sig.invalidationReason}
                                </span>
                              )}
                              <span className="text-[10px] font-mono mt-0.5 px-1.5 py-0.5 rounded bg-[#151924] text-slate-500 border border-[#1a1f2c]">0.00% (0.00R)</span>
                            </div>
                          );
                        }

                        const pnl = calculateSignalPnL(sig);
                        
                        return (
                          <div className="flex flex-col items-end">
                            <span className={pnl.rawPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {pnl.rawPercent >= 0 ? '+' : ''}{pnl.rawPercent.toFixed(2)}%
                            </span>
                            <span className="text-[10px] font-mono mt-0.5 px-1.5 py-0.5 rounded bg-[#151924] text-slate-400 border border-[#1a1f2c]">
                              {pnl.rMultiple >= 0 ? '+' : ''}{pnl.rMultiple.toFixed(2)}R
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                );
              }))}
            </tbody>
            <tfoot className="bg-[#10131d] border-t border-[#1a1f2c] text-slate-300">
              <tr>
                <td colSpan={10} className="p-3.5 text-right font-bold tracking-wider text-slate-400">
                  {dashboardView === 'CURATED_TOP10' ? 'SEÇKİN MODEL PORTFÖY TOPLAM NET GETİRİ (%):' : 'SİSTEM TOPLAM NET GETİRİ (%) [Bölüm 9]:'}
                </td>
                <td className="p-3.5 text-right font-bold text-lg">
                  {(() => {
                    const { totalNetR, portfolioGrowthPercent, cumulativeRawPercent } = calculatePortfolioTotalNetR(displayedSignals, 1.0);
                    return (
                      <div className="flex flex-col items-end space-y-1">
                         <span className={`text-base font-black ${cumulativeRawPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                           {cumulativeRawPercent >= 0 ? '+' : ''}{cumulativeRawPercent.toFixed(2)}%
                         </span>
                         <div className="text-right p-1.5 bg-slate-900/50 rounded border border-slate-800/80 my-1">
                           <span className="text-[10px] font-mono text-slate-300 block mb-0.5">
                             Formül: Toplam Net R ({totalNetR}R) × Taban Risk (%1.0) = %{portfolioGrowthPercent.toFixed(2)}
                           </span>
                           <span className="text-[10px] font-mono text-emerald-400/90 block">
                             Portföy Etkisi (Sermaye Büyümesi): {portfolioGrowthPercent >= 0 ? '+' : ''}{portfolioGrowthPercent.toFixed(2)}%
                           </span>
                         </div>
                      </div>
                    );
                  })()}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Dinamik Küratör & Rotasyon Denetim Defteri (Global Azami 10 Kapasitesi & Çift Eşikli Histerezis) */}
      <div className="bg-[#0c0e15] border border-[#1d2230] rounded-xl p-5 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#1a1f2c]">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-400">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center space-x-2">
                <span>Dinamik Küratör & Rotasyon Denetim Defteri</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Global Azami 10 Standardı
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Global Azami 10 Portföy Kapasitesi (Tüm Varlıklar Tek Havuz), Çift Eşikli Histerezis (+5.0 Skor, +0.5R Asimetri) ve Kazanan Koruma Kalkanı (T1/T2 dokunulmazlığı) denetimleri.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 text-xs font-mono text-slate-400">
            <span className="px-2.5 py-1 rounded bg-[#131722] border border-[#232838] text-slate-300">
              Toplam Rotasyon Olayı: <strong className="text-amber-400">{rotations.length}</strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[#10131d] text-slate-400 border-b border-[#1a1f2c]">
              <tr>
                <th className="p-3">Zaman</th>
                <th className="p-3">Varlık Sınıfı</th>
                <th className="p-3">Elenen Varlık</th>
                <th className="p-3">Elenen Skor</th>
                <th className="p-3">Yeni Lider</th>
                <th className="p-3">Yeni Skor</th>
                <th className="p-3">Histerezis (Δ)</th>
                <th className="p-3">Rotasyon Gerekçesi / Koruma</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#151924] text-slate-300">
              {rotations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500 text-xs font-mono bg-[#0c0e14]/50">
                    Henüz bir sinyal rotasyonu gerçekleşmedi. Kapasite aşıldığında ve histerezis barajı (+5.0 Skor) geçildiğinde denetim izi burada listelenecektir.
                  </td>
                </tr>
              ) : (
                rotations.map((rot: any) => (
                  <tr key={rot.id} className="hover:bg-slate-900/50 transition-colors">
                    <td className="p-3 text-slate-400 whitespace-nowrap">
                      {new Date(rot.timestamp).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="p-3 font-semibold text-sky-400 uppercase">
                      {rot.assetClass}
                    </td>
                    <td className="p-3 text-rose-400 font-bold">
                      {rot.evictedSymbol}
                    </td>
                    <td className="p-3 text-slate-400">
                      {rot.evictedScore}
                    </td>
                    <td className="p-3 text-emerald-400 font-bold">
                      {rot.newSymbol}
                    </td>
                    <td className="p-3 text-slate-400">
                      {rot.newScore}
                    </td>
                    <td className="p-3 font-bold text-amber-400">
                      +{rot.scoreDelta.toFixed(1)}
                    </td>
                    <td className="p-3 text-slate-300">
                      <div className="flex items-center space-x-1.5">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-300 border border-slate-700">
                          {rot.reason}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5-Layer Inspection Drawer (Section 7) */}
      <InspectionDrawer 
        opportunity={selectedSignalForInspection} 
        isOpen={!!selectedSignalForInspection} 
        onClose={() => setSelectedSignalForInspection(null)} 
      />

      {/* Visual Chart & Ground Truth Modal */}
      {selectedSignalForChart && (
        <SignalVisualChart
          symbol={selectedSignalForChart.symbol}
          initialOpportunity={selectedSignalForChart}
          isOpen={!!selectedSignalForChart}
          onClose={() => setSelectedSignalForChart(null)}
        />
      )}
    </div>
  );
};

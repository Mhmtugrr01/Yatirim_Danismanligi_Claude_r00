import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  Layers, 
  Search, 
  BarChart3, 
  Radio, 
  Terminal, 
  RefreshCw, 
  Sparkles, 
  ShieldCheck, 
  Filter, 
  TrendingUp, 
  Lock,
  Compass
} from 'lucide-react';
import { Navbar } from './components/Navbar';
import { MacroRadar } from './components/MacroRadar';
import { OpportunityCard } from './components/OpportunityCard';
import { ClusterView } from './components/ClusterView';
import { OracleView } from './components/OracleView';
import { PerformanceDashboard } from './components/PerformanceDashboard';
import { SocialFeed } from './components/SocialFeed';
import { LiveTerminal } from './components/LiveTerminal';
import { TelegramModal } from './components/TelegramModal';
import { PortfolioAllocationView } from './components/PortfolioAllocationView';
import { UnifiedPortfolioView } from './components/UnifiedPortfolioView';
import { MarketRegimeBanner } from './components/MarketRegimeBanner';
import { BacktestPanel } from './components/BacktestPanel';
import { FactoryPanel } from './components/FactoryPanel';
import { 
  SignalOpportunity, 
  AssetCluster, 
  MacroSnapshot, 
  TrackedPerformance, 
  FunnelStatistics, 
  SocialIntelligenceItem, 
  ScanStreamEvent,
  CapitalAllocationReport,
  MarketRegimeClassification,
  AssetType,
  ScanProvenanceSummary
} from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<string>('cockpit');
  const [includeBist, setIncludeBist] = useState<boolean>(false);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [cockpitMode, setCockpitMode] = useState<'curated' | 'all_archive'>('curated');
  
  // Data states
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);
  const [opportunities, setOpportunities] = useState<SignalOpportunity[]>([]);
  const [allSignals, setAllSignals] = useState<SignalOpportunity[]>([]);
  const [clusters, setClusters] = useState<AssetCluster[]>([]);
  const [performance, setPerformance] = useState<TrackedPerformance | null>(null);
  const [funnelStats, setFunnelStats] = useState<FunnelStatistics | null>(null);
  const [allocationReport, setAllocationReport] = useState<CapitalAllocationReport | null>(null);
  const [analysts, setAnalysts] = useState<SocialIntelligenceItem[]>([]);
  const [terminalEvents, setTerminalEvents] = useState<ScanStreamEvent[]>([]);
  const [scanProvenance, setScanProvenance] = useState<ScanProvenanceSummary | null>(null);
  const [regimes, setRegimes] = useState<Record<AssetType, MarketRegimeClassification> | null>(null);
  const [isRefreshingRegime, setIsRefreshingRegime] = useState<boolean>(false);

  // Modals & Navigation helpers
  const [selectedOpportunityForTelegram, setSelectedOpportunityForTelegram] = useState<SignalOpportunity | null>(null);
  const [oracleSearchSymbol, setOracleSearchSymbol] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isRefreshingMacro, setIsRefreshingMacro] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleRefreshRegimes = async () => {
    setIsRefreshingRegime(true);
    try {
      const res = await fetch('/api/regime');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.regimes) {
          setRegimes(data.regimes);
          showToast('7 Kademeli Piyasa Rejimi (Faz 3) güncellendi.');
        }
      }
    } catch (err) {
      console.error('Regime refresh error:', err);
    } finally {
      setIsRefreshingRegime(false);
    }
  };

  // Dedicated Real-time Macro Refresh
  const handleRefreshMacro = async () => {
    setIsRefreshingMacro(true);
    try {
      const res = await fetch('/api/macro?forceRefresh=true');
      if (res.ok) {
        const freshMacro = await res.json();
        if (freshMacro && !freshMacro.error && freshMacro.dxy && freshMacro.usdtD) {
          setMacro(freshMacro);
          showToast('Makro piyasa verileri borsalardan canlı olarak güncellendi.');
        } else {
          showToast('Makro veri yüklenemedi.');
        }
      }
    } catch (err) {
      console.error('Macro refresh error:', err);
      showToast('Makro veri yenilenirken bağlantı hatası oluştu.');
    } finally {
      setIsRefreshingMacro(false);
    }
  };

  // Dedicated Real-time Signal Tracker Refresh
  const handleRefreshTracker = async () => {
    try {
      const res = await fetch('/api/signals/refresh-tracker', {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.performance) setPerformance(data.performance);
        if (data.signals) setAllSignals(data.signals);
        
        // Refresh active opportunities separately to maintain strict isolation
        fetch('/api/scan/latest')
          .then(r => r.json())
          .then(l => {
            if (l && l.opportunities) setOpportunities(l.opportunities);
            if (l && l.scanProvenance) setScanProvenance(l.scanProvenance);
          })
          .catch(() => {});
          
        showToast('Canlı sinyal fiyatları ve hedef seviyeleri kontrol edildi.');
      }
    } catch (err) {
      console.error('Signal tracker refresh error:', err);
      showToast('Sinyal kontrolü sırasında hata oluştu.');
    }
  };

  // Dedicated Reset Signals and Event Ledger
  const handleResetSignals = async () => {
    try {
      const res = await fetch('/api/signals/reset', {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.performance) setPerformance(data.performance);
        if (data.signals) setAllSignals(data.signals);
        if (data.funnel) setFunnelStats(data.funnel);
        setOpportunities([]);
        setClusters([]);
        setAllocationReport(null);
        setScanProvenance(null);
        showToast('Sinyal takip veritabanı sıfırlandı. Sıfırdan temiz takip başlatıldı.');
      }
    } catch (err) {
      console.error('Reset signals error:', err);
      showToast('Sıfırlama sırasında hata oluştu.');
    }
  };

  // Initial Data Fetch
  const fetchAllData = async () => {
    try {
      const [macroRes, latestRes, perfRes, socialRes, allSigsRes, regimeRes] = await Promise.all([
        fetch('/api/macro').then(r => r.json()).catch(() => null),
        fetch('/api/scan/latest').then(r => r.json()).catch(() => null),
        fetch('/api/signals/performance').then(r => r.json()).catch(() => null),
        fetch('/api/social').then(r => r.json()).catch(() => null),
        fetch('/api/signals').then(r => r.json()).catch(() => null),
        fetch('/api/regime').then(r => r.json()).catch(() => null)
      ]);

      if (macroRes && !macroRes.error && macroRes.dxy && macroRes.usdtD) setMacro(macroRes);
      if (latestRes) {
        setOpportunities(latestRes.opportunities || []);
        setClusters(latestRes.clusters || []);
        setFunnelStats(latestRes.funnelStats || null);
        setAllocationReport(latestRes.allocationReport || null);
        setScanProvenance(latestRes.scanProvenance || null);
      }
      if (perfRes) setPerformance(perfRes);
      if (socialRes) setAnalysts(socialRes.analysts || []);
      if (allSigsRes && allSigsRes.signals) setAllSignals(allSigsRes.signals);
      if (regimeRes && regimeRes.success && regimeRes.regimes) setRegimes(regimeRes.regimes);
    } catch (err) {
      console.error('Error fetching initial data:', err);
    }
  };

  useEffect(() => {
    fetchAllData();

    // Periodic auto-refresh every 25 seconds for live signal ledger updates
    const pollInterval = setInterval(() => {
      fetch('/api/signals/performance')
        .then(r => r.json())
        .then(p => { if (p) setPerformance(p); })
        .catch(() => {});
      fetch('/api/scan/latest')
        .then(r => r.json())
        .then(l => { 
          if (l && l.opportunities) setOpportunities(l.opportunities); 
          if (l && l.allocationReport) setAllocationReport(l.allocationReport);
          if (l && l.scanProvenance) setScanProvenance(l.scanProvenance);
        })
        .catch(() => {});
      fetch('/api/signals')
        .then(r => r.json())
        .then(s => { if (s && s.signals) setAllSignals(s.signals); })
        .catch(() => {});
    }, 25000);

    // Setup Server-Sent Events (SSE) for Real-Time Terminal Live Logs
    const eventSource = new EventSource('/api/scan/stream');

    eventSource.onmessage = (event) => {
      try {
        const streamEvent: ScanStreamEvent = JSON.parse(event.data);
        setTerminalEvents((prev) => {
          const incomingKey = streamEvent.eventId || `${streamEvent.stepId}-${streamEvent.timestamp}-${streamEvent.message}`;
          if (prev.some((existing) => (existing.eventId || `${existing.stepId}-${existing.timestamp}-${existing.message}`) === incomingKey)) {
            return prev;
          }
          return [...prev, streamEvent].slice(-300);
        });

        if (streamEvent.stepId === 'connected' && streamEvent.dataPayload?.kind === 'STREAM_CONNECTED') {
          setIsScanning(Boolean(streamEvent.dataPayload.isScanning));
        } else if (streamEvent.status === 'START' && !streamEvent.isReplay) {
          setIsScanning(true);
        } else if (streamEvent.status === 'COMPLETE' || streamEvent.status === 'ERROR') {
          setIsScanning(false);
          if (!streamEvent.isReplay) {
            fetchAllData();
          }
        }
      } catch (err) {
        console.error('Error parsing SSE event:', err);
      }
    };

    eventSource.onerror = (err) => {
      console.warn('SSE connection warning:', err);
    };

    return () => {
      clearInterval(pollInterval);
      eventSource.close();
    };
  }, []);

  // Trigger Manual Scan
  const handleTriggerScan = async () => {
    if (isScanning) return;

    setIsScanning(true);
    showToast(`Tarama başlatıldı${includeBist ? ' (🇹🇷 BIST Dahil)' : ''}. Ajanlar piyasayı inceliyor...`);

    try {
      const res = await fetch('/api/scan/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRefresh: true, includeBist })
      });
      const data = await res.json();

      if (!data.success) {
        showToast(data.message || 'Tarama başlatılamadı.');
        setIsScanning(false);
      }
    } catch (err) {
      console.error('Scan trigger error:', err);
      setIsScanning(false);
    }
  };

  const handleOpenOracleDeepDive = (symbol: string) => {
    setOracleSearchSymbol(symbol);
    setActiveTab('oracle');
  };

  const sourceOpportunities = opportunities.length > 0 ? opportunities : allSignals.filter(s => ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status));
  const curatedList = sourceOpportunities
    .filter(op => op.isCuratedTop10 === true && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(op.status))
    .sort((a, b) => (a.curatorRank || 99) - (b.curatorRank || 99))
    .slice(0, 10);
  const archivedList = sourceOpportunities.filter(op => op.isCuratedTop10 !== true);

  const activePool = cockpitMode === 'curated' ? curatedList : sourceOpportunities;

  const filteredOpportunities = activePool.filter((op) => {
    if (activeFilter === 'ALL') return true;
    return op.assetType === activeFilter;
  });

  return (
    <div className="min-h-screen bg-[#07080c] text-slate-100 font-sans selection:bg-amber-500/20 selection:text-amber-200">
      {/* Executive Header */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isScanning={isScanning}
        onTriggerScan={handleTriggerScan}
        macro={macro}
        activeSignalsCount={opportunities.length}
        includeBist={includeBist}
        setIncludeBist={setIncludeBist}
      />

      {/* Toast notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-500/40 text-amber-300 text-xs font-mono shadow-2xl flex items-center space-x-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Telegram Preview Modal */}
      <TelegramModal
        opportunity={selectedOpportunityForTelegram}
        onClose={() => setSelectedOpportunityForTelegram(null)}
      />

      {/* Main Content Body */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* TAB 1: COCKPIT (Piyasa Kokpiti) */}
        {activeTab === 'cockpit' && (
          <div className="space-y-6 animate-fade-in">
            {/* 7-Stage Dynamic Market Regime Banner (Section 25 & Phase 3) */}
            <MarketRegimeBanner
              regimes={regimes}
              onRefresh={handleRefreshRegimes}
              isLoading={isRefreshingRegime}
            />

            {/* Macro Cross Market Radar */}
            <MacroRadar 
              macro={macro} 
              onRefreshMacro={handleRefreshMacro}
              isRefreshing={isRefreshingMacro}
            />

            {/* Dual-Layer Curator Header & Controls (Phase 4 / Section 28) */}
            <div className="p-4 rounded-2xl bg-[#0c0f17] border border-[#191e2b] space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                    <Activity className="w-5 h-5 text-amber-400" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold font-mono text-slate-100 tracking-wide flex items-center space-x-2">
                      <span>NİTELİKLİ SWING FIRSATLARI</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {filteredOpportunities.length} Gösteriliyor
                      </span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      Faz 4 Dual-Layer Küratör Motoru (RS %35 + Hacim %30 + SMC %20 + Getiri %15) ile filtrelenmiş veriler
                    </p>
                  </div>
                </div>

                {/* Dual Layer View Mode Toggle (Phase 4) */}
                <div className="flex items-center space-x-2 bg-[#06080d] p-1 rounded-xl border border-[#1e2332] text-xs font-mono">
                  <button
                    onClick={() => setCockpitMode('curated')}
                    className={`px-3 py-1.5 rounded-lg flex items-center space-x-1.5 transition-all ${
                      cockpitMode === 'curated'
                        ? 'bg-amber-500 text-black font-bold shadow-lg shadow-amber-500/20'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>🎯 Öne Çıkan Küratör Liderleri (Top 10)</span>
                    <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded bg-black/20 text-current">
                      {curatedList.length}
                    </span>
                  </button>

                  <button
                    onClick={() => setCockpitMode('all_archive')}
                    className={`px-3 py-1.5 rounded-lg flex items-center space-x-1.5 transition-all ${
                      cockpitMode === 'all_archive'
                        ? 'bg-sky-500 text-black font-bold shadow-lg shadow-sky-500/20'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>🗄️ Tüm Veritabanı & Arşiv</span>
                    <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded bg-black/20 text-current">
                      {sourceOpportunities.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* Scan Provenance & Live Data Audit Strip */}
              {scanProvenance && (
                <div className={`px-3.5 py-2.5 rounded-xl border text-[11px] font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  scanProvenance.lastScanAttempt.status === 'FAILED'
                    ? 'bg-red-950/20 border-red-500/40 text-red-200'
                    : scanProvenance.sourceMode === 'LIVE_SCAN_AND_LEDGER'
                    ? 'bg-emerald-950/15 border-emerald-500/30 text-slate-200'
                    : 'bg-[#090b12] border-[#1b2130] text-slate-300'
                }`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-bold">
                      {scanProvenance.lastScanAttempt.status === 'FAILED'
                        ? 'SON TARAMA HATALI:'
                        : scanProvenance.lastScanAttempt.status === 'RUNNING'
                        ? 'CANLI TARAMA SÜRÜYOR'
                        : scanProvenance.sourceMode === 'LIVE_SCAN_AND_LEDGER'
                        ? 'CANLI TARAMA + SQLİTE DEFTERİ'
                        : 'SQLİTE DEFTER ARŞİVİ (ÖNCEKİ TARAMA)'}
                    </span>
                    {scanProvenance.lastScanAttempt.status === 'FAILED' && scanProvenance.lastScanAttempt.errorMessage && (
                      <span className="text-red-300 truncate max-w-md" title={scanProvenance.lastScanAttempt.errorMessage}>
                        {scanProvenance.lastScanAttempt.errorMessage}
                      </span>
                    )}
                    {scanProvenance.latestEvidence && (
                      <span className="text-slate-400">
                        Kanıt Scan ID: <strong className="text-slate-200">{scanProvenance.latestEvidence.scanId}</strong>
                        {' · '}
                        {new Date(scanProvenance.latestEvidence.completedAt).toLocaleString('tr-TR')}
                        {' · '}
                        {scanProvenance.latestEvidence.universeCount} varlık
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[10.5px] shrink-0 tabular-nums">
                    <span>
                      Son Tarama: <strong className="text-emerald-300">{scanProvenance.liveScanCount}</strong>
                    </span>
                    <span className="text-slate-600">|</span>
                    <span>
                      Arşiv Defteri: <strong className="text-sky-300">{scanProvenance.sqliteArchiveCount}</strong>
                    </span>
                    <button
                      onClick={() => setActiveTab('terminal')}
                      className="text-amber-300 hover:underline ml-1"
                    >
                      Terminali Aç →
                    </button>
                  </div>
                </div>
              )}

              {/* Portföy Kapasitesi Durumu (Global Azami 10) */}
              {cockpitMode === 'curated' && (
                <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-[#090b12] border border-[#1b2130] text-xs font-mono">
                  <div className="flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                    <span className="font-bold text-slate-200">Global Elit Portföy Kapasitesi:</span>
                    <span className="text-amber-400 font-bold">{curatedList.length} / 10 Pozisyon</span>
                  </div>
                  {curatedList.length >= 10 ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-semibold">
                      ⚠️ Portföy Kapasitesi: 10/10 (Dolu - Sadece Üstün Asimetrili Fırsatlar Rotasyonla Girebilir)
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold">
                      ✅ {10 - curatedList.length} Açık Kontenjan Mevcut (+5.0 Skor & Asimetri ile Giriş)
                    </span>
                  )}
                </div>
              )}

              {/* Asset Type Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#161a26]">
                <div className="flex items-center space-x-1.5 text-xs font-mono">
                  <span className="text-slate-500 text-[11px] mr-1">Varlık Sınıfı:</span>
                  <button
                    onClick={() => setActiveFilter('ALL')}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      activeFilter === 'ALL'
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#121622]'
                    }`}
                  >
                    Tümü ({activePool.length})
                  </button>
                  <button
                    onClick={() => setActiveFilter('crypto')}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      activeFilter === 'crypto'
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#121622]'
                    }`}
                  >
                    Kripto
                  </button>
                  <button
                    onClick={() => setActiveFilter('us_stock')}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      activeFilter === 'us_stock'
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#121622]'
                    }`}
                  >
                    ABD Hisse
                  </button>
                  <button
                    onClick={() => setActiveFilter('bist')}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      activeFilter === 'bist'
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#121622]'
                    }`}
                  >
                    BIST
                  </button>
                  <button
                    onClick={() => setActiveFilter('commodity')}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      activeFilter === 'commodity'
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 bg-[#121622]'
                    }`}
                  >
                    Emtia
                  </button>
                </div>

                <div className="text-[11px] font-mono text-slate-400">
                  {cockpitMode === 'curated' ? (
                    <span className="text-amber-400/90">
                      ⚡ Telegram bildirimleri ve öncelikli sermaye dağıtımı yalnızca bu öne çıkan liderler için üretilir.
                    </span>
                  ) : (
                    <span className="text-sky-400/90">
                      🛡️ Arşivdeki tüm fırsatlar SQLite defterinde canlı tutulur, veri kaybı yaşanmaz.
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Opportunities Grid */}
            {filteredOpportunities.length === 0 ? (
              <div className="p-12 text-center bg-[#0b0e15] border border-[#1b212f] rounded-2xl space-y-3">
                <ShieldCheck className="w-12 h-12 mx-auto text-slate-600" />
                <h3 className="text-sm font-bold text-slate-200 font-mono">
                  Şu Anda Filtrelere Uygun A/A+ Kurulum Bulunmuyor
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Sistem zorunlu 3 kriteri (RSI uyumsuzluğu, gövde kırılımı, likidite alımı) sağlamayan veya risk taşıyan varlıkları otomatik eler.
                </p>
                <button
                  onClick={handleTriggerScan}
                  disabled={isScanning}
                  className="mt-2 inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  <span>Yeni Tarama Başlat</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredOpportunities.map((op) => (
                  <OpportunityCard
                    key={op.id}
                    opportunity={op}
                    latestScanId={scanProvenance?.latestEvidence?.scanId}
                    onOpenTelegramModal={(item) => setSelectedOpportunityForTelegram(item)}
                    onOpenOracleDeepDive={handleOpenOracleDeepDive}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CLUSTERS (Tematik Kümeler) */}
        {activeTab === 'clusters' && (
          <div className="animate-fade-in">
            <ClusterView
              clusters={clusters}
              onOpenTelegramModal={(item) => setSelectedOpportunityForTelegram(item)}
              onOpenOracleDeepDive={handleOpenOracleDeepDive}
            />
          </div>
        )}

        {/* UNIFIED TAB: PORTFÖY & PERFORMANS YÖNETİMİ (Tek ve Entegre Komuta Merkezi) */}
        {(activeTab === 'portfolio' || activeTab === 'performance') && (
          <div className="animate-fade-in">
            <UnifiedPortfolioView 
              allocationReport={allocationReport}
              signals={allSignals.length > 0 ? allSignals : opportunities}
              performance={performance}
              funnelStats={funnelStats}
              onRebalanceSuccess={(newReport) => setAllocationReport(newReport)}
              onRefreshTracker={handleRefreshTracker}
              onResetSignals={handleResetSignals}
            />
          </div>
        )}

        {/* TAB 3: ORACLE (Derin Analiz) */}
        {activeTab === 'oracle' && (
          <div className="animate-fade-in">
            <OracleView
              macro={macro}
              onOpenTelegramModal={(item) => setSelectedOpportunityForTelegram(item)}
              initialSymbol={oracleSearchSymbol}
            />
          </div>
        )}

        {/* TAB BACKTEST: BAĞIMSIZ DENETİM & BİLİNEN VAKA TESTİ */}
        {activeTab === 'backtest' && (
          <div className="animate-fade-in">
            <BacktestPanel />
          </div>
        )}

        {/* TAB 5: SOCIAL (Sosyal İstihbarat) */}
        {activeTab === 'social' && (
          <div className="animate-fade-in">
            <SocialFeed 
              analysts={analysts} 
              onOpenOracleDeepDive={handleOpenOracleDeepDive}
            />
          </div>
        )}

        {/* TAB FACTORY: AI INVESTMENT INTELLIGENCE FACTORY */}
        {activeTab === 'factory' && (
          <div className="animate-fade-in">
            <FactoryPanel />
          </div>
        )}

        {/* TAB 6: TERMINAL (Canlı Konsol) */}
        {activeTab === 'terminal' && (
          <div className="animate-fade-in">
            <LiveTerminal
              events={terminalEvents}
              isScanning={isScanning}
              onClearLogs={() => setTerminalEvents([])}
            />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;

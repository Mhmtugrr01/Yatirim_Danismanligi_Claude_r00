import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Play, 
  Trash2, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  AlertTriangle, 
  Copy, 
  Check, 
  Plus, 
  RefreshCw, 
  Layers, 
  Search, 
  BarChart3, 
  TrendingUp, 
  TrendingDown, 
  Activity, 
  ChevronDown, 
  ChevronRight, 
  Sparkles,
  Zap,
  Info,
  BarChart2
} from 'lucide-react';
import { SignalVisualChart } from './SignalVisualChart';

interface TriggerStat {
  key: string;
  name: string;
  trades: number;
  winRate: number;
  avgR: number;
}

interface BacktestRun {
  id: string;
  timestamp: number;
  target_asset_type: string;
  timeframe: string;
  total_trades: number;
  win_rate: number;
  profit_factor: number;
  max_drawdown: number;
  sharpe_ratio: number;
  in_sample_win_rate: number;
  out_of_sample_win_rate: number;
  trigger_breakdown: string; // JSON string of TriggerStat[]
  prev_run_id: string | null;
  delta_win_rate: number;
  delta_max_drawdown: number;
  regression_detected: number;
  overfitting_detected: number;
  auto_diagnostic_prompt: string;
}

interface KnownCase {
  id: string;
  symbol: string;
  expected_direction: 'LONG' | 'SHORT' | 'NONE';
  expected_signal_window_start: string;
  timeframe?: string;
  user_note?: string;
}

interface KnownCaseResult {
  symbol: string;
  expected_direction: 'LONG' | 'SHORT' | 'NONE';
  expected_signal_window_start: string;
  user_note?: string;
  isCaught: boolean;
  classification: 'CAUGHT' | 'MISSING_1' | 'MISSING_MULTIPLE' | 'CORRECT_REJECTION' | 'FALSE_POSITIVE' | 'INSUFFICIENT_DATA';
  bar_offset_desc: string;
  score: number;
  missed_count: number;
  missing_criteria: string[];
  missing_criterion_name: string | null;
  details: {
    structureBreak: { passed: boolean; text: string; value: any };
    liquiditySweep: { passed: boolean; text: string; value: any };
    rsiTrigger: { passed: boolean; text: string; value: any };
    mtfGate: { passed: boolean; text: string; value: any };
    score: number;
    dateOfBar: string;
  };
}

export const BacktestPanel: React.FC = () => {
  // Navigation between Section A and Section B
  const [activeSection, setActiveSection] = useState<'aggregate' | 'known_cases'>('aggregate');

  // Section A states (Aggregate Test)
  const [selectedAssetClass, setSelectedAssetClass] = useState<string>('crypto');
  const [selectedTimeframe, setSelectedTimeframe] = useState<string>('1d');
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [runs, setRuns] = useState<BacktestRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [trades, setTrades] = useState<any[]>([]);
  const [isLoadingTrades, setIsLoadingTrades] = useState<boolean>(false);

  // Section B states (Known Cases)
  const [knownCases, setKnownCases] = useState<KnownCase[]>([]);
  const [isLoadingCases, setIsLoadingCases] = useState<boolean>(false);
  const [isValidatingCases, setIsValidatingCases] = useState<boolean>(false);
  const [caseResults, setCaseResults] = useState<KnownCaseResult[]>([]);
  const [casesAiDirective, setCasesAiDirective] = useState<string>('');
  const [expandedCaseIdx, setExpandedCaseIdx] = useState<number | null>(null);

  // Visual Chart Modal state
  const [selectedVisualSymbol, setSelectedVisualSymbol] = useState<string | null>(null);

  // New Case Form State
  const [newSymbol, setNewSymbol] = useState('');
  const [newDirection, setNewDirection] = useState<'LONG' | 'SHORT' | 'NONE'>('LONG');
  const [newDate, setNewDate] = useState('');
  const [newTimeframe, setNewTimeframe] = useState('4h');
  const [newNote, setNewNote] = useState('');
  const [isAddingCase, setIsAddingCase] = useState(false);

  // Clipboard copy feedback
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);

  // Load Initial Data
  const loadRuns = async () => {
    try {
      const res = await fetch('/api/backtest/history');
      const data = await res.json();
      if (data.success && data.runs) {
        setRuns(data.runs);
        if (data.runs.length > 0 && !selectedRunId) {
          setSelectedRunId(data.runs[0].id);
        }
      }
    } catch (err) {
      console.error('Runs load error:', err);
    }
  };

  const loadKnownCases = async () => {
    setIsLoadingCases(true);
    try {
      const res = await fetch('/api/backtest/known-cases');
      const data = await res.json();
      if (data.success && data.cases) {
        setKnownCases(data.cases);
      }
    } catch (err) {
      console.error('Known cases load error:', err);
    } finally {
      setIsLoadingCases(false);
    }
  };

  const loadTradesForRun = async (runId: string) => {
    setIsLoadingTrades(true);
    try {
      const res = await fetch(`/api/backtest/trades/${runId}`);
      const data = await res.json();
      if (data.success && data.trades) {
        setTrades(data.trades);
      }
    } catch (err) {
      console.error('Trades load error:', err);
    } finally {
      setIsLoadingTrades(false);
    }
  };

  useEffect(() => {
    loadRuns();
    loadKnownCases();
  }, []);

  useEffect(() => {
    if (selectedRunId) {
      loadTradesForRun(selectedRunId);
    }
  }, [selectedRunId]);

  // Section A: Trigger Aggregate Simulation
  const handleRunAggregateTest = async () => {
    if (isSimulating) return;
    setIsSimulating(true);
    try {
      const res = await fetch('/api/backtest/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetClass: selectedAssetClass, timeframe: selectedTimeframe })
      });
      const data = await res.json();
      if (data.success) {
        await loadRuns();
        if (data.result && data.result.runId) {
          setSelectedRunId(data.result.runId);
        }
      } else {
        alert(`Hata: ${data.error || 'Simülasyon başlatılamadı'}`);
      }
    } catch (err: any) {
      alert(`Simülasyon bağlantı hatası: ${err.message}`);
    } finally {
      setIsSimulating(false);
    }
  };

  // Section A: Clear All Runs
  const handleClearRuns = async () => {
    if (!confirm('Tüm geçmiş simülasyon kayıtlarını ve işlemlerini silmek istediğinize emin misiniz?')) return;
    try {
      await fetch('/api/backtest/runs', { method: 'DELETE' });
      setRuns([]);
      setSelectedRunId(null);
      setTrades([]);
    } catch (err) {
      console.error(err);
    }
  };

  // Section B: Add New Known Case
  const handleAddKnownCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSymbol.trim()) {
      alert('Lütfen bir sembol girin (örn: BTCUSDT, NVDA, THYAO.IS).');
      return;
    }
    if (!newDate.trim()) {
      alert('Lütfen vakanın gerçekleştiği tarihi girin (örn: 2024-01-23).');
      return;
    }

    setIsAddingCase(true);
    try {
      const res = await fetch('/api/backtest/known-cases/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: newSymbol.trim().toUpperCase(),
          expected_direction: newDirection,
          expected_signal_window_start: newDate.trim(),
          timeframe: newTimeframe,
          user_note: newNote.trim() || 'Kullanıcı girişli doğrulama vakası.'
        })
      });
      const data = await res.json();
      if (data.success) {
        setNewSymbol('');
        setNewNote('');
        await loadKnownCases();
      } else {
        alert(`Hata: ${data.error || 'Vaka kaydedilemedi'}`);
      }
    } catch (err: any) {
      alert(`Hata: ${err.message}`);
    } finally {
      setIsAddingCase(false);
    }
  };

  // Section B: Delete Known Case
  const handleDeleteKnownCase = async (id: string) => {
    try {
      await fetch(`/api/backtest/known-cases/${id}`, { method: 'DELETE' });
      await loadKnownCases();
    } catch (err) {
      console.error('Delete case error:', err);
    }
  };

  // Section B: Run Validation for All Known Cases
  const handleRunKnownCasesValidation = async () => {
    if (isValidatingCases) return;
    setIsValidatingCases(true);
    try {
      const res = await fetch('/api/backtest/run-known-cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cases: knownCases })
      });
      const data = await res.json();
      if (data.success) {
        setCaseResults(data.results || []);
        setCasesAiDirective(data.autoDiagnosticPrompt || '');
      } else {
        alert(`Hata: ${data.error || 'Doğrulama çalıştırılamadı'}`);
      }
    } catch (err: any) {
      alert(`Bağlantı hatası: ${err.message}`);
    } finally {
      setIsValidatingCases(false);
    }
  };

  // Copy AI Prompt
  const handleCopyPrompt = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2500);
  };

  // Current active run details
  const activeRun = runs.find(r => r.id === selectedRunId) || (runs.length > 0 ? runs[0] : null);

  // Parsed trigger breakdown
  let parsedBreakdown: TriggerStat[] = [];
  if (activeRun && activeRun.trigger_breakdown) {
    try {
      parsedBreakdown = JSON.parse(activeRun.trigger_breakdown);
    } catch (e) {
      parsedBreakdown = [];
    }
  }

  return (
    <div className="space-y-6 pb-16 font-sans">
      {/* Top Header Card */}
      <div className="bg-[#0e121b] border border-[#1b2232] rounded-2xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1.5">
            <div className="flex items-center space-x-2">
              <span className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <h1 className="text-xl font-black text-slate-100 font-mono tracking-tight">
                Backtest & Doğrulama Sayfası
              </h1>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                Air-Gapped Real Quant
              </span>
            </div>
            <p className="text-xs text-slate-400 max-w-2xl">
              Üretim motorunun (Bölüm 4 SMC & RSI) deterministik kuralları, sıfır look-ahead bias ile gerçek geçmiş barlar üzerinde test edilir. Mock veya sentetik veri kesinlikle içermez.
            </p>
          </div>

          {/* Section Navigation Tabs */}
          <div className="flex items-center space-x-1.5 p-1 bg-[#141926] border border-[#1f283d] rounded-xl self-start md:self-auto font-mono text-xs">
            <button
              onClick={() => setActiveSection('aggregate')}
              className={`px-4 py-2 rounded-lg font-bold transition-all flex items-center space-x-2 ${
                activeSection === 'aggregate'
                  ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Bölüm A: Toplu İstatistik Testi</span>
            </button>
            <button
              onClick={() => setActiveSection('known_cases')}
              className={`px-4 py-2 rounded-lg font-bold transition-all flex items-center space-x-2 ${
                activeSection === 'known_cases'
                  ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Bölüm B: Bilinen Vaka Testi</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BÖLÜM A: TOPLU İSTATİSTİK TESTİ (AGGREGATE BACKTEST) */}
      {/* ========================================================================= */}
      {activeSection === 'aggregate' && (
        <div className="space-y-6 animate-fade-in">
          {/* Controls Bar */}
          <div className="bg-[#0b0e15] border border-[#181e2b] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="text-slate-400 font-medium">Varlık Sınıfı:</span>
              <div className="flex items-center space-x-1 bg-[#121622] p-1 rounded-xl border border-[#1d2436]">
                {[
                  { id: 'crypto', label: 'Kripto' },
                  { id: 'us_stock', label: 'ABD Hisse' },
                  { id: 'bist', label: 'BIST' },
                  { id: 'commodity', label: 'Emtia / Altın' },
                  { id: 'all', label: 'Tümü' }
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setSelectedAssetClass(item.id)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                      selectedAssetClass === item.id
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/30'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <span className="text-slate-400 font-medium ml-2">Zaman Dilimi:</span>
              <div className="flex items-center space-x-1 bg-[#121622] p-1 rounded-xl border border-[#1d2436]">
                {['1d', '4h'].map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setSelectedTimeframe(tf)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-all uppercase ${
                      selectedTimeframe === tf
                        ? 'bg-slate-700 text-amber-300 font-bold border border-amber-500/30'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center space-x-2">
              {runs.length > 0 && (
                <button
                  onClick={handleClearRuns}
                  className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-mono font-bold flex items-center space-x-1.5 border border-rose-500/20 transition-all"
                  title="Tüm kayıtları sil"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Temizle</span>
                </button>
              )}

              <button
                onClick={handleRunAggregateTest}
                disabled={isSimulating}
                className={`px-5 py-2 rounded-xl text-xs font-mono font-bold flex items-center space-x-2 transition-all shadow-lg ${
                  isSimulating
                    ? 'bg-amber-600 text-black cursor-not-allowed opacity-80'
                    : 'bg-amber-500 hover:bg-amber-400 text-black shadow-amber-500/20'
                }`}
              >
                <Play className={`w-3.5 h-3.5 ${isSimulating ? 'animate-spin' : 'fill-current'}`} />
                <span>{isSimulating ? 'Simülasyon Koşuyor...' : 'Toplu Simülasyonu Çalıştır'}</span>
              </button>
            </div>
          </div>

          {/* Past Runs Selector Chips */}
          {runs.length > 1 && (
            <div className="flex items-center space-x-2 overflow-x-auto pb-1 text-xs font-mono">
              <span className="text-slate-500 whitespace-nowrap">Geçmiş Koşular:</span>
              {runs.map((r, idx) => (
                <button
                  key={r.id}
                  onClick={() => setSelectedRunId(r.id)}
                  className={`px-3 py-1 rounded-lg border whitespace-nowrap transition-all ${
                    r.id === activeRun?.id
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold'
                      : 'bg-[#10141e] text-slate-400 border-[#1c2333] hover:text-slate-200'
                  }`}
                >
                  #{runs.length - idx} • {r.target_asset_type.toUpperCase()} ({new Date(r.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                </button>
              ))}
            </div>
          )}

          {activeRun ? (
            <>
              {/* Sample Size Warning (Bölüm 1.4: totalTrades < 30) */}
              {activeRun.total_trades < 30 && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center space-x-3 text-amber-300 text-xs font-mono">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 text-amber-400" />
                  <div>
                    <span className="font-bold">Yetersiz Örneklem Uyarısı (Bölüm 1.4):</span> Toplam işlem sayısı {activeRun.total_trades} adettir (&lt; 30). Üretilen win-rate ve istatistikler kesinlik ifade etmez, gösterge niteliğindedir.
                  </div>
                </div>
              )}

              {/* Regression Alert (Fark >= 10 puan gerileme) */}
              {Boolean(activeRun.regression_detected) && (
                <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center space-x-3 text-rose-300 text-xs font-mono shadow-lg shadow-rose-500/5 animate-pulse">
                  <XCircle className="w-6 h-6 flex-shrink-0 text-rose-400" />
                  <div>
                    <div className="font-black text-rose-200 uppercase tracking-wider text-sm">
                      ⚠️ Regresyon Uyarısı: Kod Değişikliği Performansı Düşürdü!
                    </div>
                    <div className="mt-0.5 text-rose-300/90">
                      Önceki çalıştırmaya kıyasla kazanma oranı {activeRun.delta_win_rate} puan geriledi veya maksimum drawdown arttı. Son yapılan kod değişikliği izole edilmeli veya geri alınmalıdır.
                    </div>
                  </div>
                </div>
              )}

              {/* Overfitting Risk Alert */}
              {Boolean(activeRun.overfitting_detected) && (
                <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center space-x-3 text-purple-300 text-xs font-mono">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 text-purple-400" />
                  <div>
                    <span className="font-bold">Aşırı Uydurma Riski (Overfitting Risk):</span> In-sample (%{activeRun.in_sample_win_rate}) ile Out-of-sample (%{activeRun.out_of_sample_win_rate}) kazanma oranları arasında %15'in üzerinde sapma tespit edildi.
                  </div>
                </div>
              )}

              {/* 5 Core Result Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 font-mono">
                {/* 1. Total Trades */}
                <div className="bg-[#0d111a] border border-[#1a2233] p-4 rounded-2xl relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 font-medium block mb-1">Toplam İşlem Sayısı</span>
                  <div className="text-2xl font-black text-slate-100">{activeRun.total_trades}</div>
                  <span className="text-[10px] text-slate-500 block mt-1">SMC Kriterli Pozisyon</span>
                </div>

                {/* 2. Win-Rate */}
                <div className="bg-[#0d111a] border border-[#1a2233] p-4 rounded-2xl relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 font-medium block mb-1">Kazanma Oranı (Win-Rate)</span>
                  <div className={`text-2xl font-black ${activeRun.win_rate >= 50 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    %{activeRun.win_rate}
                  </div>
                  {activeRun.delta_win_rate !== 0 && (
                    <span className={`text-[10px] font-bold block mt-1 ${activeRun.delta_win_rate > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {activeRun.delta_win_rate > 0 ? '+' : ''}{activeRun.delta_win_rate}% vs önceki
                    </span>
                  )}
                </div>

                {/* 3. Profit Factor */}
                <div className="bg-[#0d111a] border border-[#1a2233] p-4 rounded-2xl relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 font-medium block mb-1">Profit Factor</span>
                  <div className={`text-2xl font-black ${activeRun.profit_factor >= 1.5 ? 'text-emerald-400' : 'text-slate-200'}`}>
                    {activeRun.profit_factor}
                  </div>
                  <span className="text-[10px] text-slate-500 block mt-1">Gross Profit / Loss</span>
                </div>

                {/* 4. Max Drawdown */}
                <div className="bg-[#0d111a] border border-[#1a2233] p-4 rounded-2xl relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 font-medium block mb-1">Maksimum Drawdown</span>
                  <div className={`text-2xl font-black ${activeRun.max_drawdown * 100 > 20 ? 'text-rose-400' : 'text-slate-200'}`}>
                    %{(activeRun.max_drawdown * 100).toFixed(2)}
                  </div>
                  <span className="text-[10px] text-slate-500 block mt-1">Tepe-Dip Düşüşü</span>
                </div>

                {/* 5. Sharpe Ratio */}
                <div className="bg-[#0d111a] border border-[#1a2233] p-4 rounded-2xl relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 font-medium block mb-1">Sharpe Oranı</span>
                  <div className={`text-2xl font-black ${activeRun.sharpe_ratio >= 1.5 ? 'text-sky-400' : 'text-slate-200'}`}>
                    {activeRun.sharpe_ratio}
                  </div>
                  <span className="text-[10px] text-slate-500 block mt-1">Yıllıklandırılmış R-Sharpe</span>
                </div>
              </div>

              {/* In-sample vs Out-of-sample Split Card */}
              <div className="bg-[#0b0f17] border border-[#192132] rounded-2xl p-4">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs font-mono">
                  <div className="space-y-1">
                    <span className="font-bold text-slate-200 uppercase tracking-wide">
                      📊 In-Sample (%70 Eğitim) vs Out-of-Sample (%30 Görülmemiş) Analizi
                    </span>
                    <p className="text-[11px] text-slate-400">
                      Zaman makinesi simülasyonunda veri ikiye ayrılır. Modelin geçmişe aşırı uydurulup uydurulmadığı ölçülür.
                    </p>
                  </div>
                  <div className="flex items-center space-x-4">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 block">In-Sample (%70)</span>
                      <span className="text-sm font-bold text-slate-200">%{activeRun.in_sample_win_rate}</span>
                    </div>
                    <div className="h-6 w-px bg-slate-800"></div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 block">Out-of-Sample (%30)</span>
                      <span className={`text-sm font-bold ${activeRun.out_of_sample_win_rate >= 50 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        %{activeRun.out_of_sample_win_rate}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Trigger Type Breakdown Table (Spesifikasyon Madde 2) */}
              <div className="bg-[#0e121b] border border-[#1b2232] rounded-2xl overflow-hidden shadow-xl">
                <div className="px-5 py-4 border-b border-[#1b2232] flex items-center justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-slate-200 font-mono flex items-center space-x-2">
                      <Layers className="w-4 h-4 text-amber-400" />
                      <span>Tetikleyici Tipi Kırılımı Tablosu</span>
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      RSI alt-tipleri ve likidite alt-tiplerinin bağımsız başarı ve getiri istatistiği.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="bg-[#121622] text-slate-400 text-[11px] uppercase border-b border-[#1b2232]">
                      <tr>
                        <th className="px-5 py-3">Tetikleyici Alt-Tipi</th>
                        <th className="px-5 py-3 text-center">İşlem Sayısı</th>
                        <th className="px-5 py-3 text-center">Kazanma Oranı (Win-Rate)</th>
                        <th className="px-5 py-3 text-right">Ortalama R-Multiple</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#171d2b]">
                      {parsedBreakdown.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-5 py-6 text-center text-slate-500">
                            Tetikleyici kırılım verisi bulunamadı.
                          </td>
                        </tr>
                      ) : (
                        parsedBreakdown.map((t) => (
                          <tr key={t.key} className="hover:bg-[#131824] transition-colors">
                            <td className="px-5 py-3.5 font-bold text-slate-200 flex items-center space-x-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                              <span>{t.name}</span>
                            </td>
                            <td className="px-5 py-3.5 text-center text-slate-300 font-semibold">{t.trades}</td>
                            <td className="px-5 py-3.5 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                t.winRate >= 50
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : t.winRate >= 40
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              }`}>
                                %{t.winRate}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right font-bold text-slate-200">
                              {t.avgR > 0 ? `+${t.avgR}R` : `${t.avgR}R`}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section C: Deterministic AI Directive Block */}
              {activeRun.auto_diagnostic_prompt && (
                <div className="bg-[#0b0e15] border border-amber-500/30 rounded-2xl p-5 shadow-2xl relative">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <h4 className="text-xs font-bold text-amber-300 font-mono uppercase tracking-wider">
                        Bölüm C: Geliştirici AI Talimatı (Otomatik Tanı & Direktif)
                      </h4>
                    </div>
                    <button
                      onClick={() => handleCopyPrompt(activeRun.auto_diagnostic_prompt)}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-mono text-xs font-bold flex items-center space-x-1.5 border border-amber-500/40 transition-all"
                    >
                      {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPrompt ? 'Kopyalandı!' : 'Metni Kopyala'}</span>
                    </button>
                  </div>
                  <pre className="p-4 rounded-xl bg-[#07090e] border border-[#171d2b] text-[11px] font-mono text-slate-300 whitespace-pre-wrap overflow-x-auto leading-relaxed max-h-64 scrollbar-thin">
                    {activeRun.auto_diagnostic_prompt}
                  </pre>
                </div>
              )}

              {/* Sample Executed Trades List */}
              {trades.length > 0 && (
                <div className="bg-[#0e121b] border border-[#1b2232] rounded-2xl p-5 space-y-3">
                  <h4 className="text-xs font-bold text-slate-200 font-mono uppercase tracking-wider">
                    Simülasyonda Gerçekleşen Son İşlemler ({trades.length} Kayıt)
                  </h4>
                  <div className="overflow-x-auto max-h-72 scrollbar-thin">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-[#121622] text-slate-400 text-[11px] sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Sembol</th>
                          <th className="px-3 py-2">Yön</th>
                          <th className="px-3 py-2">Giriş Fiyatı</th>
                          <th className="px-3 py-2">Çıkış Fiyatı</th>
                          <th className="px-3 py-2">Sonuç</th>
                          <th className="px-3 py-2 text-right">R-Multiple</th>
                          <th className="px-3 py-2 text-right">Dönem</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#171d2b]">
                        {trades.slice(0, 50).map((tr: any) => (
                          <tr 
                            key={tr.id} 
                            onClick={() => setSelectedVisualSymbol(tr.symbol)}
                            className="hover:bg-[#131824] cursor-pointer group transition-colors"
                            title="Grafik ve SMC Röntgenini Açmak İçin Tıklayın"
                          >
                            <td className="px-3 py-2 font-bold text-slate-200 flex items-center gap-1.5 group-hover:text-amber-400">
                              <span>{tr.symbol}</span>
                              <BarChart2 className="w-3 h-3 text-amber-400/50 group-hover:text-amber-400" />
                            </td>
                            <td className="px-3 py-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                tr.direction === 'LONG' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                              }`}>
                                {tr.direction}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-slate-300">${tr.entry_price}</td>
                            <td className="px-3 py-2 text-slate-300">${tr.exit_price}</td>
                            <td className="px-3 py-2">
                              <span className={`font-semibold ${tr.outcome === 'T1_HIT' ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {tr.outcome}
                              </span>
                            </td>
                            <td className={`px-3 py-2 text-right font-bold ${tr.r_multiple > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {tr.r_multiple > 0 ? `+${tr.r_multiple}R` : `${tr.r_multiple}R`}
                            </td>
                            <td className="px-3 py-2 text-right text-[10px] text-slate-500">
                              {tr.is_out_of_sample ? 'Out-Sample' : 'In-Sample'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="p-12 text-center bg-[#0b0e15] border border-[#181e2b] rounded-2xl space-y-3">
              <ShieldCheck className="w-12 h-12 mx-auto text-slate-600" />
              <h3 className="text-sm font-bold text-slate-200 font-mono">
                Henüz Toplu Simülasyon Çalıştırılmadı
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Yukarıdan varlık sınıfını seçerek "Toplu Simülasyonu Çalıştır" butonuna basın. Gerçek geçmiş barlar çekilecek ve SMC kriterleri test edilecektir.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* BÖLÜM B: BİLİNEN VAKA TESTİ (KNOWN CASES VALIDATION) */}
      {/* ========================================================================= */}
      {activeSection === 'known_cases' && (
        <div className="space-y-6 animate-fade-in">
          {/* User Input Form (Vaka Ekle) */}
          <div className="bg-[#0e121b] border border-[#1b2232] rounded-2xl p-6 shadow-xl">
            <h3 className="text-sm font-bold text-slate-200 font-mono mb-4 flex items-center space-x-2">
              <Plus className="w-4 h-4 text-amber-400" />
              <span>Yeni Doğrulama Vakası Ekle</span>
            </h3>

            <form onSubmit={handleAddKnownCase} className="grid grid-cols-1 md:grid-cols-5 gap-4 text-xs font-mono">
              <div>
                <label className="text-slate-400 block mb-1">Varlık Sembolü *</label>
                <input
                  type="text"
                  placeholder="BTCUSDT, NVDA, THYAO.IS"
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value)}
                  className="w-full bg-[#121622] border border-[#1f283d] rounded-xl px-3 py-2 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Beklenen Yön *</label>
                <select
                  value={newDirection}
                  onChange={(e: any) => setNewDirection(e.target.value)}
                  className="w-full bg-[#121622] border border-[#1f283d] rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="LONG">LONG (Alış Kurulumu)</option>
                  <option value="SHORT">SHORT (Satış Kurulumu)</option>
                  <option value="NONE">NONE (Kontrol Vakası - Sinyal Yok)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Tarih / Başlangıç *</label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full bg-[#121622] border border-[#1f283d] rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Zaman Dilimi</label>
                <select
                  value={newTimeframe}
                  onChange={(e) => setNewTimeframe(e.target.value)}
                  className="w-full bg-[#121622] border border-[#1f283d] rounded-xl px-3 py-2 text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="4h">4 Saatlik (4H - Ana Kurulum)</option>
                  <option value="1d">1 Günlük (1D - Swing)</option>
                  <option value="1h">1 Saatlik (1H - Tetik)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Vaka Notu (Opsiyonel)</label>
                <input
                  type="text"
                  placeholder="Örn: 4H likidite alımı ve CHOCH teyidi"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  className="w-full bg-[#121622] border border-[#1f283d] rounded-xl px-3 py-2 text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="md:col-span-5 flex justify-end">
                <button
                  type="submit"
                  disabled={isAddingCase}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold flex items-center space-x-2 transition-all shadow-lg shadow-amber-500/20"
                >
                  <Plus className="w-4 h-4" />
                  <span>Vakayı Kaydet & Listeye Ekle</span>
                </button>
              </div>
            </form>
          </div>

          {/* Registered Known Cases Table */}
          <div className="bg-[#0e121b] border border-[#1b2232] rounded-2xl overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-[#1b2232] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-200 font-mono flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Kayıtlı Doğrulama Vakaları ({knownCases.length} Vaka)</span>
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  Sistemin gözle doğrulanmış geçmiş kırılımları bulup bulamadığını denetlemek için kullanılır.
                </p>
              </div>

              <button
                onClick={handleRunKnownCasesValidation}
                disabled={isValidatingCases || knownCases.length === 0}
                className={`px-5 py-2.5 rounded-xl text-xs font-mono font-bold flex items-center space-x-2 transition-all shadow-lg ${
                  isValidatingCases
                    ? 'bg-amber-600 text-black cursor-not-allowed opacity-80'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-emerald-500/20'
                }`}
              >
                <Play className={`w-3.5 h-3.5 ${isValidatingCases ? 'animate-spin' : 'fill-current'}`} />
                <span>{isValidatingCases ? 'Vakalar Doğrulanıyor...' : 'Tüm Vakaları Doğrula (Run Validation)'}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-[#121622] text-slate-400 text-[11px] uppercase border-b border-[#1b2232]">
                  <tr>
                    <th className="px-6 py-3">Sembol</th>
                    <th className="px-6 py-3">Beklenen Yön</th>
                    <th className="px-6 py-3">Tarih</th>
                    <th className="px-6 py-3">Zaman Dilimi</th>
                    <th className="px-6 py-3">Kullanıcı Notu</th>
                    <th className="px-6 py-3 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#171d2b]">
                  {knownCases.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                        Henüz kayıtlı vaka yok. Yukarıdaki formdan ekleyebilirsiniz.
                      </td>
                    </tr>
                  ) : (
                    knownCases.map((kc) => (
                      <tr key={kc.id} className="hover:bg-[#131824] transition-colors">
                        <td className="px-6 py-3.5 font-bold text-slate-100">{kc.symbol}</td>
                        <td className="px-6 py-3.5">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            kc.expected_direction === 'LONG'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : kc.expected_direction === 'SHORT'
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                          }`}>
                            {kc.expected_direction}
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-slate-300">{kc.expected_signal_window_start}</td>
                        <td className="px-6 py-3.5 text-slate-400 uppercase">{kc.timeframe || '4h'}</td>
                        <td className="px-6 py-3.5 text-slate-400 max-w-xs truncate">{kc.user_note || '-'}</td>
                        <td className="px-6 py-3.5 text-right">
                          <button
                            onClick={() => handleDeleteKnownCase(kc.id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all"
                            title="Vakayı Sil"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Validation Results Display (Madde 3 & 4 Kriter Matrisi) */}
          {caseResults.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-200 font-mono flex items-center space-x-2">
                  <Activity className="w-4 h-4 text-amber-400" />
                  <span>Doğrulama Sonuçları ve 4 Kriter Matrisi</span>
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  {caseResults.filter(c => c.classification === 'CAUGHT' || c.classification === 'CORRECT_REJECTION').length} / {caseResults.length} Başarılı
                </span>
              </div>

              <div className="space-y-3">
                {caseResults.map((cr, idx) => {
                  const isExpanded = expandedCaseIdx === idx;
                  return (
                    <div
                      key={idx}
                      className="bg-[#0e121b] border border-[#1b2232] rounded-2xl overflow-hidden shadow-lg transition-all"
                    >
                      {/* Case Header Card */}
                      <div
                        onClick={() => setExpandedCaseIdx(isExpanded ? null : idx)}
                        className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-[#131824]"
                      >
                        <div className="flex items-center space-x-3 font-mono">
                          <span className="p-1.5 rounded-lg bg-[#182030] text-slate-300">
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </span>
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="text-sm font-bold text-slate-100">{cr.symbol}</span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                cr.expected_direction === 'LONG'
                                  ? 'bg-emerald-500/10 text-emerald-400'
                                  : cr.expected_direction === 'SHORT'
                                  ? 'bg-rose-500/10 text-rose-400'
                                  : 'bg-sky-500/10 text-sky-400'
                              }`}>
                                Beklenen: {cr.expected_direction}
                              </span>
                              <span className="text-slate-500 text-xs">• {cr.expected_signal_window_start}</span>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedVisualSymbol(cr.symbol);
                                }}
                                className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px] font-mono flex items-center gap-1 transition-all"
                                title="Grafik ve Kırılım Röntgeni"
                              >
                                <BarChart2 className="w-3 h-3 text-amber-400" />
                                <span>Grafik Röntgeni</span>
                              </button>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{cr.user_note}</div>
                          </div>
                        </div>

                        {/* Status Badge */}
                        <div className="font-mono text-xs self-start sm:self-auto">
                          {cr.classification === 'CAUGHT' && (
                            <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold flex items-center space-x-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Bulundu (4/4 Kriter)</span>
                            </span>
                          )}
                          {cr.classification === 'MISSING_1' && (
                            <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold flex items-center space-x-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                              <span>Kaçırıldı (Tek Kriter Eksik: {cr.missing_criterion_name})</span>
                            </span>
                          )}
                          {cr.classification === 'MISSING_MULTIPLE' && (
                            <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 font-bold flex items-center space-x-1.5">
                              <XCircle className="w-3.5 h-3.5 text-rose-400" />
                              <span>Kaçırıldı ({cr.missed_count} Kriter Eksik)</span>
                            </span>
                          )}
                          {cr.classification === 'CORRECT_REJECTION' && (
                            <span className="px-3 py-1.5 rounded-xl bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold flex items-center space-x-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                              <span>Doğru Pas (NONE - Gürültü Engellendi)</span>
                            </span>
                          )}
                          {cr.classification === 'FALSE_POSITIVE' && (
                            <span className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/50 font-bold flex items-center space-x-1.5 animate-pulse">
                              <XCircle className="w-3.5 h-3.5 text-rose-400" />
                              <span>Hatalı Sinyal (Yanlış Pozitif)</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Expanded 4 Criteria Dissection */}
                      {isExpanded && (
                        <div className="px-6 py-4 bg-[#090c12] border-t border-[#1b2232] space-y-4 font-mono text-xs">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Kriter 1: Yapısal Kırılım */}
                            <div className={`p-3 rounded-xl border ${
                              cr.details.structureBreak.passed
                                ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/5 border-rose-500/20 text-rose-300'
                            }`}>
                              <div className="flex items-center space-x-2 font-bold mb-1">
                                {cr.details.structureBreak.passed ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                                <span>1. Yapısal Kırılım (CHOCH - Gövde Kapanışlı)</span>
                              </div>
                              <p className="text-[11px] text-slate-300/90 leading-relaxed">
                                {cr.details.structureBreak.text}
                              </p>
                            </div>

                            {/* Kriter 2: Likidite Alımı */}
                            <div className={`p-3 rounded-xl border ${
                              cr.details.liquiditySweep.passed
                                ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/5 border-rose-500/20 text-rose-300'
                            }`}>
                              <div className="flex items-center space-x-2 font-bold mb-1">
                                {cr.details.liquiditySweep.passed ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                                <span>2. Likidite Alımı (Sweep)</span>
                              </div>
                              <p className="text-[11px] text-slate-300/90 leading-relaxed">
                                {cr.details.liquiditySweep.text}
                              </p>
                            </div>

                            {/* Kriter 3: RSI Momentum */}
                            <div className={`p-3 rounded-xl border ${
                              cr.details.rsiTrigger.passed
                                ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/5 border-rose-500/20 text-rose-300'
                            }`}>
                              <div className="flex items-center space-x-2 font-bold mb-1">
                                {cr.details.rsiTrigger.passed ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                                <span>3. RSI Tetikleyicisi (Uyumsuzluk / Trendline)</span>
                              </div>
                              <p className="text-[11px] text-slate-300/90 leading-relaxed">
                                {cr.details.rsiTrigger.text}
                              </p>
                            </div>

                            {/* Kriter 4: MTF Kapısı */}
                            <div className={`p-3 rounded-xl border ${
                              cr.details.mtfGate.passed
                                ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/5 border-rose-500/20 text-rose-300'
                            }`}>
                              <div className="flex items-center space-x-2 font-bold mb-1">
                                {cr.details.mtfGate.passed ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                                <span>4. MTF Kapısı (1W / 1D Bias Uyum)</span>
                              </div>
                              <p className="text-[11px] text-slate-300/90 leading-relaxed">
                                {cr.details.mtfGate.text}
                              </p>
                            </div>
                          </div>

                          <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1 border-t border-[#171e2c]">
                            <span>Bar Zamanı: {new Date(cr.details.dateOfBar).toLocaleString()}</span>
                            <span>Bar Ofseti: {cr.bar_offset_desc}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Section C: Known Cases AI Directive Block */}
              {casesAiDirective && (
                <div className="bg-[#0b0e15] border border-amber-500/30 rounded-2xl p-5 shadow-2xl relative mt-6">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <h4 className="text-xs font-bold text-amber-300 font-mono uppercase tracking-wider">
                        Bölüm C: Geliştirici AI Talimatı (Vaka Doğrulama Tanısı)
                      </h4>
                    </div>
                    <button
                      onClick={() => handleCopyPrompt(casesAiDirective)}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-mono text-xs font-bold flex items-center space-x-1.5 border border-amber-500/40 transition-all"
                    >
                      {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPrompt ? 'Kopyalandı!' : 'Metni Kopyala'}</span>
                    </button>
                  </div>
                  <pre className="p-4 rounded-xl bg-[#07090e] border border-[#171d2b] text-[11px] font-mono text-slate-300 whitespace-pre-wrap overflow-x-auto leading-relaxed max-h-72 scrollbar-thin">
                    {casesAiDirective}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Interactive SMC Visual Chart Modal */}
      {selectedVisualSymbol && (
        <SignalVisualChart
          symbol={selectedVisualSymbol}
          isOpen={!!selectedVisualSymbol}
          onClose={() => setSelectedVisualSymbol(null)}
        />
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { Briefcase, ArrowRight, ShieldCheck, Activity, DollarSign, AlertTriangle, RefreshCw, Zap, BarChart2 } from 'lucide-react';
import { CapitalAllocationReport } from '../types';
import { BacktestPanel } from './BacktestPanel';
import { SignalVisualChart } from './SignalVisualChart';

interface PortfolioAllocationViewProps {
  allocationReport: CapitalAllocationReport | null;
  onRebalanceSuccess?: (newReport: CapitalAllocationReport) => void;
}

export const PortfolioAllocationView: React.FC<PortfolioAllocationViewProps> = ({ 
  allocationReport,
  onRebalanceSuccess
}) => {
  const [isRebalancing, setIsRebalancing] = useState(false);
  const [rebalanceMessage, setRebalanceMessage] = useState<string | null>(null);
  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string | null>(null);

  const handleLiveRebalance = async () => {
    setIsRebalancing(true);
    setRebalanceMessage(null);
    try {
      const res = await fetch('/api/portfolio/rebalance', { method: 'POST' });
      const data = await res.json();
      if (data.success && data.allocationReport) {
        if (onRebalanceSuccess) {
          onRebalanceSuccess(data.allocationReport);
        }
        setRebalanceMessage('✅ Portföy kalıcı veritabanındaki tüm aktif/geçerli sinyaller üzerinden saniyeler içinde başarıyla yeniden dengelendi (Bölüm 22).');
      } else {
        setRebalanceMessage('🚨 Yeniden dengeleme hesaplanamadı.');
      }
    } catch (err: any) {
      setRebalanceMessage(`🚨 Hata: ${err.message || 'Bağlantı hatası'}`);
    } finally {
      setIsRebalancing(false);
    }
  };

  if (!allocationReport) {
    return (
      <div className="p-12 text-center bg-[#0b0e15] border border-[#1b212f] rounded-2xl space-y-4">
        <Briefcase className="w-12 h-12 mx-auto text-slate-600" />
        <h3 className="text-sm font-bold text-slate-200 font-mono">
          Portföy Yönetim Verisi Bekleniyor
        </h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Kalıcı veritabanındaki açık pozisyonlar ve bekleyen sinyaller üzerinden anında hesaplama yapmak için aşağıdaki butonu kullanabilirsiniz.
        </p>
        <button
          onClick={handleLiveRebalance}
          disabled={isRebalancing}
          className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-bold text-xs shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50"
        >
          <Zap className={`w-4 h-4 ${isRebalancing ? 'animate-spin' : ''}`} />
          <span>{isRebalancing ? 'Hesaplanıyor...' : 'Portföyü Canlı Yeniden Dengele (Rebalance Now)'}</span>
        </button>
      </div>
    );
  }

  const { 
    recommendedCashReservePercent, 
    recommendedCashBand, 
    circuitBreakerStatus, 
    currentDrawdownPercent, 
    executiveSummary, 
    rebalanceActions 
  } = allocationReport;

  return (
    <div className="space-y-6">
      {/* Rebalance feedback notification */}
      {rebalanceMessage && (
        <div className="p-3.5 rounded-xl bg-[#10141f] border border-amber-500/30 text-amber-300 font-mono text-xs flex items-center justify-between">
          <span>{rebalanceMessage}</span>
          <button 
            onClick={() => setRebalanceMessage(null)}
            className="text-slate-400 hover:text-slate-200 ml-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* Circuit Breaker Alert */}
      {circuitBreakerStatus !== 'NORMAL' && (
        <div className={`p-4 rounded-xl border flex items-start space-x-3 font-mono text-sm animate-pulse
          ${circuitBreakerStatus === 'REVIEW_MODE' ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-amber-500/10 border-amber-500/30 text-amber-400'}`}>
          <AlertTriangle className="w-5 h-5 flex-shrink-0" />
          <div>
            <h4 className="font-bold mb-1">
              {circuitBreakerStatus === 'REVIEW_MODE' ? 'PORTFÖY İFLAS KORUMA MODU AKTİF (REVIEW MODE)' : 'RİSK KONTROL DEVRE KESİCİSİ AKTİF'}
            </h4>
            <p className="opacity-90">
              Gerçekleşen / Gerçekleşmemiş portföy kaybı (Drawdown) %{currentDrawdownPercent.toFixed(1)} seviyesine ulaştı. 
              {circuitBreakerStatus === 'REVIEW_MODE' ? ' Tüm yeni girişler DURDURULDU. Manuel müdahale bekleniyor.' : ' Yeni girişler geçici olarak askıya alındı.'}
            </p>
          </div>
        </div>
      )}

      {/* Executive Summary Card */}
      <div className="bg-gradient-to-br from-[#0c1018] to-[#07090c] border border-amber-500/20 rounded-2xl p-6 relative overflow-hidden">
        <div className="absolute top-0 right-0 p-32 bg-amber-500/5 rounded-full blur-[100px] pointer-events-none" />
        
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
              <Briefcase className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-mono text-slate-100 tracking-wide">
                YAPAY ZEKA BAŞ MİMARI: PORTFÖY STRATEJİSİ (R03)
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Dünyanın en asimetrik getirilerini kovalayan rasyonel sermaye yönetimi.
              </p>
            </div>
          </div>

          <button
            onClick={handleLiveRebalance}
            disabled={isRebalancing}
            className="flex items-center space-x-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-mono font-bold text-xs shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRebalancing ? 'animate-spin' : ''}`} />
            <span>{isRebalancing ? 'Dengeleniyor...' : 'Portföyü Canlı Yeniden Dengele (Rebalance Now)'}</span>
          </button>
        </div>
        
        <div className="p-4 bg-slate-900/50 rounded-xl border border-slate-800 relative z-10">
          <p className="text-sm text-slate-200 leading-relaxed font-mono">
            {executiveSummary}
          </p>
        </div>
      </div>

      {/* Cash vs Deployed Split */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[#0b0e15] border border-[#1b212f] rounded-2xl p-6 relative">
          <div className="flex items-center space-x-3 mb-6">
            <DollarSign className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-300 font-mono">Makro Nakit Rejimi (Band)</h3>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-4xl font-bold text-emerald-400 font-mono">
              {recommendedCashBand}
            </span>
            <span className="text-xs text-slate-500 font-mono">NAKİTTE BEKLETİLECEK</span>
          </div>
          <div className="mt-4 w-full bg-slate-800 rounded-full h-2">
            <div 
              className="bg-emerald-500 h-2 rounded-full transition-all" 
              style={{ width: `${recommendedCashReservePercent}%` }} 
            />
          </div>
        </div>
        
        <div className="bg-[#0b0e15] border border-[#1b212f] rounded-2xl p-6">
          <div className="flex items-center space-x-3 mb-6">
            <Activity className="w-5 h-5 text-amber-400" />
            <h3 className="text-sm font-bold text-slate-300 font-mono">Tahmini Aktif Risk (Deployed)</h3>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-4xl font-bold text-amber-400 font-mono">
              %{(100 - recommendedCashReservePercent).toFixed(1)}
            </span>
            <span className="text-xs text-slate-500 font-mono">PİYASAYA SÜRÜLDÜ</span>
          </div>
          <div className="mt-4 w-full bg-slate-800 rounded-full h-2">
            <div 
              className="bg-amber-500 h-2 rounded-full transition-all" 
              style={{ width: `${100 - recommendedCashReservePercent}%` }} 
            />
          </div>
        </div>
      </div>

      {/* Rebalance Actions List */}
      <div>
        <h3 className="text-base font-bold font-mono text-slate-100 tracking-wide mb-4 flex items-center">
          <ShieldCheck className="w-5 h-5 mr-2 text-indigo-400" />
          Aksiyon ve Fraksiyonel Sermaye Dağılımı
        </h3>
        
        <div className="grid grid-cols-1 gap-4">
          {rebalanceActions.map((action, idx) => {
            let actionColor = "text-slate-400";
            let actionBg = "bg-slate-900";
            let actionBorder = "border-slate-800";
            
            if (action.action === 'ENTER' || action.action === 'INCREASE') {
              actionColor = "text-emerald-400";
              actionBg = "bg-emerald-500/10";
              actionBorder = "border-emerald-500/20";
            } else if (action.action === 'EXIT' || action.action === 'REDUCE') {
              actionColor = "text-rose-400";
              actionBg = "bg-rose-500/10";
              actionBorder = "border-rose-500/20";
            } else if (action.action === 'SWAP_PROPOSED' || action.action === 'SWAP') {
              actionColor = "text-purple-400";
              actionBg = "bg-purple-500/10";
              actionBorder = "border-purple-500/20";
            } else if (action.action === 'HOLD') {
              actionColor = "text-blue-400";
              actionBg = "bg-blue-500/10";
              actionBorder = "border-blue-500/20";
            }

            return (
              <div key={idx} className={`p-4 rounded-xl border ${actionBorder} bg-[#0b0e15] flex flex-col md:flex-row md:items-center justify-between gap-4`}>
                <div className="flex items-center gap-4 min-w-[200px]">
                  <div className={`px-3 py-1.5 rounded-lg text-xs font-bold font-mono tracking-wider ${actionBg} ${actionColor}`}>
                    {action.action}
                  </div>
                  <div className="font-bold text-lg text-slate-200 font-mono flex items-center gap-2">
                    <span>{action.symbol}</span>
                    <button
                      onClick={() => setSelectedChartSymbol(action.symbol)}
                      title="Grafik & Kırılım Röntgenini Aç"
                      className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-mono flex items-center gap-1 transition-all"
                    >
                      <BarChart2 className="w-3 h-3 text-amber-400" />
                      <span>Grafik</span>
                    </button>
                  </div>
                  
                  {action.swapTargetSymbol && (
                    <>
                      <ArrowRight className="w-4 h-4 text-slate-500" />
                      <div className="font-bold text-lg text-purple-400 font-mono">
                        {action.swapTargetSymbol}
                      </div>
                    </>
                  )}
                </div>
                
                <div className="flex-1 bg-slate-900/50 p-3 rounded-lg border border-slate-800">
                  <p className="text-xs text-slate-300 font-mono leading-relaxed mb-2">
                    {action.rationale}
                  </p>
                  
                  <div className="flex flex-wrap gap-3 mt-2 pt-2 border-t border-slate-800/50">
                     <span className="text-xs text-slate-400 font-mono bg-slate-800/50 px-2 py-1 rounded">
                       Risk Tutarı: <strong className="text-rose-400">%{(action.riskAmountPercent || 0).toFixed(2)}</strong>
                     </span>
                     <span className="text-xs text-slate-400 font-mono bg-slate-800/50 px-2 py-1 rounded">
                       Stop Mesafesi: <strong className="text-slate-300">%{(action.stopDistancePercent || 0).toFixed(1)}</strong>
                     </span>
                  </div>
                </div>
                
                <div className="flex flex-col items-end min-w-[120px] bg-slate-800/30 p-2 rounded-lg border border-slate-800/50">
                  <span className="text-xs text-slate-500 font-mono mb-1">NOTIONAL (HACİM)</span>
                  <span className="text-xl font-bold text-amber-400 font-mono">
                    %{action.notionalAllocationPercent ? action.notionalAllocationPercent.toFixed(1) : (action.targetAllocationPercent || 0).toFixed(1)}
                  </span>
                </div>
              </div>
            );
          })}
          
          {rebalanceActions.length === 0 && (
            <div className="p-8 text-center bg-[#0b0e15] border border-[#1b212f] rounded-xl text-slate-400 font-mono text-sm">
              Mevcut fırsatlar için bir aksiyon kararı alınmadı.
            </div>
          )}
        </div>
      </div>
      
      {/* MADDE 4: BACKTEST TAB */}
      <BacktestPanel />

      {/* Visual Chart & Ground Truth Modal */}
      {selectedChartSymbol && (
        <SignalVisualChart
          symbol={selectedChartSymbol}
          isOpen={!!selectedChartSymbol}
          onClose={() => setSelectedChartSymbol(null)}
        />
      )}
    </div>
  );
};

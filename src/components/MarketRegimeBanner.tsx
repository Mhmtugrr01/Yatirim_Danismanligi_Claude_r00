import React from 'react';
import { Shield, TrendingUp, AlertTriangle, RefreshCw, BarChart2, DollarSign, Layers } from 'lucide-react';
import { MarketRegimeClassification, AssetType } from '../types';

interface MarketRegimeBannerProps {
  regimes: Record<AssetType, MarketRegimeClassification> | null;
  onRefresh: () => void;
  isLoading: boolean;
}

export const MarketRegimeBanner: React.FC<MarketRegimeBannerProps> = ({
  regimes,
  onRefresh,
  isLoading
}) => {
  if (!regimes) return null;

  const assetList: { type: AssetType; title: string; icon: string }[] = [
    { type: 'crypto', title: 'KRİPTO', icon: '🌐' },
    { type: 'us_stock', title: 'ABD BORSALARI', icon: '🇺🇸' },
    { type: 'bist', title: 'BIST 100', icon: '🇹🇷' },
    { type: 'commodity', title: 'ONS ALTIN & EMTİA', icon: '🥇' }
  ];

  const getStageBadgeStyle = (stage: string) => {
    switch (stage) {
      case 'ERKEN_BOGA':
      case 'ORTA_BOGA':
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
      case 'GEC_BOGA_DIKKAT':
        return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
      case 'ZIRVE_TERSINE_DONUS':
      case 'AYI_DUSUS':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/30';
      case 'DIP_TOPARLANMA':
        return 'bg-blue-500/10 text-blue-400 border-blue-500/30';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  };

  return (
    <div className="bg-[#0b0e15] border border-[#1b212f] rounded-2xl p-5 relative overflow-hidden shadow-2xl">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#1b212f]">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
            <Layers className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-sm font-bold font-mono text-slate-100 tracking-wide">
                7 KADEMELİ DİNAMİK PİYASA REJİMİ & NAKİT BANDI (BÖLÜM 25 & FAZ 3)
              </h2>
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono font-bold">
                CANLI MAKRO SENTEZ
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Varlık sınıflarının bağımsız rejim sınıflandırması ve organik sermaye tavanı yönetimi
            </p>
          </div>
        </div>

        <button
          onClick={onRefresh}
          disabled={isLoading}
          className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-[#141824] hover:bg-[#1c2333] border border-[#222b3d] text-slate-300 text-xs font-mono transition-all disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{isLoading ? 'Hesaplanıyor...' : 'Rejimi Yenile'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
        {assetList.map(({ type, title, icon }) => {
          const item = regimes[type];
          if (!item) return null;

          return (
            <div
              key={type}
              className="bg-[#0e121b] border border-[#1e2638] hover:border-amber-500/30 rounded-xl p-3.5 flex flex-col justify-between transition-all"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-2">
                    <span className="text-base">{icon}</span>
                    <span className="text-xs font-bold font-mono text-slate-300 tracking-wider">
                      {title}
                    </span>
                  </div>
                  <span className="text-xs font-bold font-mono text-amber-400">
                    %{item.score}
                  </span>
                </div>

                <div className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-bold text-center mb-3 ${getStageBadgeStyle(item.stage)}`}>
                  {item.stageTitleTr}
                </div>

                <p className="text-[11px] text-slate-400 font-mono line-clamp-2 leading-relaxed mb-3">
                  {item.executiveRationaleTr}
                </p>
              </div>

              <div className="pt-2 border-t border-[#182030] space-y-1.5 text-[11px] font-mono">
                <div className="grid grid-cols-2 gap-1 mb-2 text-[10px]">
                  <div className="bg-[#141824] p-1.5 rounded flex justify-between items-center border border-[#1b212f]">
                    <span className="text-slate-500">Genişlik</span>
                    <span className="font-bold text-amber-400">%{item.factors?.marketBreadth ?? 50}</span>
                  </div>
                  <div className="bg-[#141824] p-1.5 rounded flex justify-between items-center border border-[#1b212f]">
                    <span className="text-slate-500">RSI</span>
                    <span className="font-bold text-blue-400">{item.factors?.momentumRsi !== undefined ? item.factors.momentumRsi.toFixed(1) : '50.0'}</span>
                  </div>
                  <div className="bg-[#141824] p-1.5 rounded flex justify-between items-center border border-[#1b212f]">
                    <span className="text-slate-500">SMA200</span>
                    <span className={`font-bold ${item.factors?.trendSMA200 === 'ABOVE' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {item.factors?.trendSMA200 === 'ABOVE' ? 'ÜZERİ' : 'ALTI'}
                    </span>
                  </div>
                  <div className="bg-[#141824] p-1.5 rounded flex justify-between items-center border border-[#1b212f]">
                    <span className="text-slate-500">Makro</span>
                    <span className={`font-bold ${item.factors?.macroHealth === 'BULLISH' ? 'text-emerald-400' : item.factors?.macroHealth === 'BEARISH' ? 'text-rose-400' : 'text-slate-400'}`}>
                      {item.factors?.macroHealth === 'BULLISH' ? 'POZ' : item.factors?.macroHealth === 'BEARISH' ? 'NEG' : 'NÖTR'}
                    </span>
                  </div>
                  <div className="bg-[#141824] p-1.5 rounded flex justify-between items-center border border-[#1b212f] col-span-2">
                    <span className="text-slate-500">Volatilite (VIX) Riski</span>
                    <span className={`font-bold ${item.factors?.volatilityRisk === 'LOW' ? 'text-emerald-400' : item.factors?.volatilityRisk === 'PANIC' ? 'text-rose-500 animate-pulse' : 'text-amber-400'}`}>
                      {item.factors?.volatilityRisk || 'LOW'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-slate-400 pt-1 border-t border-[#1b212f]/50">
                  <span className="flex items-center">
                    <DollarSign className="w-3 h-3 text-emerald-400 mr-1" />
                    Nakit Bandı:
                  </span>
                  <span className="font-bold text-emerald-400">
                    {item.recommendedCashBand}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center">
                    <Shield className="w-3 h-3 text-indigo-400 mr-1" />
                    İşlem İzni:
                  </span>
                  <span className="space-x-1.5 font-bold">
                    <span className={item.longAllowed ? 'text-emerald-400' : 'text-slate-500'}>
                      L:{item.longAllowed ? '✓' : '✗'}
                    </span>
                    <span className={item.shortAllowed ? 'text-rose-400' : 'text-slate-500'}>
                      S:{item.shortAllowed ? '✓' : '✗'}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

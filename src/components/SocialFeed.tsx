import React, { useState } from 'react';
import { Radio, ShieldCheck, XCircle, CheckCircle2, AlertTriangle, TrendingUp, TrendingDown, Award, Sparkles, Search, Layers, Trophy } from 'lucide-react';
import { SocialIntelligenceItem } from '../types';

interface SocialFeedProps {
  analysts: SocialIntelligenceItem[];
  onOpenOracleDeepDive?: (symbol: string) => void;
}

export const SocialFeed: React.FC<SocialFeedProps> = ({ analysts, onOpenOracleDeepDive }) => {
  const [selectedTier, setSelectedTier] = useState<'ALL' | 'SUPER_LEAGUE' | 'PROMOTED' | 'RELEGATED'>('ALL');

  const filteredAnalysts = analysts.filter(item => {
    if (selectedTier === 'ALL') return true;
    return item.leagueTier === selectedTier;
  });

  const getTierBadge = (tier?: 'SUPER_LEAGUE' | 'PROMOTED' | 'RELEGATED') => {
    switch (tier) {
      case 'SUPER_LEAGUE':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono font-bold flex items-center space-x-1">
            <Trophy className="w-3 h-3 text-amber-400" />
            <span>SÜPER LİG (A+)</span>
          </span>
        );
      case 'PROMOTED':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono font-semibold flex items-center space-x-1">
            <TrendingUp className="w-3 h-3 text-sky-400" />
            <span>YÜKSELİŞTE</span>
          </span>
        );
      case 'RELEGATED':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono flex items-center space-x-1">
            <AlertTriangle className="w-3 h-3 text-rose-400" />
            <span>DÜŞME HATTI</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#0e111a] border border-[#1e2434] rounded-2xl p-6 shadow-lg space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center">
              <Radio className="w-5 h-5 text-purple-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100 font-mono tracking-wide flex items-center space-x-2">
                <span>KURUMSAL PİYASA İSTİHBARATI & HABER AKIŞI (BÖLÜM 6)</span>
                <span className="text-[10px] font-sans font-normal px-2 py-0.5 bg-purple-950/60 border border-purple-800/60 text-purple-300 rounded-full">
                  Canlı Finans Basını & API
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Bloomberg, Reuters, CNBC, MT Newswires ve borsa veri akışları taranır; haber güvenilirliği ve piyasa momentumu ölçülür. Öneriler OLYMPUS SMC motorundan geçmeden yayınlanmaz.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <div className="flex p-1 rounded-lg bg-[#07090e] border border-slate-800 text-xs font-mono">
              <button
                onClick={() => setSelectedTier('ALL')}
                className={`px-3 py-1 rounded transition-all ${
                  selectedTier === 'ALL' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tümü ({analysts.length})
              </button>
              <button
                onClick={() => setSelectedTier('SUPER_LEAGUE')}
                className={`px-3 py-1 rounded transition-all ${
                  selectedTier === 'SUPER_LEAGUE' ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tier-1 Kaynaklar ({analysts.filter(a => a.leagueTier === 'SUPER_LEAGUE').length})
              </button>
              <button
                onClick={() => setSelectedTier('PROMOTED')}
                className={`px-3 py-1 rounded transition-all ${
                  selectedTier === 'PROMOTED' ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Doğrulananlar ({analysts.filter(a => a.leagueTier === 'PROMOTED').length})
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Analyst Super League Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredAnalysts.map((item) => {
          const isApproved = item.systemVerdict === 'APPROVED_QUALIFIED';
          const isLong = item.direction === 'LONG';

          return (
            <div
              key={item.id}
              className="bg-[#0c0f16] border border-[#1d2230] hover:border-slate-700 rounded-xl p-5 shadow-xl flex flex-col justify-between space-y-4 transition-all"
            >
              <div>
                {/* Publisher Header & Ranking */}
                <div className="flex items-center justify-between pb-3 border-b border-[#181d27]">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-center font-mono font-bold text-sm text-indigo-300">
                      {item.recommendedAsset.slice(0, 3)}
                    </div>

                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="font-bold text-sm text-slate-100">{item.analyst}</span>
                        {getTierBadge(item.leagueTier)}
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center space-x-2 mt-0.5">
                        <span className="font-mono text-slate-400">{item.handle}</span>
                        <span>•</span>
                        <span>Doğrulanmış İşlem: <strong className="text-slate-200 font-mono">{item.verifiedCallsCount !== undefined ? item.verifiedCallsCount + '+' : 'Doğrulanıyor...'}</strong></span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] font-mono text-slate-400">Güven Skoru</div>
                    <div className="text-sm font-bold font-mono text-amber-400">%{item.trackRecordScore}</div>
                  </div>
                </div>

                {/* Accuracy Metrics Bar */}
                <div className="grid grid-cols-2 gap-2 my-3 p-2.5 rounded-lg bg-[#07090e] border border-[#161a24] text-[11px] font-mono">
                  <div>
                    <span className="text-slate-400 block text-[10px]">3 AYLIK WIN-RATE</span>
                    <span className="text-emerald-400 font-bold">%{item.threeMonthWinRate}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">SON 5 ÇAĞRI İSABETİ</span>
                    <span className="text-sky-400 font-bold">{item.recentAccuracy !== undefined ? `%${item.recentAccuracy}` : 'Hesaplanıyor'}</span>
                  </div>
                </div>

                {/* Active Recommendation & Live Price Progress */}
                <div className="p-3 rounded-lg bg-[#07090e] border border-[#161a24] text-xs text-slate-300 font-mono space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-bold text-xs">
                        {item.recommendedAsset}
                      </span>
                      <span className={`font-semibold ${isLong ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {item.direction}
                      </span>
                    </div>

                    {item.pricePerformancePct !== undefined && (
                      <div className={`text-[11px] font-bold ${item.pricePerformancePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        Getiri: {item.pricePerformancePct >= 0 ? '+' : ''}{item.pricePerformancePct}%
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10.5px] text-slate-400 pt-1 border-t border-slate-800/60">
                    <div>Öneri Fiyatı: <strong className="text-slate-200">${item.priceAtCall || item.targetPrice}</strong></div>
                    <div>Canlı Fiyat: <strong className="text-slate-200">${item.currentPriceNow || item.targetPrice}</strong></div>
                  </div>

                  <p className="text-slate-400 text-[11px] italic mt-1 leading-relaxed line-clamp-2">
                    {item.postSnippet}
                  </p>
                </div>
              </div>

              {/* OLYMPUS Quant Engine Audit Decision & Action */}
              <div className="space-y-2">
                <div className={`p-2.5 rounded-lg border text-xs ${
                  isApproved
                    ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
                    : 'bg-amber-950/20 border-amber-800/40 text-amber-300'
                }`}>
                  <div className="flex items-center space-x-1.5 font-bold font-mono text-[11px] mb-0.5">
                    {isApproved ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>SMC QUANT TESTİ: UYUMLU & TEYİTLİ (A+)</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>SMC QUANT TESTİ: 4H FVG TEYİDİ BEKLENİYOR</span>
                      </>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-300 leading-snug">
                    {item.verdictNote}
                  </p>
                </div>

                {onOpenOracleDeepDive && (
                  <button
                    onClick={() => onOpenOracleDeepDive(item.recommendedAsset)}
                    className="w-full flex items-center justify-center space-x-1.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-mono text-slate-300 transition-all"
                  >
                    <Search className="w-3 h-3 text-slate-400" />
                    <span>{item.recommendedAsset} için Oracle SMC İncelemesi Başlat</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};


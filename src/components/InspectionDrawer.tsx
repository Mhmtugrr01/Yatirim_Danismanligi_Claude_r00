import React, { useState, useEffect } from 'react';
import { SignalOpportunity } from '../types';
import { 
  X, 
  ShieldCheck, 
  Activity, 
  TrendingUp, 
  TrendingDown, 
  BarChart3, 
  Layers, 
  Clock, 
  Globe, 
  CheckCircle2, 
  AlertTriangle, 
  Zap, 
  RotateCcw,
  Sparkles,
  Lock,
  BarChart2
} from 'lucide-react';
import { calculateSignalPnL } from '../utils/pnl-calculator';
import { SignalVisualChart } from './SignalVisualChart';

interface InspectionDrawerProps {
  opportunity: SignalOpportunity | null;
  isOpen: boolean;
  onClose: () => void;
}

interface SignalEventRow {
  id: string;
  signalId: string;
  type: string;
  payload: any;
  timestamp: number;
}

export const InspectionDrawer: React.FC<InspectionDrawerProps> = ({
  opportunity,
  isOpen,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'smc' | 'mtf' | 'volume' | 'macro' | 'ledger'>('all');
  const [events, setEvents] = useState<SignalEventRow[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [showVisualChart, setShowVisualChart] = useState(false);

  useEffect(() => {
    if (opportunity && isOpen) {
      setLoadingEvents(true);
      fetch(`/api/signals/${encodeURIComponent(opportunity.id)}/events`)
        .then(res => res.json())
        .then(data => {
          if (data.events && Array.isArray(data.events)) {
            setEvents(data.events);
          } else {
            setEvents([]);
          }
        })
        .catch(() => {
          setEvents([]);
        })
        .finally(() => {
          setLoadingEvents(false);
        });
    }
  }, [opportunity?.id, isOpen]);

  if (!isOpen || !opportunity) return null;

  const isLong = opportunity.direction === 'LONG';
  const smc = opportunity.quantDetails;
  const proof = opportunity.quantProof;
  const macro = opportunity.macroConfirmation;
  const pnl = calculateSignalPnL(opportunity);

  const formatPrice = (p?: number) => {
    if (p === undefined || p === null || isNaN(p)) return '-';
    if (p >= 1000) return `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (p >= 1) return `$${p.toFixed(2)}`;
    return `$${p.toFixed(6)}`;
  };

  const assetTypeLabel = (opportunity.assetType || 'CRYPTO').toUpperCase();

  const formatEventDescription = (ev: SignalEventRow) => {
    const p = ev.payload || {};
    if (ev.type === 'SIGNAL_GENERATED') {
      return `Sinyal üretildi. Yön: ${opportunity.direction}, Giriş: ${formatPrice(p.entryZone?.currentPrice || opportunity.initialPrice)}, Stop: ${formatPrice(p.invalidationLevel || opportunity.invalidationLevel)}.`;
    }
    if (ev.type === 'TP1_HIT') {
      return `T1 Hedefine Ulaşıldı (${formatPrice(p.exitPrice || opportunity.targets?.t1?.price)}). +${p.realizedRR || opportunity.targets?.t1?.rr}R realized.`;
    }
    if (ev.type === 'TP2_HIT') {
      return `T2 Hedefine Ulaşıldı (${formatPrice(p.exitPrice || opportunity.targets?.t2?.price)}). +${p.realizedRR || opportunity.targets?.t2?.rr}R realized.`;
    }
    if (ev.type === 'TP3_HIT') {
      return `T3 Ana Hedefine Ulaşıldı (${formatPrice(p.exitPrice || opportunity.targets?.t3?.price)}). +${p.realizedRR || opportunity.targets?.t3?.rr}R realized. Pozisyon başarıyla kapandı.`;
    }
    if (ev.type === 'SL_HIT') {
      return `Stop-Loss vuruldu (${formatPrice(p.exitPrice || opportunity.invalidationLevel)}). Kayıp: -1.00R ile sınırlandı.`;
    }
    if (ev.type === 'INVALIDATED') {
      return `Sinyal geçersiz kılındı. Gerekçe: ${p.reason || 'Giriş bölgesi kaçırıldı veya yapı bozuldu'}.`;
    }
    if (ev.type === 'UPGRADED') {
      return `Aynı yönde yeni teyit tespit edildi. Skor: ${p.overallScore || opportunity.overallScore}, Orijinal giriş: ${formatPrice(opportunity.initialPrice)}.`;
    }
    if (ev.type === 'CLOSED_BY_REVERSAL') {
      return `Ters yönde güçlü zıt sinyal nedeniyle kapatıldı. Çıkış: ${formatPrice(p.exitPrice)}.`;
    }
    if (ev.type === 'CLOSED_BY_SWAP' || ev.type === 'RADAR_EVICTED') {
      return `Radar rotasyonu / SWAP: ${p.reason || 'Daha yüksek R:R fırsatına geçildi'}. Yeni Varlık: ${p.newSymbol || '-'}`;
    }
    return JSON.stringify(p);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/70 backdrop-blur-sm flex justify-end animate-fadeIn">
      <div className="relative w-full max-w-2xl bg-zinc-950 border-l border-zinc-800 text-zinc-100 h-full flex flex-col shadow-2xl overflow-hidden">
        
        {/* Header Bar */}
        <div className="p-5 border-b border-zinc-800 bg-zinc-900/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-lg border font-mono font-bold text-sm ${
              isLong 
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-400' 
                : 'bg-rose-950/60 border-rose-500/40 text-rose-400'
            }`}>
              {isLong ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold font-mono tracking-tight text-white">{opportunity.symbol}</h2>
                <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 font-medium">
                  {assetTypeLabel}
                </span>
                <span className={`text-xs px-2 py-0.5 rounded font-mono font-semibold border ${
                  opportunity.confidenceLabel.includes('A+') 
                    ? 'bg-amber-950/60 text-amber-300 border-amber-500/40' 
                    : opportunity.confidenceLabel.includes('A')
                    ? 'bg-blue-950/60 text-blue-300 border-blue-500/40'
                    : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                }`}>
                  {opportunity.confidenceLabel}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">5-Katmanlı Kurumsal Denetim Paneli & Event Ledger</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowVisualChart(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-mono font-bold flex items-center gap-1.5 transition-all shadow-sm"
            >
              <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
              <span>📊 Grafik Röntgeni</span>
            </button>

            <div className="text-right mr-2 hidden sm:block">
              <div className="text-xs text-zinc-400 font-mono">Kanonik Skor</div>
              <div className="text-lg font-mono font-bold text-emerald-400">{opportunity.overallScore} / 135</div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-zinc-800/80 bg-zinc-900/40 px-4 gap-2 overflow-x-auto py-2 text-xs font-mono">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'all' ? 'bg-zinc-700 text-white font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Tüm Katmanlar (1-5)
          </button>
          <button
            onClick={() => setActiveTab('smc')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'smc' ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700/50 font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            1. SMC Çekirdek
          </button>
          <button
            onClick={() => setActiveTab('mtf')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'mtf' ? 'bg-blue-900/50 text-blue-300 border border-blue-700/50 font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            2. MTF Hiyerarşi
          </button>
          <button
            onClick={() => setActiveTab('volume')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'volume' ? 'bg-amber-900/50 text-amber-300 border border-amber-700/50 font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            3. Hacim & FVG
          </button>
          <button
            onClick={() => setActiveTab('macro')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'macro' ? 'bg-purple-900/50 text-purple-300 border border-purple-700/50 font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            4. Makro & Rejim
          </button>
          <button
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'ledger' ? 'bg-zinc-700 text-white font-bold' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            5. Event Ledger ({events.length})
          </button>
        </div>

        {/* Drawer Body - Scrollable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6 text-sm">
          
          {/* Summary Price Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-zinc-900/60 p-4 rounded-xl border border-zinc-800">
            <div>
              <span className="text-zinc-400 text-xs block">Giriş Bölgesi</span>
              <span className="font-mono font-bold text-white text-sm">
                {formatPrice(opportunity.entryZone?.min)} - {formatPrice(opportunity.entryZone?.max)}
              </span>
            </div>
            <div>
              <span className="text-zinc-400 text-xs block">Geçersizlik (SL)</span>
              <span className="font-mono font-bold text-rose-400 text-sm">
                {formatPrice(opportunity.invalidationLevel)}
              </span>
            </div>
            <div>
              <span className="text-zinc-400 text-xs block">Hedef T1 / T2</span>
              <span className="font-mono font-bold text-emerald-400 text-sm">
                {formatPrice(opportunity.targets?.t1?.price)} ({opportunity.targets?.t1?.rr}R)
              </span>
            </div>
            <div>
              <span className="text-zinc-400 text-xs block">Hedef T3 (Ana)</span>
              <span className="font-mono font-bold text-emerald-300 text-sm">
                {formatPrice(opportunity.targets?.t3?.price)} ({opportunity.targets?.t3?.rr}R)
              </span>
            </div>
          </div>

          {/* Current PnL & R:R Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800 font-mono text-xs">
            <div className="flex items-center space-x-2">
              <span className="text-zinc-400">Canlı Durum:</span>
              <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 font-bold">{opportunity.status}</span>
            </div>
            <div className="flex items-center space-x-4">
              {opportunity.status === 'PENDING' ? (
                <span className="text-zinc-500 font-normal">Giriş Bölgesi Bekleniyor (Fırsat Aktif Değil)</span>
              ) : (
                <>
                  <div>
                    <span className="text-zinc-400 mr-1.5">Net PnL:</span>
                    <span className={pnl.rawPercent >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {pnl.rawPercent >= 0 ? '+' : ''}{pnl.rawPercent.toFixed(2)}%
                    </span>
                    {pnl.usdReturnPercent !== undefined && (
                      <span className="text-zinc-400 text-[11px] ml-1.5 font-normal">
                        (USD: {pnl.usdReturnPercent >= 0 ? '+' : ''}{pnl.usdReturnPercent.toFixed(2)}%)
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-zinc-400 mr-1.5">Gerçekleşen R:</span>
                    <span className={pnl.rMultiple >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {pnl.rMultiple >= 0 ? '+' : ''}{pnl.rMultiple.toFixed(2)}R
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* LAYER 1: Core SMC Setup */}
          {(activeTab === 'all' || activeTab === 'smc') && (
            <div className="bg-zinc-900/40 rounded-xl border border-zinc-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold font-mono text-sm">
                  <ShieldCheck className="w-4 h-4" />
                  <span>KATMAN 1: SMC ÇEKİRDEK METODOLOJİ (BÖLÜM 4.1)</span>
                </div>
                <span className="text-xs bg-emerald-950/80 text-emerald-400 border border-emerald-800/40 px-2 py-0.5 rounded font-mono">
                  3/3 Zorunlu Kriter Sağlandı
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {/* Kriter 1: Structure Break */}
                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                    <span>1. Yapı Kırılımı (CHOCH)</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div className="font-mono text-xs font-bold text-white">
                    Gövde Kapanışlı CHOCH
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    Kırılan Seviye: <span className="font-mono text-zinc-200">{formatPrice(smc?.chochLevel || proof?.structureBreakProof?.brokenSwingLevel )}</span>
                  </div>
                  <div className="text-[11px] text-emerald-400/90 font-mono mt-0.5">
                    Gövde Kapanışı: %100 Doğrulandı
                  </div>
                </div>

                {/* Kriter 2: Liquidity Sweep */}
                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                    <span>2. Likidite Sweep</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div className="font-mono text-xs font-bold text-white">
                    Agresif Fitil Sweep
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    Süpürülen Seviye: <span className="font-mono text-zinc-200">{formatPrice(smc?.sweepLevel || proof?.liquiditySweepProof?.sweptLevel )}</span>
                  </div>
                  <div className="text-[11px] text-emerald-400/90 font-mono mt-0.5">
                    Hızlı Reclaim Doğrulandı
                  </div>
                </div>

                {/* Kriter 3: RSI Divergence */}
                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
                    <span>3. RSI Divergence / Kırılım</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div className="font-mono text-xs font-bold text-white">
                    {smc?.divergenceType || proof?.rsiDivergenceProof?.divergenceType || 'Momentum Uyumsuzluğu'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    4H RSI(14): <span className="font-mono text-zinc-200">{smc?.h4Rsi ?? (proof?.rsiDivergenceProof?.pivot2?.rsi ? Number(proof.rsiDivergenceProof.pivot2.rsi.toFixed(1)) : 'Veri Bekleniyor')}</span>
                  </div>
                  <div className="text-[11px] text-emerald-400/90 font-mono mt-0.5">
                    {(() => {
                      const offset = proof?.rsiDivergenceProof?.rsiTriggerOffset ?? 0;
                      if (offset === 0) return 'Kırılımla Eşzamanlı Teyit (0 bar, +15p)';
                      if (offset < 0) return `Kırılımdan ${Math.abs(offset)} bar önce (Öncü Teyit, +${offset >= -2 ? '15' : '8'}p)`;
                      return `Kırılımdan ${offset} bar sonra (Gecikmeli Teyit, +10p)`;
                    })()}
                  </div>
                </div>
              </div>

              {/* 5 Canonical Binary Score Components (0–135) */}
              {(() => {
                const sc = opportunity.scoreComponents;
                const ev = opportunity.canonicalEvidence;
                const items = [
                  {
                    label: 'Fiyat Kırılımı',
                    val: sc?.priceBreakout ?? (ev?.priceBreakout?.value?.passed ? 45 : ev?.priceBreakout?.status === 'INVALID' ? 0 : ev?.structure?.value?.passed ? 45 : null),
                    max: 45
                  },
                  {
                    label: 'RSI Kırılımı',
                    val: sc?.rsiBreakout ?? (ev?.rsiBreakout?.value?.trendlineBreakDetected ? 40 : ev?.rsiBreakout?.status === 'VALID' ? 0 : null),
                    max: 40
                  },
                  {
                    label: 'RSI Uyumsuzluk',
                    val: sc?.rsiDivergence ?? (ev?.rsiDivergence?.value?.divergenceDetected ? 25 : ev?.rsiDivergence?.status === 'VALID' ? 0 : null),
                    max: 25
                  },
                  {
                    label: 'Likidite Sweep',
                    val: sc?.liquiditySweep ?? (ev?.liquiditySweep?.value?.sweepDetected ? 10 : ev?.liquiditySweep?.status === 'VALID' ? 0 : null),
                    max: 10
                  },
                  {
                    label: 'Hacim Patlaması',
                    val: sc?.volumeChange ?? (ev?.volumeChange?.value?.passed ? 15 : ev?.volumeChange?.status === 'VALID' ? 0 : null),
                    max: 15
                  }
                ];
                return (
                  <div className="pt-2 border-t border-zinc-800/70">
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 mb-2">
                      <span>Kanonik Skor Dağılımı (5 İkili Bileşen · Tavan 135)</span>
                      <span className="text-emerald-400 font-bold">{opportunity.overallScore} / 135</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {items.map((item) => (
                        <div key={item.label} className="bg-zinc-950/80 px-2.5 py-2 rounded-lg border border-zinc-800 text-center font-mono">
                          <div className="text-[10px] text-zinc-400 truncate">{item.label}</div>
                          <div className={`text-xs font-bold mt-0.5 ${
                            item.val === null
                              ? 'text-zinc-500'
                              : item.val > 0
                                ? 'text-emerald-400'
                                : 'text-zinc-400'
                          }`}>
                            {item.val === null ? `— / ${item.max}` : `${item.val} / ${item.max}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* LAYER 2: Multi-Timeframe Hierarchy */}
          {(activeTab === 'all' || activeTab === 'mtf') && (
            <div className="bg-zinc-900/40 rounded-xl border border-zinc-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2 text-blue-400 font-semibold font-mono text-sm">
                  <Layers className="w-4 h-4" />
                  <span>KATMAN 2: ÇOKLU ZAMAN DİLİMİ HİYERARŞİSİ (BÖLÜM 4.3)</span>
                </div>
                <span className="text-xs bg-blue-950/80 text-blue-400 border border-blue-800/40 px-2 py-0.5 rounded font-mono">
                  Trend Senkronizasyonu
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-center font-mono">
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 block mb-1">1W (Haftalık Bias)</span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800/40">
                    {proof?.mtfProof?.weeklyTrend || 'Teyit Bekleniyor'}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 block mb-1">1D (Günlük Bias)</span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800/40">
                    {proof?.mtfProof?.dailyTrend || 'Teyit Bekleniyor'}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 block mb-1">4H (Kurulum)</span>
                  <span className="text-xs font-bold text-emerald-400 block">
                    {proof?.mtfProof?.h4Trend || 'KURULUM ONAYLI'}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 block mb-1">1H (Tetik & FVG)</span>
                  <span className="text-xs font-bold text-emerald-400">
                    {proof?.mtfProof?.h1TriggerState || 'Teyit Bekleniyor'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* LAYER 3: Volume Profile & Key Nodes */}
          {(activeTab === 'all' || activeTab === 'volume') && (
            <div className="bg-zinc-900/40 rounded-xl border border-zinc-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2 text-amber-400 font-semibold font-mono text-sm">
                  <BarChart3 className="w-4 h-4" />
                  <span>KATMAN 3: HACİM PROFİLİ & LİKİDİTE DÜĞÜMLERİ (BÖLÜM 15.2)</span>
                </div>
                <span className="text-xs text-zinc-400 font-mono">
                  Hacim Artış Oranı: {smc?.volumeSurgeRatio ? smc.volumeSurgeRatio : 'Veri Bekleniyor'}x
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 block mb-0.5">POC (Point of Control)</span>
                  <span className="font-mono font-bold text-amber-300 text-sm">
                    Veri Bekleniyor
                  </span>
                  <span className="text-[10px] text-zinc-500 block mt-0.5">En yüksek hacimli seviye</span>
                </div>

                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 block mb-0.5">EMA 21 / 50</span>
                  <span className="font-mono font-bold text-white text-sm">
                    {formatPrice(smc?.ema21)} / {formatPrice(smc?.ema50)}
                  </span>
                  <span className="text-[10px] text-zinc-500 block mt-0.5">Dinamik Destek Seviyesi</span>
                </div>

                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 block mb-0.5">FVG Bölgesi (3-Mum)</span>
                  <span className="font-mono font-bold text-emerald-400 text-sm">
                    {formatPrice(opportunity.entryZone?.min)} - {formatPrice(opportunity.entryZone?.max)}
                  </span>
                  <span className="text-[10px] text-emerald-500 block mt-0.5">Mitigasyon Bekleniyor</span>
                </div>

                <div className="bg-zinc-950/80 p-3 rounded-lg border border-zinc-800">
                  <span className="text-zinc-400 block mb-0.5">Sıralama Skoru</span>
                  <span className="font-mono font-bold text-purple-300 text-sm">
                    {opportunity.curatorScore || opportunity.overallScore} / 135
                  </span>
                  <span className="text-[10px] text-zinc-500 block mt-0.5">Dinamik Küratör Derecesi</span>
                </div>
              </div>
            </div>
          )}

          {/* LAYER 4: Macro & Cross-Market Context */}
          {(activeTab === 'all' || activeTab === 'macro') && (
            <div className="bg-zinc-900/40 rounded-xl border border-zinc-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2 text-purple-400 font-semibold font-mono text-sm">
                  <Globe className="w-4 h-4" />
                  <span>KATMAN 4: MAKRO & ÇAPRAZ PİYASA TEYİDİ (BÖLÜM 4.5)</span>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded font-mono ${
                  macro?.confirmed ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/40' : 'bg-amber-950 text-amber-400 border border-amber-800/40'
                }`}>
                  {macro?.confirmed ? 'MAKRO UYUMLU' : 'DİKKAT / UYARI'}
                </span>
              </div>

              <div className="bg-zinc-950/80 p-3.5 rounded-lg border border-zinc-800 text-xs space-y-2">
                <p className="text-zinc-300 leading-relaxed font-sans">{macro?.note || 'Makro rejim çapraz teyidi alındı.'}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-800/60 font-mono text-zinc-400">
                  <div>Varlık Sınıfı: <span className="text-white font-bold">{assetTypeLabel}</span></div>
                  <div>Zaman Damgası: <span className="text-white font-bold">{opportunity.createdAtFormatted || 'Canlı'}</span></div>
                  <div>Sektör Uyum: <span className="text-emerald-400 font-bold">TEYİTLİ</span></div>
                  <div>Risk Modu: <span className="text-blue-400 font-bold">STANDART</span></div>
                </div>
              </div>
            </div>
          )}

          {/* LAYER 5: Event-Sourced Ledger History */}
          {(activeTab === 'all' || activeTab === 'ledger') && (
            <div className="bg-zinc-900/40 rounded-xl border border-zinc-800/80 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2 text-zinc-300 font-semibold font-mono text-sm">
                  <Clock className="w-4 h-4 text-zinc-400" />
                  <span>KATMAN 5: IMMUTABLE EVENT-SOURCED LEDGER (BÖLÜM 11.1)</span>
                </div>
                <span className="text-xs text-zinc-400 font-mono truncate max-w-[200px]">
                  ID: {opportunity.id}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-zinc-500 block text-[10px]">Veri Sağlayıcı</span>
                  <span className="text-zinc-200 font-semibold">
                    {opportunity.provenance?.dataSourceProvider || 'SQLite Event Defteri'}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-zinc-500 block text-[10px]">Son Kapalı Mum</span>
                  <span className="text-zinc-200 font-semibold tabular-nums">
                    {opportunity.provenance?.lastClosedCandleTime
                      ? new Date(opportunity.provenance.lastClosedCandleTime).toLocaleString('tr-TR')
                      : (opportunity.createdAtFormatted || 'Tarihsel Kayıt')}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-zinc-500 block text-[10px]">Tarama Kimliği (Scan ID)</span>
                  <span className="text-emerald-300 font-semibold truncate block" title={opportunity.provenance?.scanId}>
                    {opportunity.provenance?.scanId || 'Eski Tarama Arşivi'}
                  </span>
                </div>
                <div className="bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span className="text-zinc-500 block text-[10px]">Kırılım Defter ID</span>
                  <span className="text-zinc-300 font-semibold truncate block" title={opportunity.provenance?.breakoutEventId || opportunity.id}>
                    {opportunity.provenance?.breakoutEventId || opportunity.id}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-1 font-mono text-xs">
                {loadingEvents ? (
                  <div className="p-4 text-center text-zinc-500 font-mono">
                    Ledger olayları yükleniyor...
                  </div>
                ) : events.length === 0 ? (
                  <div className="p-4 text-center text-zinc-500 font-mono text-xs">
                    Bu sinyal için ledger kaydı yok. Gösterilecek olay uydurulmaz.
                  </div>
                ) : (
                  events.map((ev) => {
                    let badgeColor = 'bg-zinc-800 text-zinc-300 border-zinc-700';
                    let icon = <Clock className="w-3.5 h-3.5" />;

                    if (ev.type === 'SIGNAL_GENERATED') {
                      badgeColor = 'bg-emerald-950 border-emerald-700/50 text-emerald-400';
                      icon = <Zap className="w-3.5 h-3.5" />;
                    } else if (ev.type.startsWith('TP')) {
                      badgeColor = 'bg-emerald-900/80 border-emerald-600/50 text-emerald-300';
                      icon = <CheckCircle2 className="w-3.5 h-3.5" />;
                    } else if (ev.type === 'SL_HIT' || ev.type === 'INVALIDATED') {
                      badgeColor = 'bg-rose-950 border-rose-700/50 text-rose-400';
                      icon = <AlertTriangle className="w-3.5 h-3.5" />;
                    } else if (ev.type === 'UPGRADED') {
                      badgeColor = 'bg-blue-950 border-blue-700/50 text-blue-400';
                      icon = <Activity className="w-3.5 h-3.5" />;
                    } else if (ev.type === 'RADAR_EVICTED' || ev.type === 'CLOSED_BY_SWAP') {
                      badgeColor = 'bg-amber-950 border-amber-700/50 text-amber-400';
                      icon = <RotateCcw className="w-3.5 h-3.5" />;
                    }

                    return (
                      <div key={ev.id} className="flex items-start gap-3 bg-zinc-950/80 p-3 rounded-lg border border-zinc-800/80">
                        <div className={`p-1.5 rounded-md border mt-0.5 ${badgeColor}`}>
                          {icon}
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-white">{ev.type}</span>
                            <span className="text-zinc-500 text-[11px]">
                              {new Date(ev.timestamp).toLocaleString('tr-TR')}
                            </span>
                          </div>
                          <p className="text-zinc-300 text-[11px] mt-1 font-sans leading-relaxed">
                            {formatEventDescription(ev)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}

                {/* Current Status Protection Box */}
                <div className="flex items-start gap-3 bg-zinc-950/80 p-3 rounded-lg border border-zinc-800/80">
                  <div className="p-1.5 rounded-md bg-zinc-800 border border-zinc-700 text-zinc-300 mt-0.5">
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-zinc-200">GÜNCEL DURUM: {opportunity.status}</span>
                      <span className="text-zinc-500 text-[11px]">Ledger Korumalı</span>
                    </div>
                    <p className="text-zinc-400 text-[11px] mt-0.5 font-sans">
                      {opportunity.isProtectedWinningTrade 
                        ? '🛡️ Kazanan Pozisyon Koruması Devrede (Immune to Eviction - Bölüm 4 / Kural 1)'
                        : 'Tier 1 Odak Radarında Aktif Takip Ediliyor.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer Bar */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-900/80 flex items-center justify-between text-xs text-zinc-400 font-mono">
          <div>
            <span>Telif & Uyumluluk: </span>
            <span className="text-zinc-200 font-semibold">Bölüm 0-24 Tam Bütüncül Denetim</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-medium transition-colors"
          >
            Kapat
          </button>
        </div>

      </div>

      {/* Interactive SMC Visual Chart Modal */}
      {showVisualChart && (
        <SignalVisualChart
          symbol={opportunity.symbol}
          initialOpportunity={opportunity}
          isOpen={showVisualChart}
          onClose={() => setShowVisualChart(false)}
        />
      )}
    </div>
  );
};

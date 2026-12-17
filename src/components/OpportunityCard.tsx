import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertCircle,
  Send,
  Search, 
  TrendingUp, 
  TrendingDown, 
  ShieldCheck, 
  Crosshair, 
  Percent, 
  History,
  Sparkles,
  BarChart2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  Clock,
  ExternalLink
} from 'lucide-react';
import { SignalOpportunity } from '../types';
import { InspectionDrawer } from './InspectionDrawer';
import { SignalVisualChart } from './SignalVisualChart';

const formatShortDateTr = (ts?: number): string => {
  if (!ts) return 'N/A';
  const d = new Date(ts);
  const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  return `${d.getDate()} ${months[d.getMonth()]}`;
};

// 0 is the "unknown" sentinel; never present it as a real market value.
const displayNum = (value: any, suffix = ''): string => {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n === 0) return 'N/A';
  return `${n}${suffix}`;
};

interface OpportunityCardProps {
  opportunity: SignalOpportunity;
  latestScanId?: string;
  onOpenTelegramModal: (op: SignalOpportunity) => void;
  onOpenOracleDeepDive: (symbol: string) => void;
}

export const OpportunityCard: React.FC<OpportunityCardProps> = ({
  opportunity,
  latestScanId,
  onOpenTelegramModal,
  onOpenOracleDeepDive
}) => {
  const [showProof, setShowProof] = useState(false);
  const [showInspectionDrawer, setShowInspectionDrawer] = useState(false);
  const [showVisualChart, setShowVisualChart] = useState(false);
  const op = opportunity;
  const isLong = op?.direction === 'LONG';
  const proof = op?.quantProof;
  const prov = op?.provenance;
  const isFromLatestScan = Boolean(latestScanId && prov?.scanId === latestScanId);

  const getAssetBadge = (type: string) => {
    switch (type) {
      case 'crypto':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/20 font-mono">KRİPTO</span>;
      case 'us_stock':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-sky-500/10 text-sky-300 border border-sky-500/20 font-mono">ABD HİSSE</span>;
      case 'bist':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-rose-500/10 text-rose-300 border border-rose-500/20 font-mono">BIST</span>;
      case 'commodity':
        return <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-mono">EMTİA</span>;
      default:
        return null;
    }
  };

  return (
    <div 
      onClick={() => setShowVisualChart(true)}
      className="bg-[#0e111a] border border-[#202637] hover:border-amber-500/50 hover:shadow-xl hover:shadow-amber-500/5 rounded-xl p-5 shadow-xl transition-all flex flex-col justify-between group cursor-pointer"
      title="Grafik ve Kırılım Röntgenini Açmak İçin Kartın Üzerine Tıklayın"
    >
      <div>
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center space-x-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold text-sm border ${
              isLong 
                ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60' 
                : 'bg-rose-950/40 text-rose-400 border-rose-800/60'
            }`}>
              {isLong ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
            </div>
            <div className="group/title">
              <div className="flex items-center space-x-2">
                <h4 className="font-bold text-base text-slate-100 font-mono tracking-tight group-hover/title:text-amber-400 transition-colors flex items-center gap-1.5">
                  {op?.symbol}
                  <BarChart2 className="w-3.5 h-3.5 text-amber-400/70 group-hover/title:text-amber-400 transition-colors" />
                </h4>
                {getAssetBadge(op?.assetType || '')}
              </div>
              <div className="flex items-center space-x-1.5 mt-0.5">
                <p className="text-xs text-slate-400">{op?.name || op?.symbol}</p>
                {op?.isProtectedWinningTrade && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold border border-emerald-500/40">
                    🛡️ Kazanan Koruma Kalkanı
                  </span>
                )}
                {op?.curatorRank && op?.isCuratedTop10 !== false ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-bold border border-amber-500/30">
                    #{op.curatorRank} Küratör Lideri
                  </span>
                ) : op?.isCuratedTop10 === false ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono border border-slate-700">
                    🗄️ Arşiv Defteri
                  </span>
                ) : null}
              </div>
              {/* Bölüm 12.1 Kart Tarih Bilgisi: Bulundu: 12 Ağu · Güncellendi: 24 Ağu */}
              <div className="flex items-center text-[10.5px] font-mono text-slate-400 mt-1">
                <Clock className="w-3 h-3 mr-1 text-slate-500" />
                <span>Bulundu: {formatShortDateTr(op?.createdAt)}</span>
                {op?.updatedAt && op?.previousValues && (
                  <>
                    <span className="mx-1 text-slate-600">·</span>
                    <span className="text-sky-300 font-semibold">Güncellendi: {formatShortDateTr(op.updatedAt)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="text-right">
            <div className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold font-mono border ${
                (op?.confidenceLabel || '').includes('A+')
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}>
                <Sparkles className="w-3 h-3 mr-1 text-amber-400" />
                <span>{op?.confidenceLabel || 'SINIF N/A'}</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
                Kalite Skoru: <strong className="text-amber-400 font-bold">{op?.overallScore ? `${op.overallScore} / 135` : 'N/A'}</strong>
                { (op?.curatorScore !== undefined && op?.curatorScore !== null) && (
                  <span className="text-slate-500 ml-1">| K: <strong className="text-slate-300">{op.curatorScore}</strong></span>
                )}
            </div>
          </div>
        </div>

        {/* Bölüm 12.2: Bekleyen Sinyal İptal / Geçersizlik Uyarısı */}
        {op?.status === 'INVALIDATED' && (
          <div className="mb-3 p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/50 flex items-center space-x-2 text-xs font-mono text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <span className="font-bold block">FIRSAT KAÇTI / YAPI BOZULDU</span>
              <span className="text-[10px] text-amber-300/80">{op.invalidationReason || 'Giriş öncesi hedef vuruldu veya FVG seviyesi ihlal edildi.'}</span>
            </div>
          </div>
        )}

        {/* Upgraded / Revised Signal Notice */}
        {op?.previousValues && (
          <div className="mb-3 p-2 rounded-lg bg-sky-950/30 border border-sky-500/40 flex items-center justify-between text-xs font-mono">
            <div className="flex items-center space-x-1.5 text-sky-300">
              <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse"></span>
              <span className="font-semibold text-[11px]">
                {op.previousValues.upgradeReason || 'Sinyal Güncellendi (Revize Yapı)'}
              </span>
            </div>
            <span className="text-[10px] text-slate-400">
              {formatShortDateTr(op.updatedAt)} {op.updatedAt ? new Date(op.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}
            </span>
          </div>
        )}

        {/* Risk / Notional Notice */}
        {op?.previousValues?.riskAdjustmentNotice && (
          <div className="mb-3 p-2 rounded-lg bg-amber-950/20 border border-amber-500/30 text-[10.5px] font-mono text-amber-300">
            🛡️ {op.previousValues.riskAdjustmentNotice}
          </div>
        )}

        {/* Social Media & Analyst League Endorsement Badge (Section 6) */}
        {op?.isSocialMediaEndorsed && op?.endorsedByAnalyst && (
          <div className="mb-3 p-2.5 rounded-lg bg-amber-950/20 border border-amber-500/30 text-xs">
            <div className="flex items-center justify-between text-amber-400 font-semibold text-[11px] mb-1">
              <span className="flex items-center space-x-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Analist Süper Ligi Teyidi: {op.endorsedByAnalyst}</span>
              </span>
              {op.analystTrackRecordScore && (
                <span className="font-mono text-[10px] bg-amber-500/20 px-1.5 py-0.5 rounded text-amber-300">
                  İsabet: %{op.analystTrackRecordScore}
                </span>
              )}
            </div>
            {op.analystNote && (
              <p className="text-[10.5px] text-slate-300/90 italic truncate">
                "{op.analystNote}"
              </p>
            )}
          </div>
        )}

        {/* Pricing Matrix — Güncel Değer Üstte, Eski Değer Çizili ve Tarihli Altta (Bölüm 12.1) */}
        <div className="grid grid-cols-3 gap-2 my-3 p-3 rounded-lg bg-[#07090f] border border-[#191e2b] text-xs font-mono">
          <div>
            <span className="text-slate-400 text-[10.5px] block mb-0.5">İDEAL GİRİŞ BÖLGESİ</span>
            <span className="text-slate-200 font-bold block">{displayNum(op?.entryZone?.min)} - {displayNum(op?.entryZone?.max)}</span>
            {op?.previousValues?.entryZone && (
              <span className="line-through text-slate-500 text-[10px] block mt-0.5">
                {op.previousValues.entryZone.min}-{op.previousValues.entryZone.max} ({formatShortDateTr(op.previousValues.updatedAt || op.createdAt)})
              </span>
            )}
            <span className="text-[10px] text-slate-400 block mt-0.5">
              Anlık: <strong className="text-slate-200">{displayNum(op?.entryZone?.currentPrice)}</strong>
              {op?.currentReturn !== undefined && (
                <span className={`ml-1 font-bold ${op.currentReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ({op.currentReturn >= 0 ? '+' : ''}{op.currentReturn}%)
                </span>
              )}
            </span>
          </div>

          <div>
            <span className="text-rose-400 text-[10.5px] block mb-0.5">GEÇERSİZLİK (SL)</span>
            <span className="text-rose-300 font-bold block">{displayNum(op?.invalidationLevel)}</span>
            {op?.previousValues?.invalidationLevel !== undefined && (
              <span className="line-through text-slate-500 text-[10px] block mt-0.5">
                {op.previousValues.invalidationLevel} ({formatShortDateTr(op.previousValues.updatedAt || op.createdAt)})
              </span>
            )}
            <span className="text-[10px] text-slate-400 block mt-0.5">Swing Low Altı</span>
          </div>

          <div>
            <span className="text-emerald-400 text-[10.5px] block mb-0.5">T2 HEDEFİ</span>
            <span className="text-emerald-300 font-bold block">{displayNum(op?.targets?.t2?.price)}</span>
            {op?.previousValues?.targets?.t2?.price !== undefined && (
              <span className="line-through text-slate-500 text-[10px] block mt-0.5">
                {op.previousValues.targets.t2.price} ({formatShortDateTr(op.previousValues.updatedAt || op.createdAt)})
              </span>
            )}
            <span className="text-[10px] text-emerald-400/80 block mt-0.5">{displayNum(op?.targets?.t2?.percentage, '%')}</span>
          </div>
        </div>

        {/* Targets Breakdown */}
        <div className="space-y-1.5 mb-3 text-xs">
          <div className="text-[11px] text-slate-400 font-medium">Kademeli Kâr Alma Seviyeleri:</div>
          <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
            <div className="p-1.5 rounded bg-[#131722] border border-slate-800 text-[11px]">
              <span className="text-slate-400 block text-[10px]">T1 (%{op?.targets?.t1?.allocation ?? 33})</span>
              <span className="text-slate-200 font-semibold">{displayNum(op?.targets?.t1?.price)}</span>
              <span className="text-[10px] text-emerald-400 block">{displayNum(op?.targets?.t1?.percentage, '%')}</span>
            </div>
            <div className="p-1.5 rounded bg-[#131722] border border-slate-800 text-[11px]">
              <span className="text-slate-400 block text-[10px]">T2 (%{op?.targets?.t2?.allocation ?? 33})</span>
              <span className="text-slate-200 font-semibold">{displayNum(op?.targets?.t2?.price)}</span>
              <span className="text-[10px] text-emerald-400 block">{displayNum(op?.targets?.t2?.percentage, '%')}</span>
            </div>
            <div className="p-1.5 rounded bg-[#131722] border border-slate-800 text-[11px]">
              <span className="text-slate-400 block text-[10px]">T3 (%{op?.targets?.t3?.allocation ?? 34})</span>
              <span className="text-slate-200 font-semibold">{displayNum(op?.targets?.t3?.price)}</span>
              <span className="text-[10px] text-emerald-400 block">{displayNum(op?.targets?.t3?.percentage, '%')}</span>
            </div>
          </div>
        </div>

        {/* Mandatory Checklist Audit — evidence-driven, no unconditional checkmarks */}
        <div className="p-2.5 rounded-lg bg-[#111520] border border-[#1b2130] text-[11px] space-y-1 mb-3">
          <div className="text-slate-400 font-medium text-[10.5px]">Çekirdek SMC Kriter Denetimi (kanıt varsa yeşil):</div>
          <div className="grid grid-cols-2 gap-1 text-[11px]">
            <div className="flex items-center space-x-1.5 text-slate-300">
              {op?.coreCriteriaMet?.rsiDivergenceOrTrendbreak
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                : <XCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
              <span>RSI Uyumsuzluğu/Kırılımı ({displayNum(op?.quantDetails?.h4Rsi)})</span>
            </div>
            <div className="flex items-center space-x-1.5 text-slate-300">
              {op?.coreCriteriaMet?.bodyStructureBreak
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                : <XCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
              <span>Gövde Kırılımı (CHOCH)</span>
            </div>
            <div className="flex items-center space-x-1.5 text-slate-300">
              {op?.coreCriteriaMet?.liquiditySweep
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                : <XCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
              <span>Likidite Sweep ({displayNum(op?.quantDetails?.sweepLevel)})</span>
            </div>
            <div className="flex items-center space-x-1.5 text-slate-300">
              {typeof op?.quantDetails?.volumeSurgeRatio === 'number' && op.quantDetails.volumeSurgeRatio > 0
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                : <XCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
              <span>Hacim Artışı ({displayNum(op?.quantDetails?.volumeSurgeRatio, 'x')})</span>
            </div>
          </div>
        </div>

        {/* Expandable Mathematical Quant Proof Toggle */}
        <div className="mb-3" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowProof(!showProof);
            }}
            className="w-full flex items-center justify-between p-2 rounded-lg bg-indigo-950/25 hover:bg-indigo-950/40 border border-indigo-500/30 text-[11px] text-indigo-300 transition-all font-mono"
          >
            <div className="flex items-center space-x-1.5">
              <Cpu className="w-3.5 h-3.5 text-indigo-400" />
              <span className="font-semibold">Matematiksel Doğrulama & Mum Denetimi (Quant Proof)</span>
            </div>
            {showProof ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showProof && (
            <div className="mt-2 p-3 rounded-lg bg-[#07090f] border border-indigo-900/40 space-y-2 text-[10.5px] font-mono animate-fadeIn">
              {!proof && !op?.visual_data ? (
                <div className="text-slate-500">
                  Bu sinyal için quant proof kaydı yok. Gösterilecek kanıt uydurulmaz.
                </div>
              ) : (
                <>
                  <div>
                    <span className="text-indigo-400 font-bold">1. RSI:</span>{' '}
                    {op?.visual_data?.rsi?.divergenceType && op.visual_data.rsi.divergenceType !== 'NONE'
                      ? <span className="text-emerald-300">{op.visual_data.rsi.divergenceType} uyumsuzluğu</span>
                      : <span className="text-slate-500">Kanıt yok (N/A)</span>}
                    {proof?.rsiDivergenceProof?.rsiDelta ? (
                      <span className="text-slate-400"> · Delta ±{proof.rsiDivergenceProof.rsiDelta}</span>
                    ) : null}
                  </div>

                  <div>
                    <span className="text-indigo-400 font-bold">2. CHOCH/BOS:</span>{' '}
                    {op?.visual_data?.bos?.detected
                      ? <span className="text-emerald-300">
                          Seviye {displayNum(op.visual_data.bos.level)} · kapanış {displayNum(op.visual_data.bos.breakPrice)}
                        </span>
                      : <span className="text-slate-500">Kanıt yok (N/A)</span>}
                  </div>

                  <div>
                    <span className="text-indigo-400 font-bold">3. Sweep:</span>{' '}
                    {op?.visual_data?.sweep?.detected
                      ? <span className="text-emerald-300">
                          Seviye {displayNum(op.visual_data.sweep.sweptLevel)} · iğne {displayNum(op.visual_data.sweep.sweepWickPrice)}
                        </span>
                      : <span className="text-slate-500">Kanıt yok (N/A)</span>}
                  </div>

                  <div>
                    <span className="text-indigo-400 font-bold">4. FVG:</span>{' '}
                    {op?.visual_data?.fvg?.detected
                      ? <span className="text-emerald-300">
                          {displayNum(op.visual_data.fvg.bottom)} - {displayNum(op.visual_data.fvg.top)}
                        </span>
                      : <span className="text-slate-500">Kanıt yok; canonical skorun parçası değil (N/A)</span>}
                  </div>

                  <div className="text-slate-400 border-t border-slate-800/80 pt-2">
                    MTF: {proof?.mtfProof?.weeklyTrend ?? 'N/A'} / {proof?.mtfProof?.dailyTrend ?? 'N/A'}
                    {proof?.lastClosedCandleTime ? ` · Son kapanmış mum: ${proof.lastClosedCandleTime}` : ''}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Historical Fractal Match */}
        {op?.historicalSimilarity && (
          <div className="p-2 rounded bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 flex items-center space-x-2 mb-3">
            <History className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
            <span className="truncate">
              Tarihsel Fraktal: <strong className="text-slate-200">{op.historicalSimilarity.winRatioText}</strong>
            </span>
          </div>
        )}

        {/* Live Source & Scan Provenance Line */}
        <div className="mb-3 pt-2 border-t border-[#191f2e] text-[10.5px] font-mono text-slate-400 space-y-1 tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className={
              isFromLatestScan
                ? 'text-emerald-400 font-semibold'
                : prov?.scanId
                ? 'text-sky-300 font-semibold'
                : 'text-slate-400 font-semibold'
            }>
              {isFromLatestScan
                ? '● CANLI TARAMA DOĞRULANDI'
                : prov?.scanId
                ? '○ ÖNCEKİ TARAMA (SQLite)'
                : '○ TARİHSEL SQLİTE DEFTER KAYDI'}
            </span>
            <span className="text-slate-500 truncate max-w-[160px]" title={prov?.scanId || op?.id}>
              {prov?.scanId || `ID:${(op?.id || '').slice(0, 10)}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] text-slate-400">
            <span>
              Kaynak: <strong className="text-slate-300">{prov?.dataSourceProvider || 'SQLite Event Ledger'}</strong>
            </span>
            <span>
              {prov?.lastClosedCandleTime
                ? `Mum: ${new Date(prov.lastClosedCandleTime).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                : `Kayıt: ${op?.createdAtFormatted || formatShortDateTr(op?.createdAt)}`}
            </span>
          </div>
        </div>

        {/* Synthesis Briefing */}
        <p className="text-xs text-slate-300 italic border-l-2 border-amber-500/60 pl-2.5 py-0.5 leading-relaxed bg-[#0c0e14]/50 rounded-r">
          "{op?.orchestratorSynthesis || 'Sentez Bekleniyor'}"
        </p>
      </div>

      {/* Footer Action Buttons */}
      <div className="mt-4 pt-3 border-t border-[#1a1f2b] flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center space-x-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenOracleDeepDive(op?.symbol || '');
            }}
            className="flex items-center space-x-1 text-xs text-slate-400 hover:text-slate-200 hover:underline font-mono"
          >
            <Search className="w-3 h-3" />
            <span>Oracle</span>
          </button>
          
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowInspectionDrawer(true);
            }}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-[11px] font-mono border border-slate-700 transition-colors"
          >
            <Layers className="w-3 h-3 text-emerald-400" />
            <span>5-Katman</span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowVisualChart(true);
            }}
            className="flex items-center space-x-1.5 px-3 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] font-mono font-bold border border-amber-500/40 transition-colors shadow-sm"
            title="Geometrik Kırılım, Trendline ve RSI Grafiği Röntgeni"
          >
            <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
            <span>📊 Grafik Röntgeni</span>
          </button>
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpenTelegramModal(op);
          }}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-[#229ed9]/15 hover:bg-[#229ed9]/25 text-[#229ed9] border border-[#229ed9]/30 text-xs font-medium transition-all"
        >
          <Send className="w-3 h-3" />
          <span>Telegram</span>
        </button>
      </div>

      {/* 5-Layer Inspection Drawer */}
      <InspectionDrawer 
        opportunity={op} 
        isOpen={showInspectionDrawer} 
        onClose={() => setShowInspectionDrawer(false)} 
      />

      {/* Interactive SMC Visual Chart Modal */}
      {showVisualChart && (
        <SignalVisualChart
          symbol={op.symbol}
          initialOpportunity={op}
          isOpen={showVisualChart}
          onClose={() => setShowVisualChart(false)}
        />
      )}
    </div>
  );
};
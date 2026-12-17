import React, { useState, useEffect, useRef } from 'react';
import { Terminal, Play, Pause, Trash2, Cpu, Filter, Code2, ChevronDown, ChevronUp } from 'lucide-react';
import { ScanStreamEvent } from '../types';

interface LiveTerminalProps {
  events: ScanStreamEvent[];
  isScanning: boolean;
  onClearLogs: () => void;
}

const STAGE_LABELS_TR: Record<string, string> = {
  UNIVERSE: 'Evren',
  DATA_READY: 'Veri Hazır',
  TF_ANALYZED: 'TF Analiz',
  VALID_LINES: 'Dış-Zarf',
  TOUCH_ARMED: 'Temas',
  CONFIRMED: 'Kırılım+Teyit',
  SCORE_GTE_50: 'Skor ≥ 50',
  VALID_STOP: 'Geçerli Stop',
  VALID_TARGETS: 'T1/T2/T3',
  T2_REMAINING_POTENTIAL_GTE_10: 'T2 ≥ %10',
  T2_RR_GTE_1_5: 'R:R ≥ 1.5',
  MTF_APPROVED: 'MTF Onay',
  DEDUP_CLUSTERED: 'Tekil Tez',
  TOP_10: 'Top 10'
};

export const LiveTerminal: React.FC<LiveTerminalProps> = ({
  events,
  isScanning,
  onClearLogs
}) => {
  const [autoScroll, setAutoScroll] = useState(true);
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('ALL');
  const [expandedJsonIds, setExpandedJsonIds] = useState<Record<string, boolean>>({});
  const terminalEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoScroll && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events, autoScroll]);

  const toggleRawJson = (key: string) => {
    setExpandedJsonIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredEvents = events.filter(e => {
    if (selectedAgentFilter === 'ALL') return true;
    return e.agentName.toLowerCase().includes(selectedAgentFilter.toLowerCase());
  });

  const getStatusBadge = (status: ScanStreamEvent['status']) => {
    switch (status) {
      case 'START':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-400 border border-sky-500/30 font-mono">BAŞLADI</span>;
      case 'PROGRESS':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">İŞLENİYOR</span>;
      case 'DATA':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono">VERİ</span>;
      case 'VETO':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 font-mono">VETO</span>;
      case 'SUCCESS':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-mono">ONAYLANDI</span>;
      case 'COMPLETE':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/30 text-emerald-300 border border-emerald-500/50 font-mono font-bold">TAMAMLANDI</span>;
      case 'ERROR':
        return <span className="px-1.5 py-0.5 rounded text-[10px] bg-red-500/30 text-red-400 border border-red-500/40 font-mono font-bold">HATA</span>;
      default:
        return null;
    }
  };

  const getAgentColor = (name: string) => {
    if (name.includes('Orchestrator') || name.includes('CEO')) return 'text-amber-400 border-amber-500/30';
    if (name.includes('Quant') || name.includes('Teknik') || name.includes('Kanonik')) return 'text-sky-400 border-sky-500/30';
    if (name.includes('Makro')) return 'text-purple-400 border-purple-500/30';
    if (name.includes('Temel')) return 'text-rose-400 border-rose-500/30';
    if (name.includes('Kümeleme')) return 'text-emerald-400 border-emerald-500/30';
    return 'text-slate-300 border-slate-700';
  };

  const renderStructuredPayload = (ev: ScanStreamEvent, key: string) => {
    const payload = ev.dataPayload;
    if (!payload) return null;

    if (payload.kind === 'STREAM_CONNECTED') {
      return null;
    }

    const isExpanded = Boolean(expandedJsonIds[key]);

    if (payload.kind === 'OPPORTUNITY_PROOF' && payload.opportunitySummary) {
      const opp = payload.opportunitySummary;
      const isLong = opp.direction === 'LONG';
      return (
        <div className="mt-2 p-3 rounded-lg bg-[#070a10] border border-emerald-500/30 space-y-2 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-slate-100 text-xs">{opp.symbol}</span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isLong ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                {opp.direction}
              </span>
              <span className="text-[10px] text-slate-400 uppercase">{opp.timeframe}</span>
              <span className="text-[10px] text-amber-300 font-semibold">Skor: {opp.overallScore}/135</span>
              <span className="text-[10px] text-emerald-300 font-semibold">T2 R:R: {Number(opp.t2RiskRewardRatio).toFixed(2)}</span>
              <span className="text-[10px] text-emerald-400">+%{Number(opp.t2Pct).toFixed(1)}</span>
            </div>
            <button
              onClick={() => toggleRawJson(key)}
              className="flex items-center space-x-1 text-[10px] text-slate-400 hover:text-slate-200"
            >
              <Code2 className="w-3 h-3" />
              <span>{isExpanded ? 'JSON Gizle' : 'Ham JSON'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10.5px]">
            <div>
              <span className="text-slate-500 block">Giriş</span>
              <span className="text-slate-200 font-semibold">{opp.currentPrice}</span>
            </div>
            <div>
              <span className="text-rose-400 block">Stop (SL)</span>
              <span className="text-rose-300 font-semibold">{opp.stopPrice}</span>
            </div>
            <div>
              <span className="text-emerald-400 block">T1 (+%{opp.t1Pct})</span>
              <span className="text-slate-200 font-semibold">{opp.t1Price}</span>
            </div>
            <div>
              <span className="text-emerald-400 block">T2 (+%{opp.t2Pct})</span>
              <span className="text-emerald-300 font-semibold">{opp.t2Price}</span>
            </div>
            <div>
              <span className="text-emerald-400 block">T3 (+%{opp.t3Pct})</span>
              <span className="text-slate-200 font-semibold">{opp.t3Price}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70 text-[10px] text-slate-400">
            <span>
              Kaynak: <strong className="text-slate-200">{opp.dataSourceProvider}</strong>
              {' · '}
              Son Kapalı Mum: <strong className="text-slate-200">{opp.lastClosedCandleTime ? new Date(opp.lastClosedCandleTime).toLocaleString('tr-TR') : 'N/A'}</strong>
            </span>
            <span className="text-slate-500">
              Scan: {opp.scanId} · Event: {String(opp.breakoutEventId || '').slice(0, 12)}
            </span>
          </div>

          {isExpanded && (
            <pre className="mt-2 p-2 rounded bg-black/60 border border-slate-800 text-[10px] text-slate-400 overflow-x-auto">
              {JSON.stringify(payload, null, 2)}
            </pre>
          )}
        </div>
      );
    }

    if (payload.kind === 'FUNNEL_SUMMARY' && payload.funnelSummary) {
      const funnel = payload.funnelSummary;
      return (
        <div className="mt-2 p-3 rounded-lg bg-[#070a10] border border-indigo-500/30 space-y-2 tabular-nums">
          <div className="flex items-center justify-between text-[10.5px] border-b border-slate-800/80 pb-1.5">
            <span className="text-indigo-300 font-semibold">
              Huni Kanıtı ({funnel.scanId}) · Sağlayıcı Sağlığı: {funnel.providerHealthStatus}
            </span>
            <button
              onClick={() => toggleRawJson(key)}
              className="flex items-center space-x-1 text-[10px] text-slate-400 hover:text-slate-200"
            >
              <Code2 className="w-3 h-3" />
              <span>{isExpanded ? 'JSON Gizle' : 'Ham JSON'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5 text-[10px]">
            {(funnel.stages || []).map((st: any) => (
              <div key={st.stage} className="p-1.5 rounded bg-[#0c1018] border border-slate-800/90">
                <span className="text-slate-500 block truncate">{STAGE_LABELS_TR[st.stage] || st.stage}</span>
                <span className="text-slate-200 font-bold">{st.passed}</span>
                <span className="text-slate-600">/{st.entering}</span>
              </div>
            ))}
          </div>

          {Array.isArray(funnel.topRejections) && funnel.topRejections.length > 0 && (
            <div className="pt-1 border-t border-slate-800/70 space-y-0.5 text-[10px] text-slate-400">
              <span className="text-slate-500 block">Başlıca Eleme Nedenleri:</span>
              {funnel.topRejections.map((r: any, i: number) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span className="truncate">{r.reason}</span>
                  <span className="text-amber-300 font-semibold shrink-0">{r.count}</span>
                </div>
              ))}
            </div>
          )}

          {isExpanded && (
            <pre className="mt-2 p-2 rounded bg-black/60 border border-slate-800 text-[10px] text-slate-400 overflow-x-auto">
              {JSON.stringify(payload, null, 2)}
            </pre>
          )}
        </div>
      );
    }

    // Default payload (macro snapshot, scan complete, etc.) collapsed behind compact toggle
    return (
      <div className="mt-1.5">
        <button
          onClick={() => toggleRawJson(key)}
          className="inline-flex items-center space-x-1 text-[10px] text-slate-400 hover:text-slate-200"
        >
          <Code2 className="w-3 h-3" />
          <span>{isExpanded ? 'Veri Detayını Gizle' : 'Veri Detayını Göster (JSON)'}</span>
          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        {isExpanded && (
          <div className="mt-1.5 p-2 rounded bg-black/50 border border-slate-800/80 text-[10.5px] text-slate-400 overflow-x-auto">
            <pre>{JSON.stringify(payload, null, 2)}</pre>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-[#0b0d13] border border-[#1e2330] rounded-xl overflow-hidden shadow-2xl flex flex-col h-[680px]">
      {/* Terminal Title Bar */}
      <div className="bg-[#12151e] px-4 py-3 border-b border-[#1f2433] flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5">
            <span className="w-3 h-3 rounded-full bg-rose-500/80 inline-block"></span>
            <span className="w-3 h-3 rounded-full bg-amber-500/80 inline-block"></span>
            <span className="w-3 h-3 rounded-full bg-emerald-500/80 inline-block"></span>
          </div>
          <div className="h-4 w-px bg-slate-700 mx-1"></div>
          <div className="flex items-center space-x-2">
            <Terminal className="w-4 h-4 text-amber-400" />
            <span className="font-mono text-xs font-semibold text-slate-200 tracking-wide">
              OLYMPUS MULTI-AGENT STATE GRAPH // LIVE TELEMETRY STREAM
            </span>
          </div>
          {isScanning && (
            <div className="flex items-center space-x-1.5 text-xs text-amber-400 bg-amber-950/40 border border-amber-700/40 px-2 py-0.5 rounded-full font-mono animate-pulse">
              <Cpu className="w-3 h-3 animate-spin" />
              <span>AJANLAR AKTİF</span>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center space-x-2 text-xs">
          {/* Agent Filter */}
          <div className="flex items-center space-x-1 bg-[#0c0e14] border border-[#242a3a] px-2 py-1 rounded-md text-slate-300">
            <Filter className="w-3 h-3 text-slate-400" />
            <select
              value={selectedAgentFilter}
              onChange={(e) => setSelectedAgentFilter(e.target.value)}
              className="bg-transparent text-[11px] font-mono text-slate-200 outline-none cursor-pointer"
            >
              <option value="ALL">Tüm Ajanlar ({events.length})</option>
              <option value="Orchestrator">CEO Orchestrator</option>
              <option value="Quant">Teknik / Quant SMC</option>
              <option value="Kanonik">Kanonik Tarama Motoru</option>
              <option value="Makro">Makro Radar</option>
              <option value="Temel">Temel Analiz Veto</option>
              <option value="Kümeleme">Kümeleme Motoru</option>
            </select>
          </div>

          <button
            onClick={() => setAutoScroll(!autoScroll)}
            className={`flex items-center space-x-1 px-2.5 py-1 rounded-md border text-[11px] font-mono transition-all ${
              autoScroll
                ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/50'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {autoScroll ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>Oto Kaydır</span>
          </button>

          <button
            onClick={onClearLogs}
            className="flex items-center space-x-1 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 border border-slate-700 text-[11px]"
            title="Logları Temizle"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Terminal Output Area */}
      <div className="flex-1 p-4 font-mono text-xs overflow-y-auto bg-[#07080c] space-y-2 text-slate-300 scrollbar-thin scrollbar-thumb-slate-800">
        {filteredEvents.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-2">
            <Terminal className="w-8 h-8 opacity-40 text-slate-500" />
            <p className="text-xs">Henüz akış logu bulunmuyor. "Piyasayı Tara" butonuyla ajanları tetikleyebilirsiniz.</p>
          </div>
        ) : (
          filteredEvents.map((ev, idx) => {
            const eventKey = ev.eventId || `${ev.stepId}-${idx}`;
            return (
              <div
                key={eventKey}
                className={`p-2.5 rounded-lg border transition-all flex flex-col space-y-1 group ${
                  ev.status === 'ERROR'
                    ? 'bg-red-950/20 border-red-500/40 hover:border-red-400/60'
                    : ev.status === 'SUCCESS'
                    ? 'bg-emerald-950/10 border-emerald-500/30 hover:border-emerald-400/50'
                    : 'bg-[#0d1017]/90 border-[#1b202c] hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center space-x-2">
                    <span className="text-slate-500 tabular-nums">{ev.timestamp}</span>
                    <span className="text-slate-700">|</span>
                    <span className={`font-semibold ${getAgentColor(ev.agentName)}`}>
                      {ev.agentName}
                    </span>
                    <span className="text-slate-500 text-[10px]">({ev.agentRole})</span>
                  </div>
                  <div>{getStatusBadge(ev.status)}</div>
                </div>

                <div className="text-slate-200 leading-relaxed pl-2 border-l-2 border-slate-800 group-hover:border-amber-500/50 text-[11.5px]">
                  {ev.message}
                </div>

                {renderStructuredPayload(ev, eventKey)}
              </div>
            );
          })
        )}
        <div ref={terminalEndRef} />
      </div>

      {/* Terminal Footer Status */}
      <div className="bg-[#0e1119] px-4 py-2 border-t border-[#1c2130] text-[11px] text-slate-500 flex items-center justify-between font-mono">
        <div className="flex items-center space-x-3">
          <span className="tabular-nums">Toplam Log: {events.length} satır</span>
          <span>•</span>
          <span className={isScanning ? 'text-amber-400 font-semibold' : 'text-emerald-400 font-semibold'}>
            Aktif State: {isScanning ? 'SCANNING_LIVE' : 'IDLE_PERSISTENT'}
          </span>
        </div>
        <div className="flex items-center space-x-2 text-slate-400">
          <span>Hafıza Koruması: %100 Kapalı Mum & Sunucu Ring Buffer</span>
        </div>
      </div>
    </div>
  );
};

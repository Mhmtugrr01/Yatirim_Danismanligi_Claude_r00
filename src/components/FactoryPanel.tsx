import React, { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Globe2,
  Bitcoin,
  LineChart,
  Landmark,
  History,
  GitBranch,
  Gauge,
  BookOpen,
  Database,
  ChevronRight
} from 'lucide-react';

interface FactoryStatus {
  running: boolean;
  lastRunAt: number | null;
  lastTrigger: string | null;
  lastDurationMs: number | null;
  llmEnabled: boolean;
  nextScheduledAt: number | null;
  lastEvent: any;
}

type Section =
  | 'summary'
  | 'scenarios'
  | 'analogs'
  | 'audit'
  | 'agents'
  | 'calibration';

const SECTIONS: { id: Section; label: string; icon: any }[] = [
  { id: 'summary', label: 'CEO Özeti', icon: BrainCircuit },
  { id: 'scenarios', label: 'Senaryolar', icon: GitBranch },
  { id: 'analogs', label: 'Tarihsel Analoglar', icon: History },
  { id: 'audit', label: 'Bağımsız Denetim', icon: ShieldAlert },
  { id: 'agents', label: 'Uzman Ajanlar', icon: Globe2 },
  { id: 'calibration', label: 'Kalibrasyon', icon: Gauge }
];

function fmtDate(ts?: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('tr-TR');
}

function pct(p?: number | null): string {
  if (p === null || p === undefined || !Number.isFinite(Number(p))) return 'Yetersiz veri';
  return `%${(Number(p) * 100).toFixed(1)}`;
}

function severityClass(sev: string): string {
  if (sev === 'CRITICAL') return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  if (sev === 'HIGH') return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  if (sev === 'MEDIUM') return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
  return 'bg-slate-700/40 text-slate-300 border-slate-600/50';
}

function actionClass(action: string): string {
  if (action === 'RISK_ON') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  if (action === 'RISK_OFF') return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  if (action === 'NO_ACTION') return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
}

export const FactoryPanel: React.FC = () => {
  const [briefing, setBriefing] = useState<any>(null);
  const [status, setStatus] = useState<FactoryStatus | null>(null);
  const [calibration, setCalibration] = useState<any>(null);
  const [section, setSection] = useState<Section>('summary');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<string>('ALL');

  const load = useCallback(async (run = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/factory/briefing${run ? '?run=1&force=1' : ''}`, {
        method: 'GET'
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Briefing alınamadı.');
      setBriefing(data.briefing || null);
      setStatus(data.status || null);
      const cal = await fetch('/api/factory/calibration').then((r) => r.json());
      if (cal.success) setCalibration(cal.calibration);
    } catch (err: any) {
      setError(err?.message || 'Fabrika verisi yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const t = setInterval(() => {
      fetch('/api/factory/status')
        .then((r) => r.json())
        .then((d) => { if (d.success) setStatus(d.status); })
        .catch(() => {});
    }, 30000);
    return () => clearInterval(t);
  }, [load]);

  const runNow = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/factory/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'MANUAL', force: true })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Fabrika çalıştırılamadı.');
      setBriefing(data.briefing);
      setStatus(data.status || status);
      const cal = await fetch('/api/factory/calibration').then((r) => r.json());
      if (cal.success) setCalibration(cal.calibration);
    } catch (err: any) {
      setError(err?.message || 'Fabrika çalıştırılamadı.');
    } finally {
      setLoading(false);
    }
  };

  if (!briefing) {
    return (
      <div className="space-y-5">
        <div className="p-6 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
          <div className="flex items-center space-x-3">
            <BrainCircuit className="w-6 h-6 text-amber-400" />
            <div>
              <h2 className="text-base font-bold font-mono text-slate-100">AI INVESTMENT INTELLIGENCE FACTORY</h2>
              <p className="text-xs text-slate-400">
                CEO + bağımsız denetim + makro + analoglar + senaryolar. Henüz çalıştırılmadı.
              </p>
            </div>
          </div>
          {error && (
            <div className="mt-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {error}
            </div>
          )}
          <button
            onClick={runNow}
            disabled={loading}
            className="mt-5 inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono disabled:opacity-50"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{loading ? 'Fabrika çalışıyor...' : 'Fabrikayı Çalıştır'}</span>
          </button>
          <p className="mt-4 text-[11px] text-slate-500">
            Not: Gerçek veri yoksa N/A gösterilir. Hiçbir sayı uydurulmaz.
          </p>
        </div>
      </div>
    );
  }

  const decision = briefing.decision || {};
  const audit = briefing.audit || { findings: [], critical: 0, high: 0, vetoed: false };
  const dataQuality = briefing.dataQuality || { valid: 0, unavailable: 0, stale: 0, total: 0 };
  const confidence = briefing.confidence || {};
  const drivers = briefing.marketDrivers || { primary: [], secondary: [], alternatives: [], confidence: 'LOW' };
  const scenarios = briefing.scenarios || [];
  const analogs = briefing.analogs || [];
  const agents = briefing.agentReports || [];
  const filteredFindings = (audit.findings || []).filter(
    (f: any) => auditFilter === 'ALL' || f.severity === auditFilter
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#0c1018] to-[#07090c] border border-amber-500/20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start space-x-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
              <BrainCircuit className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center space-x-2 flex-wrap">
                <h2 className="text-base font-bold font-mono text-slate-100">GROUP CEO BRIEFING</h2>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${actionClass(decision.action || 'NO_ACTION')}`}>
                  {decision.action || 'NO_ACTION'}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                  {briefing.modelTier} {briefing.llmUsed ? '· LLM' : '· deterministik'}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                  Güven: {confidence.level || 'LOW'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {fmtDate(briefing.generatedAt)} · {briefing.trigger} · {status?.lastDurationMs ? `${status.lastDurationMs} ms` : '—'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right mr-2">
              <div className="text-[10px] font-mono text-slate-500">YENİ RİSK TAVANI</div>
              <div className="text-lg font-bold font-mono text-amber-300">%{decision.maxNewRiskPct ?? 0}</div>
            </div>
            <button
              onClick={runNow}
              disabled={loading}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Çalışıyor' : 'Yeniden Çalıştır'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 font-mono">
          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
            <div className="text-[10px] text-slate-500">DENETİM</div>
            <div className={`text-sm font-bold ${audit.critical > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
              {audit.critical} kritik / {audit.high} yüksek
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
            <div className="text-[10px] text-slate-500">VERİ</div>
            <div className="text-sm font-bold text-sky-300">
              {dataQuality.valid} geçerli / {dataQuality.unavailable} N/A
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
            <div className="text-[10px] text-slate-500">ANALOG ÖRNEKLEMİ</div>
            <div className="text-sm font-bold text-indigo-300">{confidence.sampleSize ?? 0}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
            <div className="text-[10px] text-slate-500">RİSK VETOSU</div>
            <div className={`text-sm font-bold ${audit.vetoed || decision.riskVeto ? 'text-rose-300' : 'text-emerald-300'}`}>
              {audit.vetoed || decision.riskVeto ? 'AKTİF' : 'YOK'}
            </div>
          </div>
        </div>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap gap-1.5 bg-[#10131d] p-1 rounded-xl border border-[#1e2332] text-xs font-mono">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          return (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg transition-all ${
                active ? 'bg-amber-500 text-black font-bold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      {section === 'summary' && (
        <div className="space-y-5">
          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">CEO SENTEZİ</h3>
            <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{briefing.narrative}</p>
            <p className="mt-4 text-[11px] text-slate-500 border-t border-slate-800 pt-3">{briefing.disclaimer}</p>
          </div>

          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">VARLIK SINIFI REJİMLERİ</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(briefing.regime || {}).map(([k, v]) => (
                <div key={k} className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                  <div className="text-[10px] font-mono text-slate-500">{k}</div>
                  <div className="text-xs text-slate-200 mt-1">{String(v)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
              <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">PİYASA SÜRÜCÜLERİ</h3>
              <div className="space-y-2 text-xs">
                <div className="text-[10px] font-mono text-amber-400">BİRİNCİL</div>
                {(drivers.primary || []).map((d: string, i: number) => (
                  <div key={i} className="flex items-start space-x-2 text-slate-300">
                    <ChevronRight className="w-3 h-3 mt-0.5 text-amber-400 flex-shrink-0" />
                    <span>{d}</span>
                  </div>
                ))}
                <div className="text-[10px] font-mono text-sky-400 pt-2">İKİNCİL</div>
                {(drivers.secondary || []).map((d: string, i: number) => (
                  <div key={i} className="flex items-start space-x-2 text-slate-400">
                    <ChevronRight className="w-3 h-3 mt-0.5 text-sky-400 flex-shrink-0" />
                    <span>{d}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
              <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">ALTERNATİF AÇIKLAMALAR & AYRIŞMA</h3>
              <div className="space-y-2 text-xs">
                {(drivers.alternatives || []).map((d: string, i: number) => (
                  <div key={i} className="flex items-start space-x-2 text-slate-300">
                    <AlertTriangle className="w-3 h-3 mt-0.5 text-amber-400 flex-shrink-0" />
                    <span>{d}</span>
                  </div>
                ))}
                {(briefing.dissent || []).map((d: string, i: number) => (
                  <div key={`d-${i}`} className="flex items-start space-x-2 text-slate-400">
                    <ShieldAlert className="w-3 h-3 mt-0.5 text-rose-400 flex-shrink-0" />
                    <span>{d}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">KARARI DEĞİŞTİRECEK KOŞULLAR</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(briefing.invalidators || []).map((d: string, i: number) => (
                <div key={i} className="flex items-start space-x-2 text-slate-300 p-2 rounded bg-slate-900/50 border border-slate-800">
                  <AlertTriangle className="w-3 h-3 mt-0.5 text-amber-400 flex-shrink-0" />
                  <span>{d}</span>
                </div>
              ))}
            </div>
          </div>

          {decision.blockedReasons?.length > 0 && (
            <div className="p-5 rounded-2xl bg-rose-950/20 border border-rose-500/30">
              <h3 className="text-sm font-bold font-mono text-rose-300 mb-2">RİSK / DENETİM BLOKLARI</h3>
              <ul className="space-y-1 text-xs text-rose-200">
                {decision.blockedReasons.map((r: string, i: number) => (
                  <li key={i}>• {r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {section === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-xs font-bold font-mono text-slate-200 mb-2">NEDENSELLİK TUTARLILIĞI</h3>
            <div className="text-2xl font-bold font-mono text-sky-300">
              {briefing.causal?.consistencyScore === null || briefing.causal?.consistencyScore === undefined
                ? 'N/A'
                : `%${briefing.causal.consistencyScore}`}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">
              Kırık linkler: {briefing.causal?.brokenLinks?.length ? briefing.causal.brokenLinks.join(', ') : 'yok'}
            </div>
            {(briefing.causal?.alternativeExplanations || []).slice(0, 2).map((e: string, i: number) => (
              <div key={i} className="mt-1 text-[10px] text-amber-300">• {e}</div>
            ))}
          </div>

          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-xs font-bold font-mono text-slate-200 mb-2">SANAL PORTFÖY & BENCHMARK</h3>
            <div className="text-2xl font-bold font-mono text-emerald-300">
              {briefing.paper?.equityReturnPct === null || briefing.paper?.equityReturnPct === undefined
                ? 'N/A'
                : `%${briefing.paper.equityReturnPct}`}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">
              SPX: {briefing.paper?.benchmarkReturnPct === null || briefing.paper?.benchmarkReturnPct === undefined ? 'N/A' : `%${briefing.paper.benchmarkReturnPct}`}
              {' · '}Alpha: {briefing.paper?.alphaPct === null || briefing.paper?.alphaPct === undefined ? 'N/A' : `%${briefing.paper.alphaPct}`}
            </div>
            <div className="mt-1 text-[10px] text-slate-500">{briefing.paper?.note}</div>
          </div>

          <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
            <h3 className="text-xs font-bold font-mono text-slate-200 mb-2">VERİ KAPISI</h3>
            <div className="space-y-1">
              {(briefing.dataGate || []).map((g: any) => (
                <div key={g.assetClass} className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-400">{g.assetClass}</span>
                  <span className={g.ready ? 'text-emerald-300' : 'text-rose-300'}>
                    {g.ready ? 'HAZIR' : `EKSİK${g.missing?.length ? ' · ' + g.missing[0] : ''}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {section === 'scenarios' && (
        <div className="space-y-4">
          {['SHORT', 'MEDIUM', 'LONG'].map((horizon) => (
            <div key={horizon} className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
              <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">
                {horizon === 'SHORT' ? 'KISA VADE (20 bar)' : horizon === 'MEDIUM' ? 'ORTA VADE (60 bar)' : 'UZUN VADE (120 bar)'}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {scenarios.filter((s: any) => s.horizon === horizon).map((s: any) => (
                  <div key={s.id} className="p-4 rounded-xl bg-slate-900/50 border border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-bold font-mono text-sm text-slate-100">{s.name}</span>
                      <span className={`text-xs font-mono ${s.probability === null ? 'text-slate-500' : 'text-amber-300'}`}>
                        {pct(s.probability)}
                      </span>
                    </div>
                    {s.probability !== null && (
                      <div className="mt-2 w-full bg-slate-800 rounded-full h-1.5">
                        <div className="bg-amber-500 h-1.5 rounded-full" style={{ width: `${Number(s.probability) * 100}%` }} />
                      </div>
                    )}
                    {s.probabilityRange && (
                      <div className="mt-1 text-[10px] font-mono text-slate-500">
                        %95 aralık: %{(Number(s.probabilityRange[0]) * 100).toFixed(0)}–%{(Number(s.probabilityRange[1]) * 100).toFixed(0)}
                      </div>
                    )}
                    {s.expectedReturnPct !== null && s.expectedReturnPct !== undefined && (
                      <div className="mt-1 text-[10px] font-mono text-sky-300">
                        Beklenen getiri: {s.expectedReturnPct}%
                        {s.returnRange ? ` (${s.returnRange[0]}% – ${s.returnRange[1]}%)` : ''}
                      </div>
                    )}
                    <div className="mt-2 text-[10px] font-mono text-slate-500">
                      Baz: {s.basis} {s.probability === null ? '· örneklem yetersiz' : ''}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] text-slate-300">
                      {s.conditions.map((c: string, i: number) => <div key={i}>• {c}</div>)}
                    </div>
                    <div className="mt-2 text-[10px] text-rose-300">
                      Geçersiz kılar: {s.invalidators.join(' | ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {section === 'analogs' && (
        <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
          <h3 className="text-sm font-bold font-mono text-slate-200 mb-1">TARİHSEL ANALOGLAR</h3>
          <p className="text-[11px] text-slate-500 mb-3">
            Benzerlik = getiri korelasyonu (60%) + volatilite (20%) + düşüş profili (20%). Nedensellik değildir.
          </p>
          {analogs.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">Yeterli analog bulunamadı.</div>
          ) : (
            <div className="space-y-3">
              {analogs.map((a: any) => (
                <div key={a.id} className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-mono text-slate-100">
                      {a.asset} · {a.label}
                    </div>
                    <div className="text-[11px] font-mono text-amber-300">benzerlik {a.similarity}</div>
                  </div>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                    <div className="text-slate-300">
                      {a.matches.map((m: string, i: number) => <div key={i}>✓ {m}</div>)}
                    </div>
                    <div className="text-rose-300">
                      {a.differences.map((m: string, i: number) => <div key={i}>≠ {m}</div>)}
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-sky-300 font-mono">
                    İleri getiri: {a.forwardReturns.map((f: any) => `${f.horizonBars} bar ${f.returnPct}%`).join(' · ') || 'yok'}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">{a.source}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'analogs' && Array.isArray(briefing.counterExamples) && briefing.counterExamples.length > 0 && (
        <div className="p-5 rounded-2xl bg-rose-950/10 border border-rose-500/20">
          <h3 className="text-sm font-bold font-mono text-rose-300 mb-1">KARŞI ÖRNEKLER</h3>
          <p className="text-[11px] text-slate-500 mb-3">
            Benzer başlangıç koşulları, farklı sonuç. Geçmişten bugüne hatalı örüntü aktarımını önlemek için.
          </p>
          <div className="space-y-2">
            {briefing.counterExamples.map((a: any) => (
              <div key={a.id} className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-slate-200">{a.asset} · {a.label}</span>
                  <span className="text-rose-300">benzerlik {a.similarity}</span>
                </div>
                <div className="mt-1 text-[11px] text-sky-300 font-mono">
                  İleri getiri: {a.forwardReturns?.map((f: any) => `${f.horizonBars} bar ${f.returnPct}%`).join(' · ') || 'yok'}
                </div>
                <div className="mt-1 text-[10px] text-slate-400">
                  {a.differences?.slice(0, 2).join(' | ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'audit' && (
        <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h3 className="text-sm font-bold font-mono text-slate-200">BAĞIMSIZ DENETİM BULGULARI</h3>
            <div className="flex gap-1 text-[10px] font-mono">
              {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((f) => (
                <button
                  key={f}
                  onClick={() => setAuditFilter(f)}
                  className={`px-2 py-1 rounded ${auditFilter === f ? 'bg-amber-500 text-black font-bold' : 'bg-slate-800 text-slate-300'}`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          {filteredFindings.length === 0 ? (
            <div className="p-4 text-xs text-slate-400 flex items-center space-x-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Bu filtrede bulgu yok.</span>
            </div>
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto">
              {filteredFindings.map((f: any) => (
                <div key={f.id} className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${severityClass(f.severity)}`}>{f.severity}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">{f.category}</span>
                    <span className="text-[10px] font-mono text-slate-500">{f.module}{f.file ? ` · ${f.file}${f.line ? ':' + f.line : ''}` : ''}</span>
                  </div>
                  <div className="mt-2 text-xs text-slate-200 font-semibold">{f.claim}</div>
                  <div className="mt-1 text-[11px] text-slate-400 font-mono break-words">{f.evidence}</div>
                  <div className="mt-1 text-[11px] text-emerald-300">Beklenen: {f.expected}</div>
                  <div className="text-[11px] text-rose-300">Gerçek: {f.actual}</div>
                  <div className="mt-1 text-[11px] text-amber-300">Düzeltme: {f.fix}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'agents' && (
        <div className="space-y-3">
          {Array.isArray(briefing.skippedAgents) && briefing.skippedAgents.length > 0 && (
            <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800 text-[11px] text-slate-400">
              Bu turda olay tipine göre çalıştırılmayan ajanlar: {briefing.skippedAgents.join(', ')}
            </div>
          )}
          {agents.map((a: any) => (
            <div key={a.agentId} className="p-4 rounded-xl bg-[#0b0e15] border border-[#1b212f]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <Activity className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold font-mono text-slate-100">{a.agentName}</span>
                  <span className="text-[10px] font-mono text-slate-500">{a.tier}</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                  a.status === 'OK' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : a.status === 'PARTIAL' ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                }`}>{a.status}</span>
              </div>
              <p className="mt-2 text-xs text-slate-300">{a.summary}</p>
              {a.claims?.length > 0 && (
                <div className="mt-2 space-y-1">
                  {a.claims.map((c: any, i: number) => (
                    <div key={i} className="text-[11px] text-slate-400">
                      • {c.text} <span className="text-slate-600">(güven {Math.round(c.confidence * 100)}%)</span>
                    </div>
                  ))}
                </div>
              )}
              {a.risks?.length > 0 && (
                <div className="mt-2 text-[11px] text-amber-300">
                  Riskler: {a.risks.join(' | ')}
                </div>
              )}
              {a.dataGaps?.length > 0 && (
                <div className="mt-1 text-[11px] text-rose-300">
                  Veri boşlukları: {a.dataGaps.join(' | ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === 'calibration' && (
        <div className="p-5 rounded-2xl bg-[#0b0e15] border border-[#1b212f]">
          <h3 className="text-sm font-bold font-mono text-slate-200 mb-3">KALİBRASYON & HAFIZA</h3>
          {!calibration ? (
            <div className="text-xs text-slate-400">Kalibrasyon verisi yok.</div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono">
                {[
                  ['Örneklem', calibration.sampleSize],
                  ['Çözülmüş', calibration.resolved],
                  ['Bekleyen', calibration.pending],
                  ['Yön isabeti', calibration.directionalAccuracy === null ? 'N/A' : `%${calibration.directionalAccuracy}`],
                  ['Brier', calibration.brierScore === null ? 'N/A' : calibration.brierScore],
                  ['Ort. getiri', calibration.avgReturnPct === null ? 'N/A' : `%${calibration.avgReturnPct}`]
                ].map(([label, value]) => (
                  <div key={String(label)} className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                    <div className="text-[10px] text-slate-500">{label}</div>
                    <div className="text-sm font-bold text-slate-200">{String(value)}</div>
                  </div>
                ))}
              </div>
              <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800 text-xs text-slate-300">
                {calibration.note}
              </div>
              <div className="flex items-center space-x-2 text-[11px] text-slate-500">
                <Database className="w-3.5 h-3.5" />
                <span>Append-only hafıza: tahminler sonradan değiştirilemez; yalnızca OUTCOME eklenir.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default FactoryPanel;

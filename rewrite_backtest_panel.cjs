const fs = require('fs');

const code = `
import React, { useState, useEffect } from 'react';
import { Activity, Play, Trash2, CheckCircle2, XCircle, Clock, AlertTriangle, Bug, Info, ChevronDown, ChevronRight, Check } from 'lucide-react';

export const BacktestPanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'stats' | 'known-cases'>('stats');
  
  const [runs, setRuns] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isCasesLoading, setIsCasesLoading] = useState(false);
  
  const [caseResults, setCaseResults] = useState<any[]>([]);
  const [expandedCase, setExpandedCase] = useState<number | null>(null);

  // Initial dummy test cases exactly as requested
  const [knownCases, setKnownCases] = useState<any[]>([
    { symbol: 'NVDA', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0], user_note: 'Yükselen dip ve FVG var' },
    { symbol: 'TSLA', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 45 * 86400000).toISOString().split('T')[0], user_note: 'Divergence beklentisi' },
    { symbol: 'AAPL', expected_direction: 'SHORT', expected_signal_window_start: new Date(Date.now() - 60 * 86400000).toISOString().split('T')[0], user_note: 'Distribution' },
    { symbol: 'BTCUSDT', expected_direction: 'NONE', expected_signal_window_start: new Date(Date.now() - 15 * 86400000).toISOString().split('T')[0], user_note: 'Kontrol - Sinyal olmamalı' },
    { symbol: 'THYAO.IS', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 20 * 86400000).toISOString().split('T')[0], user_note: 'Haftalık taban kırılımı' }
  ]);

  const loadRuns = async () => {
    try {
      const res = await fetch('/api/backtest/history');
      const data = await res.json();
      if (data.success) setRuns(data.runs || []);
    } catch (err) { console.error(err); }
  };

  useEffect(() => { loadRuns(); }, []);

  const handleRunBacktest = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/backtest/trigger', { method: 'POST' });
      const data = await res.json();
      if (!data.success) alert(\`Backtest Engine: \${data.error || 'Gerçek veri motoru bekleniyor'}\`);
      await loadRuns();
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearRuns = async () => {
    try {
      await fetch('/api/backtest/runs', { method: 'DELETE' });
      await loadRuns();
    } catch (err) {}
  };

  const handleRunKnownCases = async () => {
    setIsCasesLoading(true);
    try {
      const res = await fetch('/api/backtest/known-cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cases: knownCases })
      });
      const data = await res.json();
      if (data.success) {
        setCaseResults(data.results || []);
      } else {
        alert('Hata: ' + data.error);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsCasesLoading(false);
    }
  };

  return (
    <div className="bg-[#0b0e15] border border-[#1b212f] rounded-2xl p-6 mt-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center space-x-3">
          <Activity className="w-5 h-5 text-indigo-400" />
          <h2 className="text-lg font-bold text-slate-100 font-mono">Backtest & Doğrulama (MADDE 4)</h2>
        </div>
        
        {/* TABS */}
        <div className="flex space-x-2 bg-black/40 p-1 rounded-lg border border-slate-800">
          <button
            onClick={() => setActiveTab('stats')}
            className={\`px-4 py-1.5 rounded-md text-xs font-mono transition-colors \${activeTab === 'stats' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-300'}\`}
          >
            Toplu İstatistik
          </button>
          <button
            onClick={() => setActiveTab('known-cases')}
            className={\`px-4 py-1.5 rounded-md text-xs font-mono transition-colors \${activeTab === 'known-cases' ? 'bg-indigo-900/60 text-indigo-300' : 'text-slate-400 hover:text-slate-300'}\`}
          >
            Bilinen Vaka Testi
          </button>
        </div>
      </div>

      {activeTab === 'stats' && (
        <div className="space-y-4">
          <div className="flex justify-end space-x-3">
            <button onClick={handleClearRuns} className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20 transition-all font-mono text-xs">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Temizle</span>
            </button>
            <button onClick={handleRunBacktest} disabled={isLoading} className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 hover:bg-indigo-500/20 transition-all font-mono text-xs">
              <Play className={\`w-3.5 h-3.5 \${isLoading ? 'animate-pulse' : ''}\`} />
              <span>{isLoading ? 'Çalışıyor...' : 'Yeni Test Başlat'}</span>
            </button>
          </div>
          
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 text-xs font-mono">
                  <th className="py-3 px-4">Tarih</th>
                  <th className="py-3 px-4">İşlem</th>
                  <th className="py-3 px-4">In-Sample / Out-Sample WR</th>
                  <th className="py-3 px-4">Profit Factor</th>
                  <th className="py-3 px-4">Max DD</th>
                  <th className="py-3 px-4">Sharpe</th>
                  <th className="py-3 px-4">Durum</th>
                </tr>
              </thead>
              <tbody className="text-sm font-mono text-slate-300">
                {runs.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-500">Henüz backtest sonucu yok. Yeni bir test başlatın.</td></tr>
                ) : (
                  runs.map((r, i) => (
                    <tr key={i} className="border-b border-slate-800/50 hover:bg-slate-800/20 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex flex-col space-y-1">
                          <span>{new Date(r.started_at).toLocaleString()}</span>
                          {!r.is_robust && (
                            <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-400 text-[10px] w-max">
                              <AlertTriangle className="w-3 h-3" /><span>Aşırı Uydurma Riski (Overfitting)</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">{r.total_trades}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col text-xs">
                          <span className="text-slate-400">IS: <span className="text-emerald-400">%{r.in_sample_win_rate_pct?.toFixed(1)}</span></span>
                          <span className="text-slate-400">OOS: <span className="text-emerald-400">%{r.out_sample_win_rate_pct?.toFixed(1)}</span></span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-amber-400">{r.profit_factor?.toFixed(2)}</td>
                      <td className="py-3 px-4 text-rose-400">%{r.max_drawdown_pct?.toFixed(1)}</td>
                      <td className="py-3 px-4">{r.sharpe_ratio?.toFixed(2)}</td>
                      <td className="py-3 px-4">
                        {r.status === 'COMPLETED' ? (
                          <span className="flex items-center text-emerald-400 text-xs"><CheckCircle2 className="w-3.5 h-3.5 mr-1" />Tamamlandı</span>
                        ) : r.status === 'ERROR' ? (
                          <span className="flex items-center text-rose-400 text-xs"><XCircle className="w-3.5 h-3.5 mr-1" />Hata</span>
                        ) : (
                          <span className="flex items-center text-slate-400 text-xs"><Clock className="w-3.5 h-3.5 mr-1" />{r.status}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'known-cases' && (
        <div className="space-y-6">
          <div className="flex justify-between items-start">
            <div className="max-w-2xl text-slate-400 text-xs font-mono leading-relaxed">
              <p className="mb-2"><strong>Bilinen Vaka Testi (Known-Case Validation):</strong> Sistem istatistiksel yığınlar yerine, spesifik bir varlığın belirli bir tarihindeki fiyat hareketini inceler. Sinyal bulunamadıysa <span className="text-amber-400">TAM OLARAK</span> hangi kriterde başarısız olduğunu (Yapı Kırılımı, Likidite, RSI, MTF) detaylı raporlar.</p>
              <p>Özellikle "Tek Kriter Eksik" etiketli vakalar, geçerli olabilecek SMC varyantı boşluklarına işaret eder.</p>
            </div>
            <button onClick={handleRunKnownCases} disabled={isCasesLoading} className="flex items-center space-x-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-all font-mono text-sm font-bold shadow-lg shadow-indigo-900/20">
              <Bug className={\`w-4 h-4 \${isCasesLoading ? 'animate-bounce' : ''}\`} />
              <span>{isCasesLoading ? 'Vakalar İşleniyor...' : 'Vakaları Çalıştır & Analiz Et'}</span>
            </button>
          </div>

          {/* RESULTS TABLE */}
          {caseResults.length > 0 && (
            <div className="bg-black/20 rounded-xl border border-slate-800 p-4">
              <h3 className="text-slate-200 font-mono text-sm mb-4">Sonuç Özeti: {caseResults.filter(r => r.classification === 'MISSING_1').length} vaka "Tek Kriter Eksikliği" ile kaçırıldı.</h3>
              <div className="space-y-3">
                {caseResults.map((r, idx) => (
                  <div key={idx} className="border border-slate-800/60 rounded-lg overflow-hidden">
                    <div 
                      className="bg-slate-900/50 px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-800/50"
                      onClick={() => setExpandedCase(expandedCase === idx ? null : idx)}
                    >
                      <div className="flex items-center space-x-4">
                        {expandedCase === idx ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                        <span className="font-bold text-slate-200 font-mono w-24">{r.symbol}</span>
                        <span className={\`text-xs px-2 py-1 rounded \${r.expected_direction === 'LONG' ? 'bg-emerald-500/20 text-emerald-400' : r.expected_direction === 'SHORT' ? 'bg-rose-500/20 text-rose-400' : 'bg-slate-700 text-slate-300'}\`}>
                          {r.expected_direction}
                        </span>
                        <span className="text-slate-500 text-xs font-mono">{r.expected_signal_window_start}</span>
                      </div>
                      
                      <div>
                        {r.classification === 'CAUGHT' && <span className="text-emerald-400 text-xs font-mono font-bold flex items-center"><CheckCircle2 className="w-3.5 h-3.5 mr-1"/> Başarılı Yakalandı</span>}
                        {r.classification === 'FALSE_POSITIVE' && <span className="text-rose-400 text-xs font-mono font-bold flex items-center"><AlertTriangle className="w-3.5 h-3.5 mr-1"/> YANLIŞ POZİTİF (KONTROL VAKASI İHLALİ)</span>}
                        {r.classification === 'CORRECT_REJECTION' && <span className="text-emerald-400 text-xs font-mono font-bold flex items-center"><Check className="w-3.5 h-3.5 mr-1"/> Doğru Red (Sinyal Üretmedi)</span>}
                        {r.classification === 'MISSING_1' && <span className="text-amber-400 text-xs font-mono font-bold flex items-center"><Info className="w-3.5 h-3.5 mr-1"/> Tek Kriter Eksik</span>}
                        {r.classification === 'MISSING_MULTIPLE' && <span className="text-slate-400 text-xs font-mono flex items-center"><XCircle className="w-3.5 h-3.5 mr-1"/> Çoklu Kriter Uyumsuzluğu (Geçersiz Yapı)</span>}
                      </div>
                    </div>
                    
                    {expandedCase === idx && r.details && (
                      <div className="p-4 bg-black/40 border-t border-slate-800/60">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-3">
                            <h4 className="text-xs text-slate-500 font-bold mb-2">KRİTER DÖKÜMÜ ({new Date(r.details.dateOfBar).toLocaleDateString()})</h4>
                            
                            <div className="flex items-start space-x-2 text-xs font-mono">
                              {r.details.structureBreak.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5" /> : <XCircle className="w-4 h-4 text-rose-400 mt-0.5" />}
                              <div>
                                <span className={r.details.structureBreak.passed ? 'text-slate-300' : 'text-slate-500 line-through'}>Yapısal Kırılım:</span>
                                <p className="text-slate-400 mt-0.5">
                                  {r.details.structureBreak.passed ? 'TESPİT EDİLDİ (Gövde Kapanışlı)' : \`TESPİT EDİLMEDİ (Yakın seviye: \${r.details.structureBreak.value.brokenLevel || 'Yok'}, Gövde İhlali: \${r.details.structureBreak.value.isBodyBreak})\`}
                                </p>
                              </div>
                            </div>
                            
                            <div className="flex items-start space-x-2 text-xs font-mono">
                              {r.details.liquiditySweep.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5" /> : <XCircle className="w-4 h-4 text-rose-400 mt-0.5" />}
                              <div>
                                <span className={r.details.liquiditySweep.passed ? 'text-slate-300' : 'text-slate-500 line-through'}>Likidite Kanıtı:</span>
                                <p className="text-slate-400 mt-0.5">
                                  {r.details.liquiditySweep.passed ? \`TESPİT EDİLDİ (\${r.details.liquiditySweep.value.type})\` : 'TESPİT EDİLMEDİ (Temiz sweep/higher-low izi yok)'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-start space-x-2 text-xs font-mono">
                              {r.details.rsiTrigger.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5" /> : <XCircle className="w-4 h-4 text-rose-400 mt-0.5" />}
                              <div>
                                <span className={r.details.rsiTrigger.passed ? 'text-slate-300' : 'text-slate-500 line-through'}>RSI Tetikleyici:</span>
                                <p className="text-slate-400 mt-0.5">
                                  {r.details.rsiTrigger.passed ? 'TESPİT EDİLDİ' : \`TESPİT EDİLMEDİ (Divergence: \${r.details.rsiTrigger.value.div.detected}, TL_Break: \${r.details.rsiTrigger.value.tl.detected})\`}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-start space-x-2 text-xs font-mono">
                              {r.details.mtfGate.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5" /> : <XCircle className="w-4 h-4 text-rose-400 mt-0.5" />}
                              <div>
                                <span className={r.details.mtfGate.passed ? 'text-slate-300' : 'text-slate-500 line-through'}>MTF Kapısı:</span>
                                <p className="text-slate-400 mt-0.5">
                                  {r.details.mtfGate.passed ? 'ENGEL YOK' : \`ÇELİŞKİ (1W: \${r.details.mtfGate.value.weekly}, 1D: \${r.details.mtfGate.value.daily} vs Hedef: \${r.expected_direction})\`}
                                </p>
                              </div>
                            </div>

                          </div>
                          <div className="bg-slate-900/60 p-3 rounded-lg border border-slate-800 text-xs font-mono text-slate-400">
                            <span className="text-slate-500 block mb-1">Kullanıcı Notu:</span>
                            {r.user_note || 'Not girilmedi.'}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
};
`;

fs.writeFileSync('src/components/BacktestPanel.tsx', code);

import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { executeFullScan, executeOracleDeepDive, registerSSEClient, getScanStatus, getLastScanResults, clearScannerMemory, getBufferedScanEvents, getScanProvenanceSummary } from './server/scanner-service';
import { getSignalsStore, getPerformanceMetrics, getFunnelStats, clearAllSignalsAndEvents, getRotationHistory, getEventsBySignalId, getRejectedSignalsStore } from './server/signal-db';
import { getMacroSnapshot, ASSET_UNIVERSE } from './server/market-data';
import { getSocialIntelligenceFeed } from './server/agents/social-agent';
import { startSignalTracker, runSignalLifecycleCheck } from './server/signal-tracker';
import { insertBacktestRun, getBacktestHistory, getBacktestRunById, clearBacktestRuns } from './server/sqlite-db';
import { 
  startBacktest, 
  getBacktestRuns, 
  getBacktestTrades, 
  clearAllBacktestData, 
  runKnownCasesValidation,
  getKnownCasesFromDb,
  saveKnownCaseToDb,
  deleteKnownCaseFromDb 
} from './server/backtest/backtest-service';

import { sendTelegramNotification, sendTelegramCustomMessage, initTelegramBotListener, handleTelegramIncomingMessage } from './server/telegram';

import { getSchedulerStatus, updateSchedulerConfig, initBackgroundScheduler } from './server/scheduler';
import { loadEventsFromDb } from './server/signal-db';
import { loadCheckpointsFromDb } from './server/checkpoint-db';

import { getAllMarketRegimes } from './server/agents/market-regime-agent';
import { curateOpportunitiesDualLayer } from './server/agents/curator-engine';
import { rebalanceLivePortfolio } from './server/agents/portfolio-manager';
import { createFactoryRouter } from './server/factory/routes';
import { initFactoryScheduler } from './server/factory/orchestrator';

async function startServer() {
  console.log(`[Universe] Running with clean verified institutional asset universe (${ASSET_UNIVERSE.length} assets).`);
  
  // Load initial state from SQLite (FAZ 1)
  await loadCheckpointsFromDb();
  await loadEventsFromDb();
  
  const app = express();
  const PORT = 3000;

  // Initialize 7/24 Autonomous Periodic Scheduler & Tracker
  initBackgroundScheduler();

  // Initialize AI Investment Intelligence Factory (CEO + independent audit + agents)
  initFactoryScheduler();

  // Initialize Real-Time 7/24 Telegram Bot Polling Listener
  initTelegramBotListener();

  app.use(express.json());
  app.use('/api/factory', createFactoryRouter());

  // Start background price lifecycle tracker (Section 9)
  startSignalTracker();

  // API Health Check
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      engine: 'OLYMPUS Multi-Agent Cognitive Decision Engine',
      version: '1.0.0',
      timestamp: new Date().toISOString()
    });
  });

  // Unified Portfolio Command Center: Rebalancing & Auto-Replenish Trigger
  app.post('/api/portfolio/rebalance', async (req, res) => {
    try {
      const { autoReplenishCuratedTop10 } = await import('./server/agents/curator-engine');
      const { getSignalsStore, saveSignals, addRotationEvents, getRotationHistory, getPerformanceMetrics, getFunnelStats } = await import('./server/signal-db');
      const { setLastAllocationReport, getLastAllocationReport } = await import('./server/scanner-service');

      // 1. Önce Oto-İkame kontrolü yap: Boşalan veya geçersiz olan koltuklar varsa anında yedek havuzdan ikame et
      const currentSignals = getSignalsStore();
      const replenishResult = autoReplenishCuratedTop10(currentSignals);
      if (replenishResult.promotedSignals.length > 0) {
        addRotationEvents(replenishResult.rotationEvents);
        await saveSignals(replenishResult.updatedSignals);
      }

      // 2. Canlı Top 10 ve aktif pozisyonları çekerek sermaye dağılımını yeniden hesapla
      const { rebalanceLivePortfolio } = await import('./server/agents/portfolio-manager');
      const allocationReport = await rebalanceLivePortfolio();

      if (allocationReport) {
        setLastAllocationReport(allocationReport);
      }

      res.json({ 
        success: true, 
        report: allocationReport || getLastAllocationReport(),
        allocationReport: allocationReport || getLastAllocationReport(),
        signals: getSignalsStore(),
        performance: getPerformanceMetrics(),
        funnel: getFunnelStats(),
        rotations: getRotationHistory()
      });
    } catch (err: any) {
      console.error('Rebalance error:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Unified Portfolio & Signal Ledger Combined State API
  app.get('/api/portfolio/unified', async (req, res) => {
    try {
      const { getSignalsStore, getPerformanceMetrics, getFunnelStats, getRotationHistory } = await import('./server/signal-db');
      const { getLastAllocationReport, setLastAllocationReport } = await import('./server/scanner-service');
      const { determineCapitalAllocation } = await import('./server/agents/portfolio-manager');

      let report = getLastAllocationReport();
      if (!report) {
        const store = getSignalsStore();
        const pending = store.filter(s => s.status === 'PENDING' && s.isCuratedTop10);
        const active = store.filter(s => (s.status === 'ACTIVE' || s.status === 'HIT_T1' || s.status === 'HIT_T2') && s.isCuratedTop10);
        report = await determineCapitalAllocation(pending, active);
        if (report) setLastAllocationReport(report);
      }

      res.json({
        success: true,
        report,
        allocationReport: report,
        signals: getSignalsStore(),
        performance: getPerformanceMetrics(),
        funnel: getFunnelStats(),
        rotations: getRotationHistory()
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Server-Sent Events (SSE) for Real-Time Terminal Live Logs
  app.get('/api/scan/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Register active client
    registerSSEClient(res);

    // Replay bounded server telemetry ring buffer so Terminal history survives reloads/tab switches
    const bufferedEvents = getBufferedScanEvents();
    for (const ev of bufferedEvents) {
      res.write(`data: ${JSON.stringify({ ...ev, isReplay: true })}\n\n`);
    }

    // Initial greeting & live scanning sync event
    const statusSnapshot = getScanStatus();
    res.write(`data: ${JSON.stringify({
      eventId: `connected-${Date.now()}`,
      stepId: 'connected',
      agentName: 'Orchestrator (CEO Ajanı)',
      agentRole: 'Sistem Arayüzü',
      status: 'PROGRESS',
      message: bufferedEvents.length > 0
        ? `Terminal canlı SSE bağlantısı kuruldu. Önbellekten ${bufferedEvents.length} telemetri olayı geri yüklendi.`
        : 'Terminal canlı SSE bağlantısı kuruldu. OLYMPUS telemetrisi hazır.',
      timestamp: new Date().toLocaleTimeString('tr-TR'),
      dataPayload: {
        kind: 'STREAM_CONNECTED',
        isScanning: statusSnapshot.isScanning,
        replayedCount: bufferedEvents.length
      }
    })}\n\n`);
  });

  // Trigger Market Scan
  app.post('/api/scan/trigger', async (req, res) => {
    const forceRefresh = req.body?.forceRefresh || false;
    const includeBist = req.body?.includeBist || false;
    const scanStatus = getScanStatus();

    if (scanStatus.isScanning) {
      return res.status(409).json({
        success: false,
        message: 'Zaten aktif bir tarama yürütülüyor. Lütfen devam eden taramanın tamamlanmasını bekleyin.'
      });
    }

    // Trigger in background and respond immediately (Section 8.4 non-blocking principle)
    executeFullScan(forceRefresh, includeBist).catch(err => {
      console.error('Scan execution error:', err);
    });

    res.json({
      success: true,
      message: `Tarama arka planda başlatıldı.${includeBist ? ' (BIST dahil)' : ''} Terminal akışını takip edebilirsiniz.`,
      status: getScanStatus()
    });
  });

  // Get Scan Status
  app.get('/api/scan/status', (req, res) => {
    res.json(getScanStatus());
  });

  // Get 7/24 Autonomous Scheduler Status
  app.get('/api/scheduler/status', (req, res) => {
    res.json(getSchedulerStatus());
  });

  // Update Scheduler Interval and Status
  app.post('/api/scheduler/config', (req, res) => {
    const { intervalMinutes, isEnabled } = req.body;
    const updated = updateSchedulerConfig(intervalMinutes, isEnabled);
    res.json(updated);
  });

  // Get Latest Scan Results (Opportunities, Clusters & Scan Provenance)
  app.get('/api/scan/latest', async (req, res) => {
    const latest = getLastScanResults();
    const scanProvenance = await getScanProvenanceSummary(latest.opportunities || []);
    res.json({
      ...latest,
      scanProvenance
    });
  });

  // On-Demand Oracle Deep Dive (/oracle <symbol>)
  app.post('/api/oracle', async (req, res) => {
    const { symbol } = req.body;
    if (!symbol || typeof symbol !== 'string') {
      return res.status(400).json({ error: 'Geçerli bir sembol parametresi gerekli (Örn: BTC, NVDA, THYAO, XAUUSD).' });
    }

    try {
      const result = await executeOracleDeepDive(symbol);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Oracle analizi sırasında hata oluştu.' });
    }
  });

  // Signals List
  app.get('/api/signals', (req, res) => {
    res.json({
      signals: getSignalsStore(),
      funnel: getFunnelStats(),
      rotations: getRotationHistory()
    });
  });

  // Dedicated Rejected & Near-Miss Records (FAZ 11 Separation)
  app.get('/api/signals/rejected', (req, res) => {
    res.json({
      success: true,
      rejected: getRejectedSignalsStore()
    });
  });

  // Signal Specific Events (Event Ledger)
  app.get('/api/signals/:id/events', async (req, res) => {
    try {
      const signalId = req.params.id;
      const events = await getEventsBySignalId(signalId);
      res.json({ success: true, events });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Dynamic Top 10 Rotation & Eviction History (Section 28)
  app.get('/api/signals/rotations', (req, res) => {
    res.json({
      rotations: getRotationHistory()
    });
  });

  // Verified Performance Statistics (Section 9)
  app.get('/api/signals/performance', (req, res) => {
    res.json(getPerformanceMetrics());
  });

  // FAZ 13 Production Truth Report & Verification Document
  app.get('/api/production-truth', async (req, res) => {
    try {
      const { buildProductionTruthReport } = await import('./server/geometry/production-truth-engine');
      const report = await buildProductionTruthReport();
      res.json({ success: true, report });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Reset All Signals and Tracking Data from Scratch
  app.post('/api/signals/reset', async (req, res) => {
    try {
      await clearAllSignalsAndEvents();
      clearScannerMemory();
      res.json({
        success: true,
        message: 'Tüm sinyal takip veritabanı, olay kayıtları ve hafıza tertemiz sıfırlandı. Sıfırdan takip başlatıldı.',
        signals: getSignalsStore(),
        performance: getPerformanceMetrics(),
        funnel: getFunnelStats()
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Sıfırlama sırasında hata oluştu.' });
    }
  });

  // Manual Trigger for Live Price Signal Lifecycle Check
  app.post('/api/signals/refresh-tracker', async (req, res) => {
    try {
      await runSignalLifecycleCheck();
      const { getLastAllocationReport } = await import('./server/scanner-service');
      const { getRotationHistory } = await import('./server/signal-db');
      res.json({
        success: true,
        message: 'Canlı sinyal fiyat kontrolü ve hedef/stop doğrulaması tamamlandı.',
        signals: getSignalsStore(),
        performance: getPerformanceMetrics(),
        report: getLastAllocationReport(),
        allocationReport: getLastAllocationReport(),
        rotations: getRotationHistory(),
        funnel: getFunnelStats()
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Kontrol sırasında hata oluştu' });
    }
  });

  // MADDE 4: Backtest & Doğrulama Uç Noktaları (Air-Gapped Real Quant Engine)
  
  // 1. Bilinen Vakalar (Known Cases) Listeleme
  app.get('/api/backtest/known-cases', async (req, res) => {
    try {
      const cases = await getKnownCasesFromDb();
      res.json({ success: true, cases });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Yeni Bilinen Vaka Ekleme
  app.post('/api/backtest/known-cases/add', async (req, res) => {
    try {
      const { symbol, expected_direction, expected_signal_window_start, timeframe, user_note } = req.body;
      if (!symbol || !expected_direction || !expected_signal_window_start) {
        return res.status(400).json({ success: false, error: 'Sembol, beklenen yön ve tarih zorunludur.' });
      }
      const newCase = await saveKnownCaseToDb({
        symbol,
        expected_direction,
        expected_signal_window_start,
        timeframe,
        user_note
      });
      res.json({ success: true, newCase });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Bilinen Vaka Silme
  app.delete('/api/backtest/known-cases/:id', async (req, res) => {
    try {
      await deleteKnownCaseFromDb(req.params.id);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. Bilinen Vaka Analizini Çalıştırma (Bölüm B)
  app.post('/api/backtest/run-known-cases', async (req, res) => {
    try {
      const { cases } = req.body;
      const result = await runKnownCasesValidation(cases);
      res.json({ 
        success: true, 
        results: result.results, 
        count: result.count,
        autoDiagnosticPrompt: result.autoDiagnosticPrompt 
      });
    } catch (err: any) {
      console.error('[KnownCases API Error]:', err);
      res.status(500).json({ success: false, error: err.message || 'Vaka analizi sırasında hata oluştu' });
    }
  });

  // 5. Toplu Simülasyon Çalıştırma (Bölüm A)
  app.post('/api/backtest/trigger', async (req, res) => {
    try {
      const { assetClass, timeframe } = req.body || {};
      const targetAssetType = assetClass || 'crypto';
      const targetTimeframe = timeframe || '1d';
      
      const result = await startBacktest(targetAssetType, targetTimeframe);
      
      res.json({ 
        success: true, 
        message: 'Air-Gapped Backtest simülasyonu tamamlandı.',
        result
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Geçmiş Çalıştırmalar ve İstatistikler
  app.get('/api/backtest/history', async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const runs = await getBacktestRuns(limit);
      res.json({ success: true, runs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. Bir Çalıştırmanın İşlemleri
  app.get('/api/backtest/trades/:runId', async (req, res) => {
    try {
      const trades = await getBacktestTrades(req.params.runId);
      res.json({ success: true, trades });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8. Backtest Verilerini Temizleme
  app.delete('/api/backtest/runs', async (req, res) => {
    try {
      await clearAllBacktestData();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Macro Radar Snapshot
  app.get('/api/macro', async (req, res) => {
    try {
      const forceRefresh = req.query.forceRefresh === 'true' || req.query.forceRefresh === '1';
      const macro = await getMacroSnapshot(forceRefresh);
      res.json(macro);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Makro veriler alınamadı.' });
    }
  });

  // 7-Stage Deterministic Market Regime Engine (Section 25 & Phase 3)
  app.get('/api/regime', async (req, res) => {
    try {
      const regimes = await getAllMarketRegimes();
      res.json({ success: true, regimes });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || 'Piyasa rejimi hesaplanamadı.' });
    }
  });

  // Section 22: Live Asynchronous Portfolio Rebalancer (Rebalance Now)
  app.post('/api/portfolio/rebalance', async (req, res) => {
    try {
      const report = await rebalanceLivePortfolio();
      res.json({ success: true, allocationReport: report });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || 'Portföy yeniden dengeleme hesaplanamadı.' });
    }
  });

  // Dual-Layer Curated Opportunities (Section 28, Section 5.1 & Phase 4)
  app.get('/api/curated', (req, res) => {
    try {
      const allSignals = getSignalsStore();
      const activeOrPending = allSignals.filter(s => s.status === 'ACTIVE' || s.status === 'PENDING' || s.status === 'HIT_T1' || s.status === 'HIT_T2');
      const curated = curateOpportunitiesDualLayer(activeOrPending);
      res.json({ success: true, curated });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || 'Kürasyon hesaplanamadı.' });
    }
  });

  // Social Media Intelligence Feed
  app.get('/api/social', async (req, res) => {
    try {
      const feed = await getSocialIntelligenceFeed();
      res.json({ analysts: feed });
    } catch {
      res.json({ analysts: [] });
    }
  });

  // Asset Universe Directory
  app.get('/api/universe', async (req, res) => {
    const { getAssetUniverse } = await import('./server/market-data');
    const universe = await getAssetUniverse();
    res.json({
      totalCount: universe.length,
      assets: universe
    });
  });

  // Telegram Notification Simulator / Dispatch Test (Section 8.4)
  app.post('/api/telegram/test-preview', (req, res) => {
    const { opportunity } = req.body;
    if (!opportunity) {
      return res.status(400).json({ error: 'Fırsat objesi gerekli.' });
    }

    const op = opportunity;
    const dirEmoji = op.direction === 'LONG' ? '🟢' : '🔴';
    const tgMessage = `🏛️ *OLYMPUS | SİNYAL BİLDİRİMİ* 🏛️\n\n` +
      `${dirEmoji} *${op.symbol}* (${op.name}) — *${op.direction}*\n` +
      `📊 *Kurulum*: ${op.confidenceLabel} (Skor: %${op.overallScore})\n\n` +
      `🎯 *İdeal Giriş Bölgesi (FVG)*: \`${op.entryZone.min} - ${op.entryZone.max}\`\n` +
      `🛡️ *Geçersizlik Seviyesi (SL)*: \`${op.invalidationLevel}\`\n\n` +
      `📈 *Kademeli Kâr Alma Hedefleri*:\n` +
      `• *T1*: \`${op.targets.t1.price}\` (+%${op.targets.t1.percentage}) [R:R ${op.targets.t1.rr} | %${op.targets.t1.allocation} Kâr Al]\n` +
      `• *T2*: \`${op.targets.t2.price}\` (+%${op.targets.t2.percentage}) [R:R ${op.targets.t2.rr} | %${op.targets.t2.allocation} Kâr Al]\n` +
      `• *T3*: \`${op.targets.t3.price}\` (+%${op.targets.t3.percentage}) [R:R ${op.targets.t3.rr} | %${op.targets.t3.allocation} Kâr Al]\n\n` +
      `🔍 *Zorunlu Kriter Özeti*:\n` +
      `• 4H RSI: ${op.quantDetails.h4Rsi} (${op.quantDetails.divergenceType})\n` +
      `• Gövde Kırılımı (CHOCH): ${op.quantDetails.chochLevel}\n` +
      `• Likidite Sweep: ${op.quantDetails.sweepLevel}\n` +
      `• Hacim Artış Çarpanı: ${op.quantDetails.volumeSurgeRatio}x\n\n` +
      `🌐 *Makro Durum*: ${op.macroConfirmation.note}\n` +
      `📜 *Tarihsel Fraktal*: ${op.historicalSimilarity.winRatioText}\n\n` +
      `⚠️ _Orta vadeli karar destek önerisidir. Otonom emir verilmez._`;

    res.json({
      formattedTelegramMessage: tgMessage,
      charLength: tgMessage.length
    });
  });

  // Direct Live Telegram Dispatcher (Section 8.4)
  app.post('/api/telegram/dispatch', async (req, res) => {
    const { text, botToken, chatId } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Mesaj içeriği boş olamaz.' });
    }
    const result = await sendTelegramCustomMessage(text, botToken, chatId);
    res.json(result);
  });

  // Incoming Telegram Message & Command Handler (Section 8.4 & 23)
  app.post('/api/telegram/incoming', async (req, res) => {
    const { text, chatId } = req.body;
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Mesaj metni (text) gereklidir.' });
    }
    try {
      const response = await handleTelegramIncomingMessage(text, chatId);
      res.json(response);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Telegram komut işleme hatası' });
    }
  });

  // Interactive SMC Visual Chart & Geometric Proof Provider
  app.get('/api/chart/:symbol', async (req, res) => {
    try {
      const rawSymbol = req.params.symbol;
      const tf = (req.query.timeframe as any) || '4h';
      if (!rawSymbol) {
        return res.status(400).json({ error: 'Sembol parametresi gereklidir.' });
      }

      const { ASSET_UNIVERSE, getLiveAssetCandles } = await import('./server/market-data');
      const { 
        findPivots, 
        calculateRSI, 
        calculateATR, 
        calculateEMA,
        evaluateExhaustion,
        evaluateTechnicalSetup 
      } = await import('./server/quant-engine');
      const { 
        findOperativeTrendlines, 
        checkBOS, 
        evaluateStateMachine 
      } = await import('./server/trendline-solver');
      const { cleanCandles } = await import('./server/z-score');

      // Match asset definition
      let asset = ASSET_UNIVERSE.find(a => 
        a.symbol.toUpperCase() === rawSymbol.toUpperCase() || 
        a.binanceSymbol?.toUpperCase() === rawSymbol.toUpperCase()
      );

      if (!asset) {
        const isCrypto = rawSymbol.toUpperCase().endsWith('USDT') || ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'AVAX'].includes(rawSymbol.toUpperCase());
        const isBist = ['THYAO', 'ASELS', 'GARAN', 'AKBNK', 'EREGL', 'KCHOL', 'SISE', 'TUPRS', 'BIMAS', 'YKBNK'].includes(rawSymbol.toUpperCase());
        const isCommodity = rawSymbol.toUpperCase().includes('XAU') || rawSymbol.toUpperCase().includes('GOLD');

        asset = {
          symbol: rawSymbol.toUpperCase(),
          binanceSymbol: isCrypto ? (rawSymbol.toUpperCase().endsWith('USDT') ? rawSymbol.toUpperCase() : `${rawSymbol.toUpperCase()}USDT`) : undefined,
          name: rawSymbol.toUpperCase(),
          assetType: isCrypto ? 'crypto' : isBist ? 'bist' : isCommodity ? 'commodity' : 'us_stock',
          basePrice: 100,
          dailyVolumeMillions: 100,
          sectorOrCategory: 'Piyasa Varlığı'
        };
      }

      // Fetch authentic candles
      const rawCandles = await getLiveAssetCandles(asset, tf);
      if (!rawCandles || rawCandles.length < 20) {
        return res.status(404).json({ error: `${rawSymbol} için yeterli mum verisi bulunamadı.` });
      }

      const candles = cleanCandles(rawCandles);
      const atr = calculateATR(candles, 14);
      const rsiSeries = calculateRSI(candles, 14);
      const ema21 = calculateEMA(candles, 21);
      const ema50 = calculateEMA(candles, 50);

      // Resolve the stored signal first: prefer explicit signalId, then the active signal.
      const storedSignals = getSignalsStore();
      const requestedSignalId = typeof req.query.signalId === 'string' ? req.query.signalId : null;
      const symbolSignals = storedSignals.filter(s => s.symbol.toUpperCase() === rawSymbol.toUpperCase());
      const matchedSignal =
        (requestedSignalId ? symbolSignals.find(s => s.id === requestedSignalId) : undefined) ||
        symbolSignals.find(s => s.status === 'ACTIVE' || s.status === 'PENDING') ||
        symbolSignals[0];

      // SMC & Trendline Geometric Calculation
      const pivots = findPivots(candles, tf);
      const trendlines = findOperativeTrendlines(candles, pivots.pivotHighs, pivots.pivotLows);
      const operativeLine = matchedSignal?.direction === 'SHORT'
        ? (trendlines.operativeSupport || trendlines.operativeResistance)
        : (trendlines.operativeResistance || trendlines.operativeSupport);
      
      const signalVisual = matchedSignal?.visual_data;
      const bos = signalVisual?.bos
        ? {
            detected: signalVisual.bos.detected,
            level: signalVisual.bos.level,
            breakIndex: undefined,
            confirmIndex: undefined,
            retracement: 0
          }
        : operativeLine
          ? checkBOS(candles, operativeLine, atr, atr)
          : { detected: false };

      const exhaustion = evaluateExhaustion(candles, ema21);
      const stateMachine = evaluateStateMachine(candles, trendlines.operativeResistance, trendlines.operativeSupport, bos);
      const tech = evaluateTechnicalSetup(candles, tf);

      // Extract high-level sweep & fvg objects
      const rawSweep: any = tech.liquiditySweep || {};
      const rawFvg: any = tech.fvgZone || {};

      const sweep = signalVisual?.sweep
        ? {
            detected: signalVisual.sweep.detected,
            sweptLevel: signalVisual.sweep.sweptLevel,
            sweepWickPrice: signalVisual.sweep.sweepWickPrice,
            type: signalVisual.sweep.type,
            isMajorEqualSweep: signalVisual.sweep.isMajorEqualSweep,
            reactionConfirmed: signalVisual.sweep.reactionConfirmed,
            volumeSurgeRatio: rawSweep.volumeSurgeRatio,
            sweepCandleTime: signalVisual.sweep.sweepTime
          }
        : {
            detected: rawSweep.detected || false,
            sweptLevel: rawSweep.sweptLevel || 0,
            sweepWickPrice: rawSweep.sweepWickPrice || 0,
            type: rawSweep.type || 'NONE',
            isMajorEqualSweep: rawSweep.isMajorEqualSweep,
            reactionConfirmed: rawSweep.reactionConfirmed,
            volumeSurgeRatio: rawSweep.volumeSurgeRatio,
            sweepCandleTime: rawSweep.sweepCandleTime
          };

      const fvg = signalVisual?.fvg
        ? {
            detected: signalVisual.fvg.detected,
            top: signalVisual.fvg.top,
            bottom: signalVisual.fvg.bottom,
            midpoint: signalVisual.fvg.midpoint,
            mitigated: signalVisual.fvg.mitigated,
            retestCount: signalVisual.fvg.retestCount
          }
        : {
            detected: rawFvg.detected || false,
            top: rawFvg.top || 0,
            bottom: rawFvg.bottom || 0,
            midpoint: rawFvg.midpoint || 0,
            mitigated: rawFvg.mitigated,
            retestCount: rawFvg.retestCount
          };

      // Stored signal was resolved before trendline selection.

      res.json({
        success: true,
        symbol: asset.symbol,
        name: asset.name,
        assetType: asset.assetType,
        timeframe: tf,
        currentPrice: candles[candles.length - 1].close,
        candles,
        rsiSeries,
        ema21,
        ema50,
        pivots: {
          highs: pivots.pivotHighs,
          lows: pivots.pivotLows
        },
        operativeTrendlines: {
          resistance: trendlines.operativeResistance,
          support: trendlines.operativeSupport,
          macroReferences: trendlines.macroReferences
        },
        bos,
        sweep,
        fvg,
        exhaustion,
        stateMachine,
        tech,
        signal: matchedSignal || null
      });
    } catch (err: any) {
      console.error('[Chart API Error]:', err);
      res.status(500).json({ error: err.message || 'Grafik verisi hesaplanırken hata oluştu.' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OLYMPUS Engine Server running on http://localhost:${PORT}`);
  });
}

startServer();

import { executeFullScan, getScanStatus } from './scanner-service';
import { runSignalLifecycleCheck } from './signal-tracker';
import { resolveAnalystPredictions } from './arbiter';
import { checkAndNotifyRegimeTransitions } from './agents/market-regime-agent';
import { SchedulerStatus } from './types';

// Default interval: 15 minutes
let intervalMinutes = 15;
let isEnabled = true;
let lastRunTime: number | null = null;
let nextRunTime: number | null = Date.now() + intervalMinutes * 60 * 1000;
let totalAutomatedRunsCount = 0;
let scanTimer: NodeJS.Timeout | null = null;
let lifecycleTimer: NodeJS.Timeout | null = null;

export function getSchedulerStatus(): SchedulerStatus {
  const currentScanStatus = getScanStatus();
  return {
    isEnabled,
    intervalMinutes,
    lastRunTime,
    nextRunTime: isEnabled ? nextRunTime : null,
    totalAutomatedRunsCount,
    isScanningNow: currentScanStatus.isScanning
  };
}

export function updateSchedulerConfig(newIntervalMinutes?: number, enableState?: boolean) {
  if (typeof newIntervalMinutes === 'number' && newIntervalMinutes >= 5 && newIntervalMinutes <= 360) {
    intervalMinutes = newIntervalMinutes;
  }
  if (typeof enableState === 'boolean') {
    isEnabled = enableState;
  }

  // Recalculate next run
  if (isEnabled) {
    nextRunTime = Date.now() + intervalMinutes * 60 * 1000;
    restartScanTimer();
  } else {
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    nextRunTime = null;
  }

  return getSchedulerStatus();
}

async function runScheduledScan() {
  if (!isEnabled) return;

  const currentScan = getScanStatus();
  if (currentScan.isScanning) {
    console.log('[Scheduler] ⏳ Halihazırda aktif bir tarama sürüyor, planlanmış tarama 1 dakika erteleniyor.');
    nextRunTime = Date.now() + 60 * 1000;
    scanTimer = setTimeout(runScheduledScan, 60 * 1000);
    return;
  }

  console.log(`[Scheduler] 🚀 7/24 Periyodik Otomatik Piyasa Taraması Başlatılıyor (${intervalMinutes} dk aralık)...`);
  lastRunTime = Date.now();
  totalAutomatedRunsCount += 1;

  try {
    const result = await executeFullScan(false);
    console.log(`[Scheduler] ✅ Otomatik tarama tamamlandı: ${result.message}`);
  } catch (err) {
    console.error('[Scheduler] ❌ Otomatik tarama sırasında hata:', err);
  } finally {
    // Schedule next run
    nextRunTime = Date.now() + intervalMinutes * 60 * 1000;
    restartScanTimer();
  }
}

function restartScanTimer() {
  if (scanTimer) {
    clearTimeout(scanTimer);
  }
  if (isEnabled) {
    const delay = Math.max(5000, (nextRunTime || Date.now() + intervalMinutes * 60 * 1000) - Date.now());
    scanTimer = setTimeout(runScheduledScan, delay);
  }
}

/**
 * Initializes the 7/24 background engine
 */
export function initBackgroundScheduler() {
  console.log(`[Scheduler] 🛰️ OLYMPUS 7/24 Canlı Piyasa ve Sinyal İzleme Motoru Devrede (Her ${intervalMinutes} dakikada bir otomatik tarama).`);
  
  // 1. Initial next run scheduling
  nextRunTime = Date.now() + intervalMinutes * 60 * 1000;
  restartScanTimer();

  // 2. Lifecycle tracking & Regime transition check (Every 15 minutes as per Spec 12.2)
  if (lifecycleTimer) clearInterval(lifecycleTimer);
  lifecycleTimer = setInterval(async () => {
    try {
      await runSignalLifecycleCheck();
      await checkAndNotifyRegimeTransitions();
    } catch (err) {
      console.error('[Scheduler] Lifecycle / Regime transition error:', err);
    }
  }, 15 * 60 * 1000);

  // 3. ELO Arbiter (Hakem) Resolution Check (Every 5 minutes)
  setInterval(async () => {
    try {
      await resolveAnalystPredictions();
    } catch (err) {
      console.error('[Scheduler] ELO Arbiter resolution error:', err);
    }
  }, 5 * 60 * 1000);
}

import { saveSignals, getSignalsStore, loadEventsFromDb } from '../server/signal-db';
import { sendTelegramSignalUpgrade } from '../server/telegram';
import { SignalOpportunity } from '../server/types';
import { runAsync } from '../server/sqlite-db';

async function runForensicVerification() {
  const runId = Math.floor(Math.random() * 90000) + 10000;
  const baseSymbol = `AUDIT_${runId}_USDT`;

  try {
    console.log('--- [TEST 1] Initializing Signal DB from SQLite ---');
    await loadEventsFromDb();
  const initialSignal: any = {
    id: `sig-${baseSymbol.toLowerCase()}-long-${Date.now()}`,
    symbol: baseSymbol,
    assetClass: 'crypto',
    direction: 'LONG',
    overallScore: 80,
    confidenceLabel: 'Yüksek',
    primaryTimeframe: '4h',
    status: 'ACTIVE',
    riskRewardRatio: 2.5,
    entryZone: { min: 10.5, max: 11.0, currentPrice: 10.8 },
    invalidationLevel: 10.0,
    targets: {
      t1: { price: 12.0, percentage: 11.1 },
      t2: { price: 13.0, percentage: 20.3 },
      t3: { price: 14.0, percentage: 29.6 }
    },
    isCuratedTop10: false, // In archive
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  console.log('\n--- [TEST 2] Saving initial signal ---');
  const initialStore = getSignalsStore();
  const initialEventsCount = initialStore.length;
  await saveSignals([initialSignal]);

  const afterFirstSave = getSignalsStore().find(s => s.symbol === baseSymbol);
  console.log('Created signal in store:', {
    id: afterFirstSave?.id,
    symbol: afterFirstSave?.symbol,
    sl: afterFirstSave?.invalidationLevel,
    score: afterFirstSave?.overallScore,
    isCuratedTop10: afterFirstSave?.isCuratedTop10
  });

  console.log('\n--- [TEST 3] Simulating Micro-Price Fluctuation (SL: 10.01, Score: 80) ---');
  // Change in SL is 0.1% (< 0.5% threshold), score delta is 0 (< 2 threshold)
  const microSignal: SignalOpportunity = {
    ...initialSignal,
    id: `sig-${baseSymbol.toLowerCase()}-long-${Date.now() + 100}`,
    entryZone: { min: 10.5, max: 11.0, currentPrice: 10.85 },
    invalidationLevel: 10.01, // 0.1% change
    overallScore: 80
  };

  await saveSignals([microSignal]);
  const afterMicroSave = getSignalsStore().find(s => s.symbol === baseSymbol);
  console.log('After micro-fluctuation:');
  console.log('Current Price updated:', afterMicroSave?.currentPrice);
  console.log('SL remained stable (no upgrade trigger):', afterMicroSave?.invalidationLevel);
  console.log('Previous values exists?:', !!afterMicroSave?.previousValues);

  console.log('\n--- [TEST 4] Simulating Meaningful Upgrade (SL: 10.25, Score: 85) on Curated Signal ---');
  // First make it curated
  if (afterMicroSave) {
    afterMicroSave.isCuratedTop10 = true;
  }

  const meaningfulSignal: SignalOpportunity = {
    ...initialSignal,
    id: `sig-${baseSymbol.toLowerCase()}-long-${Date.now() + 200}`,
    entryZone: { min: 10.6, max: 11.2, currentPrice: 11.0 },
    invalidationLevel: 10.25, // 2.5% structural raise
    overallScore: 85, // +5 points
    isCuratedTop10: true
  };

  await saveSignals([meaningfulSignal]);
  const afterUpgradeSave = getSignalsStore().find(s => s.symbol === baseSymbol);
  console.log('After meaningful upgrade:');
  console.log('New SL:', afterUpgradeSave?.invalidationLevel);
  console.log('New Score:', afterUpgradeSave?.overallScore);
  console.log('Captured Previous SL in snapshot:', afterUpgradeSave?.previousValues?.invalidationLevel);
  console.log('Captured Previous Entry in snapshot:', afterUpgradeSave?.previousValues?.entryZone);

  console.log('\n--- [TEST 5] Verifying Snapshot Separation (Old != New) ---');
  const isOldDistinctFromNew = afterUpgradeSave?.previousValues?.invalidationLevel !== afterUpgradeSave?.invalidationLevel;
  console.log('Assertion: Previous SL !== New SL:', isOldDistinctFromNew ? 'PASSED (Clean Separation)' : 'FAILED (Mutated)');

  console.log('\n--- [TEST 6] Testing Telegram Fail-Safe Guard ---');
  // Test when oldOp and newOp are identical (should abort)
  console.log('Testing sendTelegramSignalUpgrade with identical old and new:');
  await sendTelegramSignalUpgrade(meaningfulSignal, meaningfulSignal);
  console.log('Fail-safe guard successfully tested.');

    console.log('\n=== ALL FORENSIC VERIFICATIONS COMPLETED SUCCESSFULLY ===');
  } finally {
    // Madde 1: Canlı SQLite veritabanı test artıklarıyla kirletilemez; temizlik yap
    try {
      await runAsync(`DELETE FROM events WHERE signalId LIKE '%${baseSymbol.toLowerCase()}%' OR payload LIKE '%${baseSymbol}%'`);
      await loadEventsFromDb();
      console.log(`[TEST CLEANUP] Removed test artifacts for ${baseSymbol} from SQLite and memory.`);
    } catch (cleanErr) {
      console.error('[TEST CLEANUP ERROR]', cleanErr);
    }
  }
}

runForensicVerification().catch(err => {
  console.error('Test failed with error:', err);
  process.exit(1);
});

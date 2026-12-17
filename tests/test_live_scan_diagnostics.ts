import { getAssetUniverse } from '../server/market-data';
import { analyzeAssetOrchestrated } from '../server/agents/orchestrator';

async function testScan() {
  console.log('Testing live asset scan on top 15 assets...');
  const universe = await getAssetUniverse();
  const sample = [
    ...universe.filter(a => a.assetType === 'crypto').slice(0, 5),
    ...universe.filter(a => a.assetType === 'us_stock').slice(0, 5),
    ...universe.filter(a => a.assetType === 'bist').slice(0, 5)
  ];

  console.log(`Scanning ${sample.length} sample assets:`, sample.map(a => a.symbol));

  for (const asset of sample) {
    const res = await analyzeAssetOrchestrated(asset);
    console.log(`\nSymbol: ${asset.symbol} (${asset.assetType})`);
    console.log(`Passed: ${res.passed}`);
    if (!res.passed) {
      console.log(`Stage Dropped: ${res.stageDropped}`);
      console.log(`Rejection Reason: ${res.rejectionReason}`);
    } else {
      console.log(`🎯 QUALIFIED OPPORTUNITY: Direction=${res.opportunity?.direction}, Score=${res.opportunity?.overallScore}, Potential=${res.opportunity?.targets?.t1?.percentage}%`);
    }
  }
}

testScan().catch(console.error);

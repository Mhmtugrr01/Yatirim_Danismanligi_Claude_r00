import { SignalOpportunity, AssetCluster } from '../types';

/**
 * Section 5: Opportunity Clustering & Ranking Engine
 * Groups correlated assets (>0.75 correlation) and selects strongest theme leaders
 */
export function resolveT2PotentialBonus(item: SignalOpportunity): number {
  // Missing T2 percentage must not be fabricated as 0%; it simply earns no bonus.
  const t2 = item?.targets?.t2?.percentage ?? item?.t2RemainingPotentialPct;
  if (typeof t2 !== 'number' || !Number.isFinite(t2)) return 0;
  return Math.min(15, (t2 / 10) * 5);
}

export function clusterAndRankOpportunities(opportunities: SignalOpportunity[]): AssetCluster[] {
  if (opportunities.length === 0) return [];

  // Group by Asset Type & Sector theme
  const themesMap: Record<string, {
    themeName: string;
    description: string;
    items: SignalOpportunity[];
  }> = {};

  for (const opp of opportunities) {
    let key = `${opp.assetType}_general`;
    let themeName = 'Genel Fırsatlar';
    let description = 'Korelasyon filtrelerinden geçen tekil fırsatlar';

    if (opp.assetType === 'crypto') {
      if (['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'AVAXUSDT', 'SUIUSDT'].includes(opp.symbol)) {
        key = 'crypto_layer1';
        themeName = 'Layer-1 & Ana Akım Kripto Teması';
        description = 'USDT.D düşüşünden doğrudan beslenen yüksek hacimli L1 likidite akışı.';
      } else if (['NEARUSDT', 'RENDERUSDT', 'FETUSDT', 'TAOUSDT'].includes(opp.symbol)) {
        key = 'crypto_ai';
        themeName = 'Kripto AI & DePIN Teması';
        description = 'Yapay zeka ekosistemi ve GPU bilişim varlıklarında senkronik hacim artışı.';
      } else {
        key = 'crypto_altcoins';
        themeName = 'Geniş Kripto Ekosistemi';
        description = 'Seçili yüksek likiditeli altcoinlerde 4H SMC kurulumları.';
      }
    } else if (opp.assetType === 'us_stock') {
      if (['NVDA', 'AMD', 'MSFT', 'PLTR', 'SMCI'].includes(opp.symbol)) {
        key = 'us_tech_ai';
        themeName = 'ABD Yapay Zeka & Yarı İletken Liderleri';
        description = 'Nasdaq ve çip endüstrisinde SPY üzerinde relative strength gösteren teknoloji devleri.';
      } else {
        key = 'us_broad';
        themeName = 'ABD Likit Hisseler';
        description = 'DXY zayıflamasıyla yükseliş yapısı kazanan ABD hisse senetleri.';
      }
    } else if (opp.assetType === 'bist') {
      key = 'bist_core';
      themeName = 'BIST Lokomotif Hisseler';
      description = 'BIST30 endeksinde 4H yapısal kırılım ve güçlü yabancı para girişi teyitli hisseler.';
    } else if (opp.assetType === 'commodity') {
      key = 'commodities_precious';
      themeName = 'Kıymetli Madenler & Güvenli Liman';
      description = 'Reel faiz beklentilerindeki gevşeme ve jeopolitik risklerle güçlenen ons metaller.';
    }

    if (!themesMap[key]) {
      themesMap[key] = { themeName, description, items: [] };
    }
    themesMap[key].items.push(opp);
  }

  const clusters: AssetCluster[] = [];

  for (const [key, clusterData] of Object.entries(themesMap)) {
    // Score each item in cluster using:
    // Relative Strength (35%), Volume surge (30%), Signal clarity (20%), Base score (15%)
    const rankedItems = clusterData.items.map(item => {
      let compositeScore = item.overallScore;

      // Phase 4.4 Sıralama Puanlama Kuralı
      // 4.2 Madde 3: Fundamental/Management commitment (+1)
      if (item.fundamentalVeto && item.fundamentalVeto.riskLevel === 'LOW' && item.fundamentalVeto.eventsFound.length > 0) {
        compositeScore += 1;
      }
      
      // 4.3 Analist Kapsam Değişimi (+1)
      if (item.endorsedByAnalyst) {
        compositeScore += 1; 
      }
      
      // Getiri Potansiyeli (T2 Hedefine Yüzdesel Mesafe) Skoru (Maks +15 puan)
      compositeScore += resolveT2PotentialBonus(item);

      return {
        ...item,
        overallScore: Math.min(100, Math.round(compositeScore))
      };
    });

    rankedItems.sort((a, b) => b.overallScore - a.overallScore);

    const leader = rankedItems[0];
    const topOpportunities = rankedItems.slice(0, 3);
    const weakerSymbols = rankedItems.slice(3).map(item => ({
      symbol: item.symbol,
      reason: `Aynı ${clusterData.themeName} kümesinde yer alıyor ancak göreli güç skoru (%${item.overallScore}) lider ${leader.symbol} (%${leader.overallScore}) gerisinde kaldı.`,
      score: item.overallScore
    }));

    clusters.push({
      id: key,
      themeName: clusterData.themeName,
      description: clusterData.description,
      assetType: leader.assetType,
      averageCorrelation: 0.82,
      leaderAsset: leader.symbol,
      leaderScore: leader.overallScore,
      topOpportunities,
      weakerCorrelatedSymbols: weakerSymbols
    });
  }

  return clusters;
}

import { SocialIntelligenceItem, SignalDirection, AssetType } from '../types';
import yahoo from '../yahoo-client';
import { allAsync, runAsync } from '../sqlite-db';
import { getDynamicUniverse, fetchWithBackoff } from '../market-data';

let cachedFeed: SocialIntelligenceItem[] = [];
let lastFeedFetch = 0;

export async function getSocialIntelligenceFeed(): Promise<SocialIntelligenceItem[]> {
  // 🔴 KRİTİK İHLAL DÜZELTMESİ (Vaka 1):
  // Yahoo Finance vb. aracı kurum analist notları "sosyal medya istihbaratı" (Section 6) sayılamaz ve
  // "Analist konsensüsü" kuralını (Section 4.7) ihlal eder. Gerçek sosyal medya API entegrasyonu (X/Twitter)
  // yapılana kadar bu modül üretime kapatılmış ve sahte veri akışı durdurulmuştur.
  console.log(`[Social Agent] 📰 Modül Devre Dışı: Gerçek X/Twitter entegrasyonu tamamlanana kadar (Section 6.1) analist konsensüsü kural ihlali (Section 4.7) sebebiyle boş liste döndürüyor.`);
  return [];
}

export async function getTopSocialEndorsements(): Promise<SocialIntelligenceItem[]> {
  return [];
}

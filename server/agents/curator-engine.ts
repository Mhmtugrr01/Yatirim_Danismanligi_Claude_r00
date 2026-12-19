import crypto from 'crypto';
import { SignalOpportunity, AssetType, RotationEvent } from '../types';
import { normalizeSymbol } from '../signal-db';
import { CANONICAL_ELIGIBILITY_THRESHOLD } from '../geometry/canonical-score';
import { requireFinite, optionalFinite } from '../utils/integrity';

export interface CuratedAssetClassResult {
  assetType: AssetType;
  topOpportunities: SignalOpportunity[];
  archivedOpportunitiesCount: number;
  totalQualifiedCount: number;
}

/** Ranking is only allowed for items with a validated finite curatorScore. */
function compareByCuratorScoreDesc(a: SignalOpportunity, b: SignalOpportunity): number {
  return (
    requireFinite(b.curatorScore, 'curatorScore') -
    requireFinite(a.curatorScore, 'curatorScore')
  );
}

export interface DualLayerCurationResult {
  topCrypto: SignalOpportunity[];
  topUsStock: SignalOpportunity[];
  topBist: SignalOpportunity[];
  topCommodity: SignalOpportunity[];
  curatedList: SignalOpportunity[]; // STRICTLY <= 10 items globally
  archivedList: SignalOpportunity[];
  allActiveCount: number;
  allArchivedCount: number;
  rotationEvents: RotationEvent[];
  capacityStatus: {
    current: number;
    max: number;
    isFull: boolean;
    byAssetType: Record<AssetType, number>;
  };
  timestamp: number;
}

/**
 * GÖREV 1: Global Elit Portföy Kapasitesi (Maksimum 10 Varlık)
 * Sınıf bazlı kotalar yerine sistem çapında TEK VE KESİN BİR KURAL uygulanır.
 */
export const GLOBAL_MAX_PORTFOLIO_CAPACITY = 10;

/**
 * GÖREV 2: Çift Eşikli Histerezis
 * Kriter 1 (Skor Histerezisi): Skor titremesini engellemek için en az 5.0 puan fark.
 */
export const HYSTERESIS_DELTA_SCORE = 5.0;
// Spec §11.3 radar hysteresis: a newcomer replaces the weakest only with FOP >= weakest FOP + 8.
export const SPEC_FOP_ENTRY_MARGIN = 8;

/** Spec FOP carried by a scan opportunity (canonical pipeline), or null for older records. */
export function specFopOf(op: SignalOpportunity): number | null {
  const v = (op as any)?.specFop;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * GÖREV 2: İşlem Maliyeti / Asimetri Sürtünme Payı (Friction_R)
 * Kriter 2 uyarınca yeni adayın R:R değeri en az (zayıf R:R + Friction_R) olmalıdır.
 */
export const ASSET_CLASS_FRICTION_R: Record<AssetType, number> = {
  crypto: 0.15,
  us_stock: 0.15,
  bist: 0.25,
  commodity: 0.15
};

/**
 * FAZ 11 Curator Integrity Verification
 * Checks that all essential fields (score, currentPrice, TF, targets, R:R >= 1.5, potential >= 10%)
 * are present and authentic. NEVER invents default values.
 */
export function isValidCuratableOpportunity(op: SignalOpportunity): boolean {
  if (!op) return false;
  
  // Halihazırda açık/işlemde olan pozisyonlar yaşam döngüsü kuralları gereği korunur
  if (['ACTIVE', 'HIT_T1', 'HIT_T2', 'HIT_T3'].includes(op.status)) {
    return true;
  }

  // Spec-scored opportunities are gated by the spec kernel (TP >= 50 and §9 gates), not by the
  // legacy 0-135 threshold; older records keep the legacy gate.
  const specEligible = (op as any)?.specEligible;
  if (specEligible === false) return false;
  if (
    specEligible !== true && (
    typeof op.overallScore !== 'number' ||
    isNaN(op.overallScore) ||
    op.overallScore < CANONICAL_ELIGIBILITY_THRESHOLD)
  ) {
    return false;
  }
  const currentPrice = op.currentPrice || op.entryZone?.currentPrice;
  if (typeof currentPrice !== 'number' || isNaN(currentPrice) || currentPrice <= 0) {
    return false;
  }
  if (!op.primaryTimeframe) {
    return false;
  }
  if (typeof op.invalidationLevel !== 'number' || isNaN(op.invalidationLevel) || op.invalidationLevel <= 0) {
    return false;
  }
  if (!op.targets || !op.targets.t1 || !op.targets.t2 || !op.targets.t3) {
    return false;
  }
  if (
    typeof op.targets.t1.price !== 'number' || op.targets.t1.price <= 0 ||
    typeof op.targets.t2.price !== 'number' || op.targets.t2.price <= 0 ||
    typeof op.targets.t3.price !== 'number' || op.targets.t3.price <= 0
  ) {
    return false;
  }
  const rr = op.targets.t2.rr ?? op.riskRewardRatio;
  if (typeof rr !== 'number' || isNaN(rr) || rr < 1.5) {
    return false;
  }
  const potPct = op.targets.t2.percentage ?? op.t2RemainingPotentialPct;
  // Spec-eligible opportunities already passed the spec remaining-return minimum by timeframe (§9).
  if (typeof potPct !== 'number' || isNaN(potPct) || ((op as any)?.specEligible !== true && potPct < 10.0)) {
    return false;
  }
  return true;
}

/**
 * GÖREV 1.2: Sıralama Metriği (Kompozit Skor)
 * Kompozit Skor = (overallScore * 0.40) + (riskRewardRatio * 10 * 0.35) + (t2PotentialPercentage * 0.25)
 * Saf SMC teknik kalitesini (%40), R:R asimetrisini (%35) ve potansiyel kâr marjını (%25) birleştirir.
 * Sıfır varsayılan uydurma kuralı: Eksik parametre varsa asla 2.0 veya 50 gibi sentetik değer uydurmaz.
 */
export function resolveCompositeInputs(op: SignalOpportunity): { rr: number; potPercent: number } {
  const rr = op?.targets?.t2?.rr ?? op?.riskRewardRatio;
  const potPercent = op?.targets?.t2?.percentage ?? op?.t2RemainingPotentialPct;
  if (typeof rr !== 'number' || !Number.isFinite(rr)) {
    throw new Error(`[Curator Integrity Error] ${op?.symbol || 'Unknown'} T2 R:R eksik; sentetik varsayılan (0/2.0) yasaktır.`);
  }
  if (typeof potPercent !== 'number' || !Number.isFinite(potPercent)) {
    throw new Error(`[Curator Integrity Error] ${op?.symbol || 'Unknown'} T2 potansiyeli eksik; sentetik varsayılan (0) yasaktır.`);
  }
  return { rr, potPercent };
}

export function calculateCompositeScore(op: SignalOpportunity): number {
  if (!isValidCuratableOpportunity(op)) {
    throw new Error(`[Curator Integrity Error] ${op?.symbol || 'Unknown'} uygun bir fırsat değildir. Sentetik varsayılan değerler (örn: 2.0) kesinlikle yasaktır.`);
  }

  // Spec §9: an opportunity with a spec FOP is ranked by it; older records keep the legacy composite.
  const fop = specFopOf(op);
  if (fop !== null) return fop;

  const overall = op.overallScore;
  const { rr, potPercent } = resolveCompositeInputs(op);

  const score = (overall * 0.40) + (rr * 10 * 0.35) + (potPercent * 0.25);
  return Number(score.toFixed(2));
}

/**
 * GÖREV 1 & 2: Global Meritokratik 10 Varlık Küratör ve Rotasyon Motoru
 * - Tüm varlık sınıfları (Kripto, ABD Hisse, BIST, Emtia) tek bir 10'luk global elit potada yarışır.
 * - Çift eşikli histerezis (Skor +5.0 ve R:R +Friction_R) ile en zayıf üye elenir.
 * - Kazanan pozisyonlar (HIT_T1, HIT_T2, HIT_T3) dokunulmazdır (Immune to Eviction).
 * - Rotasyonla çıkan üye ROTATED_OUT olarak işaretlenir.
 */
export function curateOpportunitiesDualLayer(
  allOpportunities: SignalOpportunity[],
  existingActiveSignals: SignalOpportunity[] = []
): DualLayerCurationResult {
  const timestamp = Date.now();
  const rotationEvents: RotationEvent[] = [];

  // Mevcut aktif sinyaller içinden Top 10'da yer almış olanlar (Incumbents)
  const prevCuratedMap = new Map<string, SignalOpportunity>();
  existingActiveSignals
    .filter(s => s.isCuratedTop10 !== false && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2', 'HIT_T3'].includes(s.status))
    .forEach(s => prevCuratedMap.set(normalizeSymbol(s.symbol), s));

  // Havuzu birleştir: allOpportunities ile henüz allOpportunities içinde yer almayan aktif sinyaller
  const seenSymbols = new Set<string>();
  const mergedPool: SignalOpportunity[] = [];

  for (const op of allOpportunities) {
    seenSymbols.add(normalizeSymbol(op.symbol));
    mergedPool.push(op);
  }

  for (const s of existingActiveSignals) {
    if (!seenSymbols.has(normalizeSymbol(s.symbol)) && ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2', 'HIT_T3'].includes(s.status)) {
      seenSymbols.add(normalizeSymbol(s.symbol));
      mergedPool.push(s);
    }
  }

  // Bölüm 5.1 & FAZ 11: Yalnız uygun ve geçerli fırsatlar kürasyon potasına girebilir
  const validOpportunities = mergedPool.filter(op => isValidCuratableOpportunity(op));

  // Skorlama ve Dokunulmazlık Tespiti
  const scoredOpportunities: SignalOpportunity[] = validOpportunities.map(op => {
    const isProtected = ['HIT_T1', 'HIT_T2', 'HIT_T3'].includes(op.status) || op.isProtectedWinningTrade === true;
    const score = calculateCompositeScore(op);
    return {
      ...op,
      curatorScore: score,
      isProtectedWinningTrade: isProtected
    };
  });

  // Korumalı Kazananlar (Immune to Eviction), Mevcut Elitler (Incumbents), ve Yeni Adaylar
  const protectedItems: SignalOpportunity[] = [];
  const incumbentItems: SignalOpportunity[] = [];
  const newCandidateItems: SignalOpportunity[] = [];

  for (const item of scoredOpportunities) {
    if (item.isProtectedWinningTrade) {
      protectedItems.push(item);
    } else if (prevCuratedMap.has(item.symbol)) {
      incumbentItems.push(item);
    } else {
      newCandidateItems.push(item);
    }
  }

  // Skorlarına göre azalan sırala (doğrulanmış skor; eksik skor sıralamaya girmez)
  protectedItems.sort(compareByCuratorScoreDesc);
  incumbentItems.sort(compareByCuratorScoreDesc);
  newCandidateItems.sort(compareByCuratorScoreDesc);

  const curated: SignalOpportunity[] = [];
  const archived: SignalOpportunity[] = [];

  // 1. Korumalı kazananları öncelikle ekle (Maksimum 10)
  for (const item of protectedItems) {
    if (curated.length < GLOBAL_MAX_PORTFOLIO_CAPACITY) {
      curated.push({
        ...item,
        isCuratedTop10: true
      });
    } else {
      archived.push({
        ...item,
        isCuratedTop10: false
      });
    }
  }

  // 2. Mevcut yerleşik (incumbent) varlıkları kalan kontenjana ekle
  for (const item of incumbentItems) {
    if (curated.length < GLOBAL_MAX_PORTFOLIO_CAPACITY) {
      curated.push({
        ...item,
        isCuratedTop10: true
      });
    } else {
      archived.push({
        ...item,
        isCuratedTop10: false
      });
    }
  }

  // 3. Yeni adayları işle ve Çift Eşikli Histerezis ile eleme yap
  for (const item of newCandidateItems) {
    if (curated.length < GLOBAL_MAX_PORTFOLIO_CAPACITY) {
      // Kotada boş yer var, doğrudan kabul et
      curated.push({
        ...item,
        isCuratedTop10: true
      });
    } else {
      // Kota (10) DOLU! En zayıf korunmasız adayı bul
      let weakestIdx = -1;
      let lowestScore = Infinity;

      for (let i = 0; i < curated.length; i++) {
        if (!curated[i].isProtectedWinningTrade) {
          const s = requireFinite(curated[i].curatorScore, 'curatorScore');
          if (s < lowestScore) {
            lowestScore = s;
            weakestIdx = i;
          }
        }
      }

      if (weakestIdx !== -1) {
        const weakestMember = curated[weakestIdx];
        const candidateScore = requireFinite(item.curatorScore, 'curatorScore');
        // Exact difference for the hysteresis test (spec §11.3: a 7.996 lead must not pass +8);
        // messages round it for display.
        const scoreDelta = candidateScore - lowestScore;

        const frictionR = ASSET_CLASS_FRICTION_R[item.assetType] || 0.15;
        // Missing T2 R:R must reject the rotation; T1/2.0 fallbacks are banned.
        const candidateRR = resolveCompositeInputs(item).rr;
        const weakestRR = resolveCompositeInputs(weakestMember).rr;
        const rrDelta = +(candidateRR - weakestRR).toFixed(2);

        // ÇİFT EŞİKLİ HİSTEREZİS DENETİMİ:
        // Kriter 1: NewScore >= WeakestScore + 5.0
        // Kriter 2: NewRR >= WeakestRR + Friction_R
        // Both sides spec-scored: the spec rule alone (FOP delta >= 8, no extra R:R friction).
        const specRanked = specFopOf(item) !== null && specFopOf(weakestMember) !== null;
        const satisfiesScoreHysteresis = scoreDelta >= (specRanked ? SPEC_FOP_ENTRY_MARGIN : HYSTERESIS_DELTA_SCORE);
        const satisfiesRRHysteresis = rrDelta >= frictionR;

        if (satisfiesScoreHysteresis && (specRanked || satisfiesRRHysteresis)) {
          // Başarılı Eviction / Rotasyon
          const reason = specRanked
            ? `Histerezis aşıldı: FÖP (+${scoreDelta.toFixed(2)} >= +${SPEC_FOP_ENTRY_MARGIN}). ${item.symbol}, zayıflayan ${weakestMember.symbol} yerine Elit Portföye alındı.`
            : `Histerezis aşıldı: Skor (+${scoreDelta.toFixed(2)} >= +${HYSTERESIS_DELTA_SCORE}) & R:R (+${rrDelta}R >= +${frictionR}R). ${item.symbol}, zayıflayan ${weakestMember.symbol} yerine Elit Portföye alındı.`;

          const rotationEvent: RotationEvent = {
            id: `rot-${item.assetType}-${weakestMember.symbol}-${item.symbol}-${timestamp}`,
            assetType: item.assetType,
            assetClass: item.assetType,
            evictedSymbol: weakestMember.symbol,
            evictedScore: lowestScore,
            newSymbol: item.symbol,
            newScore: candidateScore,
            scoreDelta,
            reason,
            timestamp,
            formattedTime: new Date(timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
          };
          rotationEvents.push(rotationEvent);

          // Çıkarılan varlığı ROTATED_OUT olarak arşive gönder
          archived.push({
            ...weakestMember,
            status: 'ROTATED_OUT',
            isCuratedTop10: false,
            evictedAt: timestamp,
            evictionReason: 'Kapasite Sınırı / Daha Yüksek Skorlu Fırsat ile Rotasyon Yapıldı',
            swappedWithSymbol: item.symbol
          });

          // Yeni adayı portföy kotasına yerleştir
          curated[weakestIdx] = {
            ...item,
            isCuratedTop10: true
          };
        } else {
          // Histerezis eşiği sağlanamadı; arşive gönder
          archived.push({
            ...item,
            isCuratedTop10: false,
            evictedAt: timestamp,
            evictionReason: !satisfiesScoreHysteresis 
              ? `Skor histerezis barajı (+${specRanked ? SPEC_FOP_ENTRY_MARGIN : HYSTERESIS_DELTA_SCORE} puan) aşılamadı (Fark: +${scoreDelta > 0 ? scoreDelta : 0} puan)`
              : `R:R asimetri histerezis barajı (+${frictionR}R) aşılamadı (Fark: +${rrDelta > 0 ? rrDelta : 0}R)`
          });
        }
      } else {
        // Tüm 10 pozisyon da kârda koşan korumalı kazananlar (HIT_T1 vb.)
        archived.push({
          ...item,
          isCuratedTop10: false,
          evictedAt: timestamp,
          evictionReason: 'Portföydeki 10 pozisyonun tümü kâr korumalı (Immune to Eviction); yeni alım için yer açılmadı'
        });
      }
    }
  }

  // Son sıralama ve sıralama numaralandırması (1..10)
  curated.sort(compareByCuratorScoreDesc);
  const finalCurated = curated.slice(0, GLOBAL_MAX_PORTFOLIO_CAPACITY).map((op, idx) => ({
    ...op,
    isCuratedTop10: true,
    curatorRank: idx + 1
  }));

  const topCrypto = finalCurated.filter(s => s.assetType === 'crypto');
  const topUsStock = finalCurated.filter(s => s.assetType === 'us_stock');
  const topBist = finalCurated.filter(s => s.assetType === 'bist');
  const topCommodity = finalCurated.filter(s => s.assetType === 'commodity');

  const capacityStatus = {
    current: finalCurated.length,
    max: GLOBAL_MAX_PORTFOLIO_CAPACITY,
    isFull: finalCurated.length >= GLOBAL_MAX_PORTFOLIO_CAPACITY,
    byAssetType: {
      crypto: topCrypto.length,
      us_stock: topUsStock.length,
      bist: topBist.length,
      commodity: topCommodity.length
    }
  };

  return {
    topCrypto,
    topUsStock,
    topBist,
    topCommodity,
    curatedList: finalCurated,
    archivedList: archived,
    allActiveCount: validOpportunities.length,
    allArchivedCount: archived.length,
    rotationEvents,
    capacityStatus,
    timestamp
  };
}

/**
 * MODÜL 1: Oto-İkame (Auto-Replenish) Motoru
 * Bir fırsat INVALIDATED (Fırsat Kaçtı), SL_HIT, CLOSED veya CLOSED_BY_REVERSAL olduğunda
 * derhal çalışır:
 * 1. Elenen veya süresi dolan varlığın isCuratedTop10 bayrağını kesin olarak false yapar.
 * 2. Aktif Top 10 koltuğunda kaç boşluk (vacancy) olduğunu hesaplar (< 10).
 * 3. Veritabanındaki yedek aday havuzunu (Skor >= 65, Potansiyel >= %10, henüz Top 10'da olmayan)
 *    kompozit skora göre sıralar.
 * 4. Boşalan her koltuk için en iyi yedek adayı Top 10'a terfi ettirir (isCuratedTop10 = true).
 * 5. AUTO_REPLENISHED rotasyon olayını üretir ve döner.
 */
export function autoReplenishCuratedTop10(
  allSignals: SignalOpportunity[],
  evictedSymbol?: string,
  evictionReason?: string
): {
  updatedSignals: SignalOpportunity[];
  promotedSignals: SignalOpportunity[];
  rotationEvents: RotationEvent[];
} {
  const timestamp = Date.now();
  const rotationEvents: RotationEvent[] = [];
  const promotedSignals: SignalOpportunity[] = [];

  // 1. İptal veya stop olan varlıkların isCuratedTop10'unu zorla düşür
  const deadStatuses: string[] = ['INVALIDATED', 'SL_HIT', 'CLOSED', 'CLOSED_BY_REVERSAL', 'ROTATED_OUT'];
  
  const signals = allSignals.map(s => {
    if (deadStatuses.includes(s.status) && s.isCuratedTop10) {
      return { ...s, isCuratedTop10: false };
    }
    return s;
  });

  // 2. Aktif Top 10 üyelerini belirle
  const activeTop10 = signals.filter(s => 
    s.isCuratedTop10 === true && 
    ['ACTIVE', 'PENDING', 'HIT_T1', 'HIT_T2'].includes(s.status)
  );

  const vacancies = GLOBAL_MAX_PORTFOLIO_CAPACITY - activeTop10.length;

  if (vacancies <= 0) {
    return { updatedSignals: signals, promotedSignals: [], rotationEvents: [] };
  }

  // 3. Uygun yedek adayları filtrele ve puanla
  const activeTop10Symbols = new Set(activeTop10.map(s => s.symbol));
  
  const eligibleCandidates = signals.filter(s => {
    if (activeTop10Symbols.has(s.symbol)) return false;
    if (!['ACTIVE', 'PENDING'].includes(s.status)) return false;
    if (!isValidCuratableOpportunity(s)) return false;
    const overall = optionalFinite(s.overallScore);
    // Legacy 0-135 gate only for records without a spec verdict (spec TP >= 50 already decided the rest).
    if ((s as any).specEligible !== true && (overall === null || overall < CANONICAL_ELIGIBILITY_THRESHOLD)) return false;
    return true;
  });

  // Kompozit skora göre sırala
  eligibleCandidates.sort((a, b) => calculateCompositeScore(b) - calculateCompositeScore(a));

  const candidatesToPromote = eligibleCandidates.slice(0, vacancies);

  for (const candidate of candidatesToPromote) {
    const candidateScore = calculateCompositeScore(candidate);
    candidate.isCuratedTop10 = true;
    candidate.curatorScore = candidateScore;
    promotedSignals.push(candidate);

    const rotEvent: RotationEvent = {
      id: `replenish-${candidate.assetType}-${candidate.symbol}-${crypto.createHash('sha256').update(`${candidate.assetType}|${candidate.symbol}|${candidateScore}|${candidate.targets?.t2?.price ?? ''}|${candidate.invalidationLevel ?? ''}|${evictedSymbol || 'RESERVED_SLOT'}`).digest('hex').slice(0, 8)}`,
      assetType: candidate.assetType,
      assetClass: candidate.assetType,
      evictedSymbol: evictedSymbol || 'RESERVED_SLOT',
      evictedScore: 0,
      newSymbol: candidate.symbol,
      newScore: candidateScore,
      scoreDelta: candidateScore,
      reason: evictionReason 
        ? `Oto-İkame: ${evictedSymbol || 'İnvalide olan fırsat'} yerine yedek havuzdan ${candidate.symbol} (Skor: ${candidate.overallScore}) Top 10 Model Portföye terfi etti. (${evictionReason})`
        : `Oto-İkame: Boşalan Top 10 kontenjanına en yüksek kompozit skorlu ${candidate.symbol} (Skor: ${candidate.overallScore}) dahil edildi.`,
      timestamp,
      formattedTime: new Date(timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    };

    rotationEvents.push(rotEvent);
  }

  // 4. Güncel sıralamayı yap (1..10)
  const finalTop10 = [...activeTop10, ...candidatesToPromote]
    .sort((a, b) => calculateCompositeScore(b) - calculateCompositeScore(a))
    .slice(0, GLOBAL_MAX_PORTFOLIO_CAPACITY);

  const top10SymbolRankMap = new Map<string, number>();
  finalTop10.forEach((s, idx) => {
    top10SymbolRankMap.set(s.symbol, idx + 1);
  });

  const updatedSignals = signals.map(s => {
    if (top10SymbolRankMap.has(s.symbol)) {
      return {
        ...s,
        isCuratedTop10: true,
        curatorRank: top10SymbolRankMap.get(s.symbol)
      };
    } else if (s.isCuratedTop10 && deadStatuses.includes(s.status)) {
      return {
        ...s,
        isCuratedTop10: false,
        curatorRank: undefined
      };
    }
    return s;
  });

  return {
    updatedSignals,
    promotedSignals,
    rotationEvents
  };
}

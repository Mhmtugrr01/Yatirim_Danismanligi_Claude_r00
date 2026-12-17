# FAZ A — SALT OKUNUR FORENSIC AUDIT (ADLİ BİLİŞİM RAPORU)
**Sürüm:** OLYMPUS KANONİK MOTOR GEÇİŞİ — FAZ A AUDIT RAPORU  
**Tarih:** 2026-10-21  
**Durum:** TAMAMLANDI (SALT OKUNUR — SIFIR KOD DEĞİŞİKLİĞİ — SIFIR DB DEĞİŞİKLİĞİ)  
**Denetçi:** Senior Principal AI Architect  

---

## 1. YÜRÜTME ÖZETİ VE ÇEVRESEL BÜTÜNLÜK DURUMU

Bu adli bilişim denetimi, repository içerisindeki tüm üretim ve test bileşenlerini, veri akış zincirlerini, veritabanı tablolarını ve kod bağımlılıklarını tek tek inceleyerek hazırlanmıştır. **Tek bir satır kod değiştirilmemiş, hiçbir veritabanına yazma yapılmamıştır.**

### 1.1 Git ve Dosya Sistemi Durumu
- **Git Repository Durumu:** Çalışma dizininde `.git` repository dizini bulunmamaktadır (`fatal: not a git repository`). Ortam, doğrudan çalışma ağacı (filesystem workspace) olarak yönetilmektedir.
- **Tracked / Untracked Durumu:** Dosya ağacı statik dosya taramasıyla kaydedilmiştir.

### 1.2 Veritabanı Dosyaları ve Tablo İncelemesi (Salt Okunur)

| Dosya Yolu | Dosya Boyutu (Bytes) | Son Güncelleme (UTC) | Durum & İçerik |
| :--- | :--- | :--- | :--- |
| `./olympus.sqlite` | 2,949,120 bytes | 2026-10-21 08:27 | Canlı Operatif DB (WAL modunda) |
| `./olympus.sqlite-wal` | 4,177,712 bytes | 2026-10-21 08:27 | Canlı WAL Günlüğü |
| `./olympus.sqlite-shm` | 32,768 bytes | 2026-10-21 08:30 | Paylaşımlı Bellek Dizini |
| `./olympus_backtest.sqlite` | 81,920 bytes | 2026-10-21 06:12 | Backtest ve Tarihsel Vaka DB |
| `./olympus_backtest.sqlite-wal`| 0 bytes | 2026-10-21 06:13 | Boş WAL |
| `./olympus_test.sqlite` | 73,728 bytes | 2026-10-21 06:12 | İzole Test DB |
| `./.backup/olympus.sqlite.bak` | 17,358,848 bytes | 2026-10-21 06:12 | Tarihsel DB Yedeği |
| `./.backup/olympus_backtest.sqlite.bak` | 81,920 bytes | 2026-10-21 06:12 | Backtest DB Yedeği |

#### `olympus.sqlite` Tablo ve Satır Sayıları:
- `schema_migrations`: 1 satır (Sürüm 1, `v1_initial_schema`, uygulandığı zaman: 1792410019537)
- `checkpoints`: 0 satır
- `analysts`: 0 satır
- `analyst_predictions`: 0 satır
- `scan_checkpoints`: 0 satır
- `events`: 7 satır (Zaman aralığı: 1792410689030 - 1792410689037; Olay Tipleri: `SIGNAL_GENERATED`, `CLOSED_BY_REVERSAL`, `UPGRADED`)
- `rejected_signals`: 1 satır
- `telegram_dedup`: 0 satır
- `break_event_ledger`: 3,472 satır (Tarih aralığı: `firstTouchTime`: 1603668400000 - `lastUpdateTime`: 1792409400000)
- `backtest_runs`: 0 satır
- `canonical_scan_evidence`: 6 satır (Örnek Scan ID'ler: `scan-test-isolation-1`, `scan-live-prod-1792415082068`, `scan-silence-1792415082070`, `scan-crit-1792415082071`, `f5190ded-69c3-4626-a9ea-9e661c698c7d`, `ec7a2097-2a9e-4cf2-a624-64af056d94fc`)

#### `olympus_backtest.sqlite` Tablo ve Satır Sayıları:
- `backtest_runs`: 1 satır
- `backtest_trades`: 204 satır
- `backtest_known_cases`: 5 satır

#### `olympus_test.sqlite` Tablo ve Satır Sayıları:
- `schema_migrations`: 1 satır
- `test_isolation_proof`: 1 satır
- Diğer tablolar: 0 satır

---

## 2. GERÇEK PRODUCTION FULL-SCAN ÇAĞRI ZİNCİRİ (CALL GRAPH)

Adli kod incelemesi sonucunda, piyasa taramasının (full-scan) üretimdeki gerçek yürütme zinciri şu şekilde tespit edilmiştir:

```
[Kullanıcı / Cron / Scheduler]
     │
     ▼
server.ts:152 (app.post('/api/scan/trigger'))
     │
     ▼
server/scanner-service.ts:45 (executeFullScan(forceRefresh, includeBist))
     │
     ├── Line 123: for (let i = 0; i < universe.length; i += CONCURRENCY)
     │     └── Line 127: await Promise.all(batch.map(async (asset) => { ...
     │           └── Line 166: const result = await analyzeAssetOrchestrated(asset);
     │
     ▼
server/agents/orchestrator.ts:85 (analyzeAssetOrchestrated(asset))
     │
     ├── Lines 101-105: Sequential getLiveAssetCandles(asset, 1w/1d/4h/1h/15m)
     ├── Lines 116-128: const bundle: AssetCandleBundle = { symbol, datasets, m15Candles }
     │
     ▼
server/agents/orchestrator.ts:131
     └── executeCanonicalScanPipeline([bundle], { environment: "production", scanType: "PRODUCTION" })
           │  [KRİTİK HATA: TÜM EVREN YERİNE TEK ELEMANLI DİZİ İLE ÇAĞRILIYOR!]
           ▼
server/geometry/canonical-scan-pipeline.ts:167 (executeCanonicalScanPipeline(universe, options))
     │
     ├── STAGE 1: UNIVERSE INGESTION
     ├── STAGE 2: DATA_READY & ISOLATED MTF EVALUATION (timeframesToScan = ["15m", "1h", "4h", "1d", "1w"])
     │     ├── findCanonicalPivots()
     │     ├── findCanonicalOuterEnvelopes()
     │     └── evaluateBreakStateWithLedger()
     ├── STAGE 3: M15 CONFIRMATION GATE (Lines 411-419: isM15Confirmed)
     ├── STAGE 4: CANONICAL SCORE (Lines 447-456: calculateCanonicalOpportunityScore() -> 0-100)
     ├── STAGE 5: CANONICAL STOP (calculateCanonicalStop())
     ├── STAGE 6: CANONICAL TARGETS & R:R (calculateCanonicalTargets(), evaluateCanonicalRiskReward())
     ├── STAGE 7: MTF CONTEXT EVALUATION (evaluateCandidateMTFContext())
     ├── STAGE 8: DEDUPLICATION & RANKING (curateTop10)
     └── STAGE 9: PERSISTENCE (insertScanEvidenceRecord() -> canonical_scan_evidence tablosuna YAZMA)
           │
     ▼
server/agents/orchestrator.ts:138
     └── canonicalOpportunityToSignalOpportunity(canonicalOpp, asset.assetType)
           │
     ▼
server/scanner-service.ts:169
     └── opportunities.push(result.opportunity)
           │
     ├── Line 263: clusterAndRankOpportunities(opportunities)
     ├── Line 268: curateOpportunitiesDualLayer(opportunities, currentActiveSignals)
     ├── Line 295: determineCapitalAllocation(enrichedOpportunities, activeSignals)
     └── Line 298: await saveSignals(enrichedOpportunities) -> SQLite events & signals tablosu
```

---

## 3. `analyzeAssetOrchestratedLegacy()` İÇİN TAM ERİŞİLEBİLİRLİK KANITI

- **Tanımlandığı Yer:** `server/agents/orchestrator.ts:172-180`
  ```typescript
  export async function analyzeAssetOrchestratedLegacy(asset: AssetDefinition): Promise<any> {
    const weeklyCandles = await getLiveAssetCandles(asset, '1w', 250);
    const dailyCandles = await getLiveAssetCandles(asset, '1d', 500);
    const h4Candles = await getLiveAssetCandles(asset, '4h', 500);
    const h1Candles = await getLiveAssetCandles(asset, '1h', 1000);
    const m15Candles = await getLiveAssetCandles(asset, '15m', 1500);
    const mtf = evaluateMTF(weeklyCandles, dailyCandles.slice(-60), h4Candles, h1Candles, m15Candles);
    return { mtf };
  }
  ```
- **Erişilebilirlik Denetimi Bulgusu:**
  1. **Statik Grep:** Repository genelinde `server/`, `src/`, `test/`, `tests/` taranmıştır. Bu fonksiyonu import eden veya çağıran **hiçbir satır yoktur**.
  2. **Endpoint / Route Tanımları:** `server.ts` içerisindeki hiçbir express route'u (`/api/scan`, `/api/oracle`, `/api/signals`, `/api/portfolio/*`) bu fonksiyonu çağırmamaktadır.
  3. **Dinamik Import:** Repo genelinde `import('./server/agents/orchestrator')` araması yapılmış; yalnızca `server/scanner-service.ts:3` statik olarak `analyzeAssetOrchestrated` fonksiyonunu import etmektedir; `analyzeAssetOrchestratedLegacy` dinamik olarak da çağrılmamaktadır.
  4. **String-tabanlı Fonksiyon Dispatch'i:** Kod tabanında `globalThis[...]`, `eval()`, veya sözlük dispatch yapısı bulunmamaktadır.
- **Hüküm:** `analyzeAssetOrchestratedLegacy()` fonksiyonunun **üretimde aktif karar otoritesi SIFIRDIR (0)**. Kod tabanında terk edilmiş, hiçbir çağrı zincirine bağlı olmayan ölü koddur (dead code).

---

## 4. CANONICAL PIPELINE KAPSAM KANITI: HER SEMBOL İÇİN AYRI MI, TÜM EVREN İÇİN Mİ?

- **Kanıt (Dosya & Satır):** `server/agents/orchestrator.ts:131`
  ```typescript
  // Execute single canonical scan pipeline
  const pipelineResult = await executeCanonicalScanPipeline([bundle], {
    environment: "production",
    scanType: "PRODUCTION"
  });
  ```
- **Gözlenen Davranış:** `scanner-service.ts:127-166` döngüsü her bir `asset` için `analyzeAssetOrchestrated(asset)` çağırmaktadır. `analyzeAssetOrchestrated` ise her seferinde **yalnızca tek bir bundle (`[bundle]`)** içeren bir dizi oluşturup `executeCanonicalScanPipeline([bundle])` fonksiyonunu çalıştırmaktadır.
- **Sonuç:**
  1. `executeCanonicalScanPipeline` fonksiyonu her sembol için **ayrı ve bağımsız bir tarama turu gibi** çalıştırılmaktadır.
  2. `canonical_scan_evidence` tablosuna her bir sembol taramasında `universeCount = 1` olan parçalı kayıtlar üretilmektedir.
  3. Bu durum, Global Kural 196-201 ve FAZ H kurallarını doğrudan ihlal etmektedir: Tüm evrenin tek bir pipeline çalışmasında toplu değerlendirilmesi (`executeCanonicalScanPipeline(allBundles)`) ve `canonical_scan_evidence` tablosuna tüm evreni kapsayan tek bir kanonik oturum kaydı yazılması gerekmektedir.

---

## 5. GERÇEK PRODUCTION'DA KULLANILAN TEKNİK FONKSİYONLAR LİSTESİ

Aşağıdaki tablo, üretim karar yolunda an itibarıyla yetkili olan fonksiyonların dosya, satır ve rol dökümüdür:

| Bileşen | Dosya Yolu | Satır Aralığı | Fonksiyon Adı | Gerçek Üretim Rolü |
| :--- | :--- | :--- | :--- | :--- |
| **Pivot Tespiti** | `server/geometry/canonical-pivot.ts` | 275-350 | `findCanonicalPivots()` | Yalnızca geçmiş doğrulanmış barlarla sol/sağ onaylı pivotları çıkarır. |
| **Dış Zarf Çizgileri** | `server/geometry/outer-envelope.ts` | 136-220 | `findCanonicalOuterEnvelopes()` | Pivotlar arasından minTouches dokunuşlu direnç/destek dış zarflarını üretir. |
| **Breakout & Ledger** | `server/geometry/breakout-engine.ts` | 721-850 | `evaluateBreakStateWithLedger()` | Kırılım durumunu tespit eder, SQLite ledger'a atomik yazar. |
| **M15 Teyit Kapısı** | `server/geometry/breakout-engine.ts` | 237-320 | `evaluateM15Confirmation()` | Hacim, penetrasyon ve çoklu bar tutunmasını M15 mumuyla denetler. |
| **Kanonik Skor** | `server/geometry/canonical-score.ts` | 422-493 | `calculateCanonicalOpportunityScore()` | Adayı 0-100 arasında skorlar (Structure, RSI, Vol, Sweep, Macro). |
| **RSI & Divergence** | `server/geometry/rsi-engine.ts` | 225-310 | `generateCanonicalRsiEvidence()` | 14-Wilder RSI serisi ve pivot-uyumsuzluğu kanıtı üretir. |
| **Likidite Sweep** | `server/geometry/canonical-score.ts` | 304-362 | `scoreSweepComponent()` | Yapısal fitil sweep kanıtını puanlar. |
| **Zorunlu Stop** | `server/geometry/canonical-targets.ts` | 350-410 | `calculateCanonicalStop()` | Karşıt onaylı pivot veya yapısal sweep seviyesini stop belirler. |
| **3 Hedef (T1/T2/T3)**| `server/geometry/canonical-targets.ts` | 83-220 | `calculateCanonicalTargets()` | Mevcut ve üst-TF pivotlarından 3 ayrı sıralı hedef seçer. |
| **R:R & Kalan Potansiyel**| `server/geometry/canonical-targets.ts`| 420-488 | `evaluateCanonicalRiskReward()` | T2 kalan potansiyel (>=%10) ve T2 R:R (>=1.5) hesaplar. |
| **Çoklu Zaman Dilimi**| `server/geometry/canonical-mtf.ts` | 200-340 | `evaluateCandidateMTFContext()` | Üst-TF trend uyumu ve karşıt kırılım varlığını denetler. |
| **Makro Entegrasyon**| `server/market-data.ts` | 860-925 | `getMacroSnapshot()` | DXY, USDT.D, BTC.D, VIX, US10Y verilerini toplar. |
| **Küratör & Top 10** | `server/geometry/canonical-scan-pipeline.ts`| 510-580 | `curatedTop10` sıralama döngüsü | Adayları 9 seviyeli asimetrik hiyerarşiyle sıralar. |

---

## 6. DOĞRULANMIŞ KRİTİK RİSKLER VE HATALAR TABLOSU (AUDIT BULGULARI)

Her bir bulgu adli kesinlikle dosyası, satırı, gözlenen hatalı davranışı, gerekçesi, erişilebilirliği, tam düzeltme reçetesi ve doğrulanması gereken testleriyle aşağıda sunulmuştur:

| ID | Seviye | Dosya:Satır | Fonksiyon | Gözlenen Davranış | Neden Hatalı? | Production Erişilebilirliği | Tam Düzeltme Reçetesi (Exact Fix) | Gereken Test |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FA-01** | **P0** | `server/geometry/canonical-score.ts:8-27, 422-493` | `calculateCanonicalOpportunityScore` | Skor sözleşmesi 0-100 aralığında (Structure: 40, RSI: 20, Volume: 15, Sweep: 15, Macro: 10). | Global Kural 5-11 ve FAZ F kesin olarak 0-135 ham skor sözleşmesini (Fiyat Kırılımı: 45, RSI Çizgi: 40, RSI Divergence: 25, Sweep: 10, Hacim: 15) zorunlu kılar. Makro skora puan ekleyemez (Kural 23). | **AKTİF PRODUCTION** (Her sinyalin skoru buradan üretilmektedir) | `canonical-score.ts` tamamen FAZ F kurallarına geçirilecek; 0-135 sözleşmesi, ikili puanlama (tam veya 0), makro çıkarılacak. | `phase7-canonical-score-test.ts` (135 puan, ikili puanlama testleri) |
| **FA-02** | **P0** | `server/geometry/canonical-scan-pipeline.ts:242` | `executeCanonicalScanPipeline` | `timeframesToScan: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"]` tanımlı. | Global Kural 12-13: "15m, yeni fırsat üretiminden ve giriş teyidinden tamamen kaldırılacak — hem bağımsız tarama hem gate olarak. Üretim analiz zaman dilimleri: yalnızca 1h, 4h, 1d, 1w." | **AKTİF PRODUCTION** (Her taramada 15m taranıyor) | `timeframesToScan` dizisinden `"15m"` kaldırılacak; `ActiveScanTimeframe = '1h' \| '4h' \| '1d' \| '1w'` yapılacak. | Zaman dilimi izolasyon ve bağımsızlık testleri |
| **FA-03** | **P0** | `server/geometry/canonical-scan-pipeline.ts:411-419` | `executeCanonicalScanPipeline` | `isM15Confirmed` kontrolü 1h, 4h, 1d, 1w dahil tüm zaman dilimlerini gate'liyor. | Kural 13-15: 1h mum kendi kapanışıyla teyittir; 4h/1d/1w için kırılım gözleminden sonra gelen ilk kapalı H1 mum teyittir. M15'in tüm zaman dilimlerini gate'lemesi fırsatları haksız yere yok etmektedir. | **AKTİF PRODUCTION** (Tüm adaylar M15 şartı sağlanmadığında CONFIRMED aşamasında eleniyor) | `isM15Confirmed` kaldırılacak; `verifyH1EntryConfirmation()` motoru bağlanacak. | `verifyH1EntryConfirmation` birim ve entegrasyon testleri |
| **FA-04** | **P0** | `server/geometry/canonical-scan-pipeline.ts:293` | `executeCanonicalScanPipeline` | `activeOpposingBreakout: { exists: false }` sabit literal nesne olarak atanmış. | Kural 181: Sabit placeholder gerçeği yansıtmaz; üst zaman dilimlerinde gerçekten aktif karşıt kırılım olup olmadığı SQLite break-event ledger üzerinden aranmalıdır. | **AKTİF PRODUCTION** (Karşıt kırılımlar MTF'de asla tespit edilemiyor) | SQLite ledger üzerinden o sembolün üst-TF'deki aktif, karşıt yönlü geçerli kırılımı sorgulanacak. | MTF karşıt kırılım sert veto testi |
| **FA-05** | **P1** | `server/geometry/canonical-scan-pipeline.ts:370`, `canonical-mtf.ts:220`, `canonical-pivot.ts:296, 347`, `breakout-engine.ts:469` | Çeşitli | `options.customAtr \|\| ... \|\| 1.0` veya `1e-6` şeklinde sentetik ATR fallback'leri mevcut. | Global Kural 24 ve Kural 100: "Hiçbir üretim yolunda sentetik varsayılan ATR kullanılamaz. ATR yetersizse DATA_INSUFFICIENT_HISTORY veya INVALID_INDICATOR_INPUT ile durulmalıdır." | **AKTİF PRODUCTION** (Veri eksikliğinde 1.0 veya 1e-6 fallback'i devreye girebiliyor) | ATR hesaplanamadığında sentetik 1.0/1e-6 dönmek yerine hata fırlatılacak veya durum `INVALID` işaretlenecek. | ATR yetersiz veri red testleri |
| **FA-06** | **P0** | `server/geometry/canonical-scan-pipeline.ts:643` | `executeCanonicalScanPipeline` | `const passedCount = Math.min(enteringCount, rawPassed);` ile huni sayısı yapay sınırlanıyor. | Global Kural 200: "canonical-scan-pipeline.ts:643'teki Math.min() ile bozuk huni sayısı gizleme kaldırılır. Stage invariants ihlal edilirse pipeline FAIL." | **AKTİF PRODUCTION** (Huni tutarsızlıkları sessizce maskeleniyor) | `Math.min` kaldırılacak; `passedCount` doğrudan aday ID setinden hesaplanacak, `passedCount > enteringCount` ise hata fırlatılacak. | Huni kesin monotonluk ve stage invariant testi |
| **FA-07** | **P0** | `server/geometry/production-truth-engine.ts:92, 113, 122, 131, 140, 149, 194` | `evaluateMandatoryPublicationGates` | Gate 1, 3, 4, 5, 6, 7 ve 9'un durumları sabit `"PASS"` olarak hardcoded yazılmış! | Kural 48 ve FAZ B Kural 69: Test çalıştırılmadan ve gerçek kanıt olmadan verilen PASS sahtedir; durum union'ı `PASS \| FAIL \| UNVERIFIED` olmalı, test yoksa `UNVERIFIED` dönmelidir. | **AKTİF PRODUCTION** (Production Truth raporunda tüm kapılar gerçek kanıt olmaksızın yeşil görünüyor) | Sabit "PASS" stringleri kaldırılacak; her gate yalnızca izole test suite'lerinin JSON kanıt dosyasını doğrulayarak PASS olabilecek. | Production Truth dinamik kanıt ve UNVERIFIED doğrulama testi |
| **FA-08** | **P0** | `server/agents/orchestrator.ts:131` & `server/scanner-service.ts:127` | `analyzeAssetOrchestrated` & `executeFullScan` | Canonical pipeline her sembol için tek elemanlık dizi `[bundle]` ile çağrılıyor. | Global Kural 196: `scanner-service.ts` tam evrenin bundle'larını oluşturmalı; `executeCanonicalScanPipeline` bütün evren için TEK BİR KEZ çağrılmalı ve tek bir kanıt kaydı oluşturmalıdır. | **AKTİF PRODUCTION** (Full scan yerine parçalı sembol scan'leri yapılıyor, kümeleme ve tekil evren evidence'ı oluşmuyor) | `scanner-service.ts` tüm evrenin bundle'larını toplayıp tek bir `executeCanonicalScanPipeline(allBundles)` çağrısı yapacak. | Tek full-universe pipeline çağrısı ve tek evidence row testi |
| **FA-09** | **P2** | `server/agents/orchestrator.ts:172` | `analyzeAssetOrchestratedLegacy` | Eski legacy fonksiyon repo içinde tanımlı duruyor. | Global Kural 37 & 204: Ölü veya yetkisiz kodların üretimde yetkisi olmadığı kanıtlanmalı ve kontrollü izole edilmelidir. | **ÖLÜ KOD** (Hiçbir endpoint, route veya import zincirinde çağrılmıyor) | Açıkça `// DEPRECATED_LEGACY_ISOLATED` olarak etiketlenecek veya Faz H'de tamamen temizlenecek. | Call graph ve erişilebilirlik mimari testi |
| **FA-10** | **P1** | `server/market-data.ts:934` | `getSyntheticUsdtDCandles` | 4 coin'in kline'ları ve sabit 115B proxy ile sentetik USDT.D mumu üreten fonksiyon üretim dosyasında bulunuyor. | Global Kural 24 ve Kural 88: Sentetik market verisi yasaktır. Üretim kodundan tamamen kaldırılmalı veya `TEST_ONLY` olarak izole edilmelidir. | **ÜRETİM DOSYASINDA MEVCUT** (Şu an yalnızca test dosyalarında çağrılıyor, üretimde çağrı yok ama sızıntı riski yüksek) | `server/market-data.ts` içerisinden kaldırılacak veya `tests/fixtures/synthetic-usdt.ts` içerisine taşınacak. | Sentetik veri üretim import yasağı testi |
| **FA-11** | **P1** | `package.json:14-17` vs `test/*.ts` | Test Altyapısı | `package.json` scriptleri (`npm test`, `test:unit`, `test:integration`) sadece `tests/runner.*` dosyalarını çalıştırıyor; `test/phase*-test.ts` paketleri scriptlerde yok. | Kural 54, 233: Birim testleri gerçek yön/seviye/rejection doğrulaması yapan kanonik testleri kapsamıyor. `npm run test:regression` ve `npm run test:historical` scriptleri eksik. | **MÜHENDİSLİK ALTYAPISI** (Geliştirici `npm test` dediğinde kanonik motor testleri çalışmıyor) | `package.json` scriptleri güncellenecek; tüm Faz testlerini içeren birleşik koşucular (`test:regression`, `test:historical`) eklenecek. | Test koşucu kapsam ve assertion exit-code testleri |
| **FA-12** | **P1** | `server/agents/curator-engine.ts:106, 161` | `calculateCompositeScore`, `curateOpportunitiesDualLayer` | Küratör motoru kanonik `overallScore` yanında kendi `compositeScore = overall*0.4 + rr*10*0.35 + pot*0.25` formülünü hesaplayıp sıralama yapıyor. | Global Kural 205-206: "Canonical fırsatın core alanları yalnız canonical pipeline’dan gelir. Downstream sistemler ikinci bir fırsat skor/target motoru olamaz." | **AKTİF PRODUCTION** (Top 10 seçimi canonical pipeline dışında bir kompozit skorla yapılıyor) | Küratör sıralaması doğrudan FAZ 13 asimetrik sıralama kurallarına (T2 R:R -> T2 kalan potansiyel -> T3 -> kanonik skor) bağlanacak. | Downstream immutability ve küratör uyumluluk testi |

---

## 7. M15 ZAMAN DİLİMİNİN TÜM BAĞIMLILIK HARİTASI

M15, sistemin aşağıdaki tüm katmanlarına nüfuz etmiş durumdadır:
1. **Tip Tanımları (`server/geometry/types.ts` & `server/types.ts`):** `Timeframe` union'ı içinde `"15m"` aktif değer olarak yer almaktadır.
2. **Kanonik Pipeline (`server/geometry/canonical-scan-pipeline.ts`):**
   - Satır 242: `timeframesToScan` dizisinde `"15m"` taranmaktadır.
   - Satır 411-419: `isM15Confirmed` kontrolü tüm kırılımları gate'lemektedir.
   - Satır 603: `m15Confirmed: boolean` alanı her fırsat objesine yazılmaktadır.
3. **Breakout & Ledger (`server/geometry/breakout-engine.ts`):**
   - `evaluateM15Confirmation()` fonksiyonu.
   - `BreakoutEventLedgerEntry` içerisindeki `m15ConfirmationState`, `m15VolumeRatio`, `m15PenetrationAtr`, `m15ConfirmTime` alanları.
   - SQLite `break_event_ledger` tablosunda `m15ConfirmationState`, `m15VolumeRatio`, `m15PenetrationAtr` sütunları.
4. **Skor Motoru (`server/geometry/canonical-score.ts`):**
   - Satır 244-255: Hacim skoru doğrudan `ledgerEntry.m15VolumeRatio` değerine bağlanmıştır.
5. **MTF Motoru (`server/geometry/canonical-mtf.ts`):**
   - Satır 71: `MIN_CLOSED_BARS_REQUIREMENT["15m"] = 50`.
   - `evaluateCandidateMTFContext()` fonksiyonunda `rawM15Candles` parametresi ve `m15VerificationProof` alanı.
6. **Piyasa Verisi (`server/market-data.ts`):**
   - `getLiveAssetCandles(asset, '15m', 1500)` çağrıları Binance ve Yahoo API'lerine 15 dakikalık bar sorgusu atmaktadır.
7. **Orchestrator (`server/agents/orchestrator.ts`):**
   - Satır 105: Her varlık için 1500 adet 15m mumu çekilmektedir.

**Faz E Geçiş Planı:** Bu bağımlılıklar Faz E'de geriye dönük veri kaybı yaşanmadan, veritabanı şeması korunarak `ActiveScanTimeframe = '1h' | '4h' | '1d' | '1w'` olarak güncellenecek; yeni giriş teyidi `verifyH1EntryConfirmation()` motoruna devredilecektir.

---

## 8. PAKET SCRIPTLERİ VE TEST KALİTESİ DENETİMİ

- `package.json` içerisindeki test scriptleri:
  - `"test": "OLYMPUS_ENV=test tsx tests/runner.unit.ts"`
  - `"test:unit": "OLYMPUS_ENV=test tsx tests/runner.unit.ts"`
  - `"test:integration": "OLYMPUS_ENV=test tsx tests/runner.integration.ts"`
  - `"test:live": "OLYMPUS_ENV=test tsx tests/runner.live.ts"`
- `test/` dizinindeki 11 adet kanonik faz test dosyası (`phase2` ile `phase13` arası) hiçbir npm script'ine bağlı değildir.
- `tests/runner.unit.ts` ve `tests/runner.integration.ts` çalıştırıldığında exit code 0 ile tamamlanmaktadır; ancak bu testler eski Faz 1 seviyesindeki PnL ve izolasyon kurallarını doğrulamakta, Faz 3-13 arasındaki kanonik geometri, breakout ledger, 0-135 skor ve H1 teyit kurallarını test etmemektedir.
- `npm run typecheck` (`tsc --noEmit`) komutu çalıştırılmış ve **sıfır hata (0 error)** ile tamamlandığı doğrulanmıştır.

---

## 9. FAZ A KABUL VE KAPI ONAYI

| Denetim Maddesi | Beklenen Durum | Gerçekleşen Adli Durum | Sonuç |
| :--- | :--- | :--- | :--- |
| **Kod Değişmezliği** | Hiçbir üretim kodu değiştirilmemeli | Tek bir satır kod değiştirilmedi | **PASS** |
| **Veritabanı Dokunulmazlığı**| SQLite dosyalarına yazılmamalı | Tüm SQLite dosyaları salt-okunur incelendi, checksum/boyut korundu | **PASS** |
| **Call Graph Kanıtı** | Gerçek üretim çağrı zinciri kanıtlanmalı | `server.ts` -> `scanner-service` -> `orchestrator` -> `canonical-scan-pipeline` tam zinciri çıkarıldı | **PASS** |
| **Legacy Kod Ayrımı** | `analyzeAssetOrchestratedLegacy` yetkisi kanıtlanmalı | Repo genelinde sıfır çağrı ile ölü kod olduğu kanıtlandı | **PASS** |
| **P0/P1 Bulguları** | Her risk dosya:satır ile kanıtlanmalı | 12 adet adli bulgu (FA-01 - FA-12) dosya/satır ile tam belgelendi | **PASS** |
| **Çıktı Belgesi** | `docs/PHASE_A_FORENSIC_AUDIT.md` üretilmeli | Eksiksiz üretildi | **PASS** |

### FAZ A SONUCU: **PASS (KABUL EDİLDİ)**
*(Global kural 61 uyarınca: Rapor sunulmuştur, sonraki faza geçilmeden kullanıcı onayı beklenmektedir).*

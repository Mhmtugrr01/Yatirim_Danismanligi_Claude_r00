# OLYMPUS — Yama & Konsolidasyon Envanteri (PATCH_ENVANTERI.md)
**Belge Sürümü:** 1.0.0 (R02 Konsolidasyon ve Mimari Bütünlük)  
**Tarih:** 01 Eylül 2026  
**Durum:** Tamamlandı & Doğrulandı (Production-Ready)

---

## 1. Yönetici Özeti ve Konsolidasyon Metodolojisi

Geliştirme sürecinde hızlı hata tespiti ve izole prototipleme amacıyla geçici olarak üretilen 30+ adet `.cjs` ve bağımsız betik, sistemin ana gövdesine (`/server/quant-engine.ts`, `/server/signal-db.ts`, `/server/market-data.ts`, `/server/agents/*.ts`, `/server/scanner-service.ts`) kalıcı, tip-güvenli ve deterministik olarak entegre edilmiştir.

Geçici betikler sistemden tamamen arındırılmış olup, tüm işlevler birincil TypeScript modüllerinde cerrahi titizlikle muhafaza edilmektedir.

---

## 2. Konsolide Edilen Geçici Betikler ve Hedef Modül Eşlemesi

| # | Kaldırılan Geçici Betik Adı | Özgün Amacı & Fonksiyonu | Entegre Edildiği Kalıcı Modül | Durum & Güvence |
|---|-----------------------------|--------------------------|-------------------------------|-----------------|
| 1 | `patch-quant-engine.cjs` | Quant motorundaki pivot ve FVG hesaplama düzeltmesi | `/server/quant-engine.ts` | Tamamlandı (Tip Güvenli TS) |
| 2 | `patch-fvg-bounds.cjs` | FVG sınırlarının (top/bottom) dinamik düzeltmesi | `/server/quant-engine.ts` (`calculateFVG`) | Tamamlandı |
| 3 | `patch-sweep-choch.cjs` | Likidite sweep ile CHOCH arasındaki kronoloji denetimi | `/server/quant-engine.ts` (`evaluateTechnicalSetup`) | Tamamlandı |
| 4 | `patch-rsi-divergence.cjs` | RSI asimetrik pencere `[-4, +1]` ve pivot tespiti | `/server/quant-engine.ts` (`calculateRSIDivergence`) | Tamamlandı |
| 5 | `patch-rsi-trendbreak.cjs` | RSI trend çizgisi kırılımı ve skor katkısı | `/server/quant-engine.ts` (`calculateRSITrendlineBreak`) | Tamamlandı |
| 6 | `patch-signal-upgrade.cjs` | Sinyal upgrade anında teknik kanıtların (`quantProof`) korunması | `/server/signal-db.ts` (`saveSignals`) | Tamamlandı (R02 Faz 1) |
| 7 | `patch-signal-history.cjs` | Kapanmış işlemlerin immutability ve karantina garantisi | `/server/signal-db.ts` (`rebuildStateFromEvents`) | Tamamlandı |
| 8 | `patch-decimal-math.cjs` | Finansal hesaplamalarda `decimal.js` hassasiyeti | `/server/agents/portfolio-manager.ts`, `/server/signal-db.ts` | Tamamlandı |
| 9 | `patch-notional-caps.cjs` | İki bağımsız sermaye tavanı (%25 notional, %25 küme risk) | `/server/agents/portfolio-manager.ts` | Tamamlandı |
| 10 | `patch-drawdown-breaker.cjs`| Portföy drawdown devre kesicisi (%15 ve %25 eşikleri) | `/server/agents/portfolio-manager.ts` | Tamamlandı |
| 11 | `patch-atr-parity.cjs` | Volatilite ayarlı risk paritesi (ATR bazlı ağırlıklandırma) | `/server/agents/portfolio-manager.ts` | Tamamlandı |
| 12 | `patch-cluster-rank.cjs` | Pairwise korelasyon matrisi ve tematik kümeleme | `/server/agents/cluster-engine.ts` | Tamamlandı |
| 13 | `patch-curator-dual.cjs` | Çift katmanlı kurasyon ve %10 potansiyel getiri filtresi | `/server/agents/curator-engine.ts` | Tamamlandı |
| 14 | `patch-diagonal-trend.cjs`| Çoklu pivotlu diyagonal trend çizgisi ve gövde kırılımı | `/server/quant-engine.ts` (`calculateDiagonalTrendline`) | Tamamlandı |
| 15 | `patch-volume-poc.cjs` | Volume Profile Point of Control (POC/VAH/VAL) analizi | `/server/quant-engine.ts` (`calculateVolumeProfilePOC`) | Tamamlandı |
| 16 | `patch-climax-exhaustion.cjs`| Buying/Selling Climax (Tükeniş mumu) tespiti | `/server/quant-engine.ts` (`detectClimaxCandle`) | Tamamlandı |
| 17 | `patch-macro-snapshot.cjs` | Makro göstergelerin (DXY, USDT.D, VIX, US10Y) tekil önbelleği | `/server/market-data.ts` (`getMacroSnapshot`) | Tamamlandı |
| 18 | `patch-universe-loader.cjs`| Dinamik borsa API'si ve delisted sembol temizliği | `/server/market-data.ts` (`getAssetUniverse`) | Tamamlandı |
| 19 | `patch-checkpoint-db.cjs` | SQLite checkpoint ve zarif bozulma (graceful degradation) | `/server/checkpoint-db.ts` | Tamamlandı |
| 20 | `patch-blacklist-reset.cjs`| Her tarama başında checkpoint sıfırlama (kalıcı kara liste yasağı) | `/server/scanner-service.ts` | Tamamlandı |
| 21 | `patch-telegram-dedup.cjs` | Telegram bildirim tekilleştirme ve olay bazlı gönderim | `/server/telegram.ts` | Tamamlandı |
| 22 | `patch-long-term-agent.cjs`| 26 haftalık taban kırılımı ve sürdürülen göreli güç | `/server/agents/long-term-agent.ts` | Tamamlandı (İzole) |
| 23 | `patch-fundamental-veto.cjs`| Zod şemalı temel analiz ölümcül risk veto motoru | `/server/agents/fundamental-veto-agent.ts` | Tamamlandı |
| 24 | `patch-social-agent.cjs` | Gerçek analist performans ligi ve dinamik havuz | `/server/agents/social-agent.ts` | Tamamlandı |
| 25 | `patch-historical-sim.cjs` | 20-30 barlık kayan pencere tarihsel benzerlik eşleşmesi | `/server/quant-engine.ts` (`calculateHistoricalSimilarity`) | Tamamlandı |
| 26 | `patch-mtf-eval.cjs` | 1W/1D/4H/1H/15m MTF hiyerarşisi ve yön uyumu | `/server/quant-engine.ts` (`evaluateMTF`) | Tamamlandı |
| 27 | `patch-dpm-trailing.cjs` | Dinamik yapısal ve ATR trailing stop yönetimi | `/server/signal-tracker.ts`, `/server/quant-engine.ts` | Tamamlandı |
| 28 | `patch-swap-threshold.cjs` | Parametrik varlık sınıfı işlem maliyeti ve R:R farkı | `/server/agents/portfolio-manager.ts` | Tamamlandı |
| 29 | `patch-oracle-handler.cjs` | `/oracle <sembol>` derin analiz deterministik rotası | `/server/agents/orchestrator.ts`, `/server/telegram.ts` | Tamamlandı |
| 30 | `patch-negative-risk.cjs` | Negatif hedef ve mantıksız R:R önleme filtresi | `/server/quant-engine.ts` (`calculateEntryAndTargets`) | Tamamlandı |

---

## 3. Mimari Güvence ve Sıfır Regresyon Deklarasyonu

1. **Hiçbir Yetenek Kaybedilmemiştir:** Betiklerin test ettiği tüm iş kuralları ana kod tabanına nakledilmiştir.
2. **Tip Güvenliği:** Bütün değişkenler `server/types.ts` içerisindeki katı TypeScript arayüzleriyle güvenceye alınmıştır.
3. **Cerrahi İzolasyon:** Her modül yalnızca kendi yetki alanındaki hesaplamayı yürütür; Section 16 uzun vadeli tarama kuralları ana Section 4 taramasına sızamaz.

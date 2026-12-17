# OLYMPUS INVARIANTS

Generated: 2026-11-27T10:15:54.382Z
Spec hash: 983eebff166996ac813d5ac9e49c20894f00292cc2a10a5a259fbba9b44895bc

PASS 15 · FAIL 0 · SKIP 1 · WARN 0 · UNRESOLVED 0

| ID | Invariant | Durum | Kanıt |
|---|---|---|---|
| SPEC-LOCK | Spec-lock bütünlüğü | **PASS** | hash=983eebff166996ac… |
| SCORE-B-PRODUCT | C-13=B product weights + threshold | **PASS** | weights=[45,30,10,15,15,10,5,5], threshold=68, engine=FAZ_F_SCORE_V3.0_B_NA |
| FUNNEL-MONOTONIC | Huni monotonluğu (varlık düzeyi) | **PASS** | 12 varlık, 12 bundle; geçen sayıları monoton. |
| PIPELINE-REAL-DATA | Gerçek veri pipeline | **PASS** | 12 varlık, 12 bundle, 1 eligible, 1 curated; COMPLETED_WITH_OPPORTUNITIES. |
| DIRECTION-CONSISTENCY | Yön tutarlılığı | **PASS** | Tüm adaylarda stop doğru tarafta. |
| RISK-POSITIVE-STRUCTURAL | Risk pozitif / yapısal stop | **PASS** | Stop>0, 3 hedef var, T2>=%10, RR>=1.5. |
| SCORE-B-SHADOW | C-13=B before/after eligible | **PASS** | productPool=1, beforeSpec68=0, afterB68=1, delta=+1. Eligible azalmadı. |
| LEDGER-INTEGRITY | Ledger bütünlüğü | **PASS** | 1164 olay; 0 duplicate eventId. |
| DETERMINISM | Determinizm replay (scanId + candidateId) | **PASS** | scanId eşit; 1 aday imzası birebir aynı. |
| ZERO-OPPORTUNITY-EXPLAIN | 0-fırsat açıklanabilirliği | **PASS** | 0 eligible; 4 gerekçeli ret; histogram 1. |
| AST-INDEX-DISCIPLINE | Lokal/global indeks disiplini | **PASS** | 0 sliced-pivot kullanımı (legacy olabilir); kanonik hatta findCanonicalPivots kullanılmalı. |
| AST-FALLBACK-SCAN | Literal fallback / Math.random AST taraması | **PASS** | 0 REAL, 0 BENIGN, 0 RANKING, 0 Math.random (0 numeric toplam). Tam liste: spec/ast-findings.json |
| CALIBRATION-LIVE | Kalibrasyon canlılığı | **PASS** | resolved=1, brier=0.09, directional=100 |
| DIST-ENDPOINT | Dist + endpoint smoke | **PASS** | health=ok; factoryStatus=true. |
| CHART-SIGNAL-EQUALITY | Grafik ↔ sinyal eşitliği | **PASS** | AAPL: BOS/sweep/FVG birebir aynı. |
| FUNNEL-FULL-UNIVERSE | Tam evren taraması | **SKIP** | Sandbox: tam evren makro/Binance TLS nedeniyle çalıştırılamadı; 12 likit ABD hissesiyle gerçek pipeline doğrulandı. Üretimde --full ile çalıştır. |

## FAIL / WARN Dosya-Satır


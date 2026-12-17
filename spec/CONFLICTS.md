# OLYMPUS CONFLICTS — Spec-Lock

Generated: 2026-11-27T10:15:18.084Z
Rules: 50 · Decisions: 13 · Conflicts: 17 · Open: 0

| ID | Çelişki | Kurallar | Karar | Durum | Not |
|---|---|---|---|---|---|
| C-01 | Skor ölçeği 100 vs 135 | SCORE-001, SCORE-003 | D-01 | **RESOLVED** | Karar 135; 100 yalnız gösterim normalizasyonu. |
| C-02 | Eşik 50 vs 68 | SCORE-002 | D-02 | **RESOLVED** | 68/135 kilit. |
| C-03 | RSI zorunlu AND vs bonus | BOS-001, RSI-001 | D-03/D-04 | **RESOLVED** | BOS zorunlu; RSI bonus. |
| C-04 | minTouches 2 vs 3 | STRUCT-002 | D-08 | **RESOLVED** | 3. |
| C-05 | Lookback 14/50 vs 1500/1000/500/500/250 | TF-002 | D-09 | **RESOLVED** | Derin lookback kilit. |
| C-06 | 15m sinyal TF vs yalnız teyit | TF-001 | D-07/D-05 | **RESOLVED** | 15m yalnız giriş. |
| C-07 | Canlı bar vs kapalı bar | TF-003 | D-05 | **RESOLVED** | PROVISIONAL + 15m kapalı yayın. |
| C-08 | Sınıf başına 10 vs global 10 | PORT-001 | D-06 | **RESOLVED** | Radar sınıf-10; aktif global-10. |
| C-09 | BIST varsayılan açık vs kapalı | UNIV-001, UNIV-004 | D-10 | **RESOLVED** | Kapalı + toggle. |
| C-10 | Yalnız altın vs 4 emtia | UNIV-005 | D-11 | **RESOLVED** | Altın+gümüş+Brent+WTI. |
| C-11 | Destek kırılması short vs çıkış | PORT-002 | D-12 | **RESOLVED** | Çıkış. |
| C-12 | %90 doğruluk vaadi vs doğruluk vaadi yasağı | CEO-002 | — | **RESOLVED_BY_POLICY** | r04 kırmızı çizgisi: vaat yok; kalibrasyon var. |
| C-13 | Makro/tükeniş/S-R/MTF ağırlığı 15 vs 0 | SCORE-004, SCORE-005 | D-13 | **RESOLVED** | B ağırlıkları kilit: 45/30/10/15/15/10/5/5; N/A bileşen düşülüp kalan üzerinden 135’e normalize. |
| C-14 | T2 vs T3 %10 filtresi | TARGET-002 | D-02 | **RESOLVED** | T2 kalan potansiyel. |
| C-15 | Sabit R vs yapısal hedefler | TARGET-001 | — | **RESOLVED_BY_POLICY** | r04 §3.4: yapısal; sabit R yalnız fallback. |
| C-16 | Normalize 100 vs 135 | SCORE-001 | D-01 | **RESOLVED** | Gösterim normalizasyonu. |
| C-17 | Toplam 10 vs sınıf başına 10 | PORT-001 | D-06 | **RESOLVED** | Radar sınıf-10 / aktif global-10. |

## Açık Soru

Yok.

# OLYMPUS — KALICI TEST VE REGRESYON ENVANTERİ (TEST_ENVANTERI.md)

Bu envanter, R02 direktifi uyarınca dağınık, tek seferlik ve tekrarlı teşhis script'lerinin fiziksel olarak silinmesi ve yerlerine kalıcı, deterministik ve yüksek kapsamlı regresyon paketlerinin konulması sonrasındaki resmi test yapısını listeler.

---

## 1. Kalıcı Regresyon Testleri

| Test Dosyası | Konum | Amaç ve Kapsam |
| :--- | :--- | :--- |
| **`regression_r02_end_to_end.test.ts`** | `tests/` | Şartnamenin 10 çekirdek kuralını (Sweep->CHOCH, RSI OR mantığı, RSI [-4,+1] pencere, MTF çelişki, FVG, Negatif Risk, T1 Breakeven, İndeks Haritalama, Lookback Tavanları, Gövde Kırılımı) ve 5 gerçek piyasa varlığını (BTC, ETH, THYAO, NVDA, XAUUSD) uçtan uca denetler. |
| **`regression_signal_upgrade_evidence.test.ts`** | `tests/` | Sinyal yerinde güncellendiğinde (`UPGRADED`), yeni Pivot/RSI/Sweep kanıtlarının güncellendiğini ve eski kanıtların `previousValues` altına arşivlendiğini doğrular. |

---

## 2. Test Çalıştırma Komutları

```bash
# Tüm R02 regresyon test süitini çalıştırmak için:
npx tsx tests/regression_r02_end_to_end.test.ts
npx tsx tests/regression_signal_upgrade_evidence.test.ts
```

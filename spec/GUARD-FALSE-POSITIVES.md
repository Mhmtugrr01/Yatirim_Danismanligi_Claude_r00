# WORKSPACE-GUARD — Yanlış Pozitifler ve Düzeltme

**Kaynak:** `C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs`  
**Düzeltilmiş dosya:** `fabrika/tools/workspace-guard.fixed.mjs`  
**Test:** `node tests/guard-false-positives.test.mjs` → **10/10 PASS**

## Kanıtlanan yanlış pozitifler

| # | Komut | Eski guard davranışı | Kök neden (eski dosya) |
|---|---|---|---|
| 1 | `Invoke-RestMethod https://github.com/...` | `yazma hedefi workspace disinda (s://github.com/...)` | Satır 55: `[A-Za-z]:[\\/]` regex'i `https://` içindeki `s://`'i sürücü yolu sanıyor. |
| 2 | `$t = $x -replace '<[^>]+>', ''` | Yazma hedefi reddi | Satır 61: `>` redirection regex'i tırnak içindeki `>` karakterini yakalıyor. |
| 3 | `Get-Command git-credential-manager` | `C:\Program Files\...` yazma hedefi sanılıyor | Satır 61: `git` kelimesi writeIntent sayılıyor; satır 63-65 tüm path'leri denetliyor. |
| 4 | `Copy-Item "Desktop\r03.zip" "AI-Workspace\r03.zip"` | Kaynak (okuma) dışarıda diye reddediliyor | Satır 63-65: hedef değil, tüm path'ler denetleniyor. |
| 5 | `git ls-remote origin` / `git status` | Yazma niyeti sayılıyor | Satır 61: `git` genel writeIntent listesinde. |

## Düzeltme

`fabrika/tools/workspace-guard.fixed.mjs`:
- `https://` ve diğer URL'ler path çıkarımından çıkarıldı.
- Redirection tespitinden önce tek/çift tırnaklı string'ler soyuluyor; `-replace '<[^>]+>'` artık `>` değil.
- `git` ve `install` genel writeIntent listesinden çıkarıldı.
- `Copy-Item`/`Move-Item`/`cp`/`mv`/`robocopy` için **yalnız hedef** denetleniyor; kaynak okuma serbest.
- `WRITE_ROOTS`: `AI-Workspace`, `fabrika`, `tests`, `spec` (bu dilimin ilan edilen kod sınırı).
- Korumalı okuma listesi ve workspace dışına yazma reddi korunuyor.

## Test

```text
✅ GUARD FALSE-POSITIVE TESTS PASSED (10/10)
```

Kapsananlar: URL, `-replace`, `Get-Content`, `Copy-Item` (dış→iç), `git ls-remote`, `git status`, `Set-Content` (dış), `Remove-Item` (dış), `Write` (dış), `Write` (iç).

## Yedek (kurulumdan önce alındı)

Orijinal guard değiştirilmeden önce yedeklendi ve SHA-256 birebir doğrulandı:

```text
Orijinal: C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs
Yedek   : C:\Users\mehmet.ugur.EKOS\AI-Workspace\.guard-backups\workspace-guard.mjs.20261127.bak
SHA-256 : CA4A31320B6C0F24F39214435A4AD53E8E8A0D49AD0E397380D0D7D0B2F54F28
MATCH   : True
```

## Kurulum — Tek Onay Gerekiyor

`.claude/hooks/` **WRITE_ROOTS dışında** olduğu için düzeltilmiş guard'ı ajan kuramıyor.
Kurulum denemesi aktif guard tarafından reddedildi (beklenen):

```text
PreToolUse:PowerShell hook error: workspace-guard: yazma hedefi workspace disinda
(C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs)
```

Sahip aşağıdaki tek komutu kendi terminalinde çalıştırmalı:

```powershell
Copy-Item "C:\Users\mehmet.ugur.EKOS\AI-Workspace\remix-remix-olympus-—-çok-ajanlı-yatırım-sinyal-sistemi_r03\fabrika\tools\workspace-guard.fixed.mjs" "C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs" -Force
```

Kurulumdan sonra doğrulama (kurulu hook üzerinde):

```powershell
# 1) URL yanlış pozitifi: çıktı yok (allow) beklenir
'{"tool_name":"PowerShell","tool_input":{"command":"Invoke-RestMethod https://github.com/x"}}' | node "C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs"

# 2) Dış yazma: permissionDecision "deny" beklenir
'{"tool_name":"PowerShell","tool_input":{"command":"Set-Content \"C:\\Windows\\x\" 1"}}' | node "C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs"

# 3) Kurulu hook, test edilen fixed dosyayla birebir aynı mı? (True beklenir)
(Get-FileHash "C:\Users\mehmet.ugur.EKOS\AI-Software-Factory\.claude\hooks\workspace-guard.mjs" -Algorithm SHA256).Hash -eq (Get-FileHash "C:\Users\mehmet.ugur.EKOS\AI-Workspace\remix-remix-olympus-—-çok-ajanlı-yatırım-sinyal-sistemi_r03\fabrika\tools\workspace-guard.fixed.mjs" -Algorithm SHA256).Hash

# 4) 10/10 test (hash eşitliği kurulu hook'un aynı kod olduğunu kanıtlar)
node "C:\Users\mehmet.ugur.EKOS\AI-Workspace\remix-remix-olympus-—-çok-ajanlı-yatırım-sinyal-sistemi_r03\tests\guard-false-positives.test.mjs"
```

**Onay durumu:** `spec/remaining.json` → `GUARD-INSTALL` (open, approvalRequired=true).
Ajan denemesi reddedildi; kurulmuş hook üzerinde test henüz çalıştırılmadı. Kanıt:
fixed dosya testi **10/10 PASS**, yedek SHA-256 eşleşmesi **True**.

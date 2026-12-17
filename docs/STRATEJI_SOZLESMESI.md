# OLYMPUS PURE SMC & DİNAMİK TREND ÇİZGİSİ TEK STRATEJİ SÖZLEŞMESİ (FAZ 3)

> **DOKÜMAN STATÜSÜ**: RESMİ VE BAĞLAYICI TEK STRATEJİ SÖZLEŞMESİ (CANONICAL STRATEGY CONTRACT)  
> **FAZ**: 3 — Tek Strateji Sözleşmesi ve Doğrulanabilir Test Vakaları  
> **MERKEZİ KONFİGÜRASYON**: `server/strategy-contract.config.ts` (`MASTER_STRATEGY_CONTRACT_CONFIG`)  
> **ÜRETİM KODU KORUMA GÜVENCESİ**: Bu fazda üretim karar mantığı henüz DEĞİŞTİRİLMEZ; mevcut üretim akışı korunur. Sözleşme, mevcut üretim kodu ile hedef kuralları net olarak ayrıştırır ve deterministik test altın vakalarıyla doğrulamayı sağlar.

---

## 1. Kapsam ve Temel Prensipler

Bu sözleşme, Olympus analiz motorunun kripto, ABD hisseleri, BIST hisseleri ve ons altın (XAUUSD) varlıklarında uygulayacağı SMC (Smart Money Concepts) ve dinamik trend çizgisi karar mantığının tek, eksiksiz, matematiksel ve tartışmasız tanımıdır.

Sözleşmenin tüm sayısal eşikleri ve toleransları `server/strategy-contract.config.ts` dosyasında tek bir merkezi kaynakta (Single Source of Truth) tanımlanmıştır. Kod tabanının hiçbir yerinde bu sayılar bağımsız veya çelişkili olarak tekrar edilemez.

---

## 2. Zaman Dilimleri (Timeframes) ve Hiyerarşi

Sistem yalnızca ve kesin olarak aşağıdaki 5 zaman dilimini tanır:
- **15m** (15 Dakika): Giriş tetikleyicisi ve teyit katmanı
- **1h** (1 Saat): Ara yapı ve momentum katmanı
- **4h** (4 Saat): Ana kurulum (setup) ve yapısal kırılım katmanı
- **1d** (Günlük): Orta vadeli yön (bias) ve makro yapı
- **1w** (Haftalık): Ana makro rejim ve tarihsel çıpa seviyeleri

### Zaman Dilimi Bar Derinlik Tavanları (Lookback Ceilings)
- **15m**: 1500 bar
- **1h**: 1000 bar
- **4h**: 750 bar
- **1d**: 500 bar
- **1w**: 260 bar (~5 yıl)
- **RSI Divergence Penceresi**: Bağımsız dar pencere (60-100 bar)

---

## 3. Yapısal Çekirdek (Structure Engine)

### 3.1 Onaylı Pivotlar ve Belirginlik (Prominence K)
Bir fiyat noktasının yapısal pivot tepe (High) veya pivot dip (Low) kabul edilmesi için:
- Kendisinden önce (sol) ve sonra (sağ) minimum $n$ adet bar boyunca ilgili yöndeki en uç nokta olmalıdır.
- **Çıpa (Anchor) Belirginliği**: Rejimdeki en belirgin çıpa pivotu için sol/sağ kalıcılık katsayısı $K \ge 20$ bar olmalıdır.
- **Ters Hareket Kanıtı**: Çıpa oluştuktan sonra en az $2.0 \times \text{ATR}$ büyüklüğünde anlamlı bir ters hareket gerçekleşmiş olmalıdır.
- **Asla Aşılmama Kuralı**: Çıpadan sonra gelen hiçbir bar, çıpa tepe ise çıpanın üstüne çıkamaz; çıpa dip ise çıpanın altına inemez.

### 3.2 Dış-Zarf Teğet Çizgisi (Convex Envelope Tangent Line)
- Çıpa noktasından başlar.
- Çıpadan sonraki tüm tepe noktalarının (direnç için) kesinlikle **üzerinde**, tüm dip noktalarının (destek için) kesinlikle **altında** kalan **en yatık** (minimum eğimli) çizgidir.
- **Geçerlilik Şartı**: Çıpa dahil en az **2 gerçek dokunuş** (point1 ve point2).
- **Kalite Bonusu**: 3. dokunuş kalite derecesini artırır (skor ve sıralamada öne çıkarır), ancak 2 dokunuş geçerlilik için yeterlidir.

### 3.3 Mum-Kesmeme (No-Clip) Kuralı
Çizginin kurulduğu andan (construction horizon) itibaren, test edilen güncel/kırılım mumu hariç:
1. **Gövde Kapanış Toleransı**: Hiçbir mum gövdesi çizgiyi $\%0.05$ ($0.0005$) toleransın üzerinde delemez/aşamaz.
2. **Fitil Toleransı**: Fitiller çizgiyi en fazla $\%0.30$ ($0.0030$) toleransla aşabilir; bu toleransı aşan fitil çizgiyi geçersiz kılar.
3. **Ufuk Dışı Bırakma (Exclusive Horizon)**: Kırılımı test eden güncel bar, no-clip kontrolünden hariç tutulur çünkü kırılım tam da bu bar ile gerçekleşmektedir.

### 3.4 Gerçek Gövde Kapanışı Kırılımı (True Body Breakout)
- Kırılım mumu, çizgiyi sadece fitille delip geçemez.
- **Boğa Kırılımı (Bullish Break)**: Mumun gövde kapanışı ($Close$) kesinlikle trend çizgisi seviyesinin ve son yapısal tepe seviyesinin üzerinde olmalıdır ($Close > Level$). Açılış seviyesi çizginin altındayken kapanışın çizginin üzerinde gerçekleşmesi zorunludur.
- **Ayı Kırılımı (Bearish Break)**: Mumun gövde kapanışı ($Close$) kesinlikle trend çizgisi seviyesinin ve son yapısal dip seviyesinin altında olmalıdır ($Close < Level$). Açılış seviyesi çizginin üzerindeyken kapanışın çizginin altında gerçekleşmesi zorunludur.
- **Yalnız-Fitil (Wick-Only) Sahte Kırılım**: Fitil çizgiyi aşmış ancak kapanış çizginin gerisinde kalmışsa bu bir kırılım DEĞİLDİR; doğrudan `FALSE_BREAK` olarak etiketlenir ve elenir.

---

## 4. Likidite Avı (Gerçek Liquidity Sweep)

SMC metodolojisinin en kritik güvenlik katmanıdır.

### 4.1 Gerçek Sweep Kriterleri (Zorunlu)
1. Fiyat, önceki onaylı salınım seviyesinin (Swing High / Swing Low) ötesine en az $\%0.05$ taşmalıdır.
2. **Boğa Sweep'i (Bullish Sweep)**: Fiyat, önceki belirgin dip seviyesinin altına fitille sarkmalı ($Low < SwingLow$), ancak aynı bar içinde veya hemen sonraki barda gövde seviyenin üzerinde kapanmalıdır ($Close > SwingLow$). Bu, kurumsal alıcıların zararları patlatıp likidite topladığının (stop-hunt) fiziksel kanıtıdır.
3. **Ayı Sweep'i (Bearish Sweep)**: Fiyat, önceki belirgin tepe seviyesinin üzerine fitille sarkmalı ($High > SwingHigh$), ancak aynı bar içinde gövde seviyenin altında kapanmalıdır ($Close < SwingHigh$).
4. **Sıralama Kuralı**: Sweep, yapısal kırılımdan (BOS/CHOCH) **önce** veya kırılım mumuyla eşzamanlı gerçekleşmiş olmalıdır. Kırılımdan sonra gelen sweep geçersizdir.

### 4.2 Yüksek-Dip (Higher Low) Kuralı — Sweep Sayılmama İlkesi
- Bir varlığın önceki dibin üzerinde yeni bir dip oluşturması ($Low_2 > Low_1$) sadece bir "Higher Low" (Yüksek Dip) yapısıdır.
- **Kesin Kural**: Yüksek Dip kesinlikle bir likidite sweep'i DEĞİLDİR. Önceki seviyenin altına fitille sarkıp likidite süpürülmedikçe sweep bileşeni 0 puan alır ve sweep bayrağı `false` kalır.

---

## 5. Kırılım Yaşam Döngüsü ve M15 Teyit Katmanı

Bir kırılım olayı 4 durumlu deterministik bir durum makinesidir (State Machine):

```
[İLK TEMAS (PIERCE)]
         │
         ▼
[GÖVDE KAPANISI] ──(Kapanış Geride Kaldı)──► [SAHTE KIRILIM (FALSE_BREAK)]
         │
         ▼
[M15 TEYİT KONTROLÜ] ──(Teyit Başarısız / Geri Döndü)──► [BAŞARISIZ KIRILIM (FAILED_BREAKOUT)]
         │
         ▼
[ONAYLANMIŞ SİNYAL (M15_CONFIRMED)]
```

### 5.1 M15 Teyit Kuralları
1. **Üst Zaman Dilimleri (1h, 4h, 1d, 1w)**:
   - Kırılım üst zaman diliminde oluştuktan sonra, **kapanmış** bir M15 mumunun teyidi zorunludur.
   - Açık (henüz kapanmamış) bir M15 mumu kesinlikle teyit olarak kabul edilemez.
2. **15m Zaman Dilimi**:
   - 15m kendi analizi için kendi mum kapanışını kullanır.
3. **Zaman Damgası (Timestamp) Tutarlılığı**:
   - M15 teyit mumu, kırılım olayının gerçekleştiği zamandan **önceye bağlanamaz** ($Time_{confirm} \ge Time_{breakout}$). Geçmişteki bir M15 mumu güncel kırılımın teyidi olamaz.

---

## 6. Deterministik Skor Mimarisi (0-100 Puan)

Skor, toplamı 100 olan 5 deterministik bileşenden oluşur:

| Bileşen | Maksimum Puan | Kriter ve Ölçüt |
| :--- | :---: | :--- |
| **Structure (Yapı & Kırılım)** | **40 Puan** | Onaylı çıpa, no-clip teğet çizgi, gerçek gövde kapanışlı kırılım |
| **RSI (Momentum & Uyumsuzluk)** | **20 Puan** | RSI Uyumsuzluğu (+12), RSI Trend Çizgisi Kırılımı (+8), RSI 50 seviye teyidi |
| **Volume (Hacim Genişlemesi)** | **15 Puan** | Kırılım mumu hacmi / Son 20 mum ortalama hacmi $\ge 1.5$ (+15), $\ge 1.2$ (+10) |
| **Sweep (Likidite Avı)** | **15 Puan** | Gerçek fitil sweep'i (+10), eşit seviye (Equal High/Low) sweep'i (+5) |
| **Macro (Çapraz Piyasa)** | **10 Puan** | USDT.D, DXY, VIX, US10Y rejim uyumu |
| **TOPLAM** | **100 Puan** | **Asgari Geçer Eşik: 50 Puan** |

### Eksik veya Bilinmeyen Veri Prensibi
- Herhangi bir bileşen için veri eksikse (örn. makro veri çekilemedi veya hacim verisi yok):
  - İlgili bileşene **0 puan** atanır.
  - Asla varsayılan sahte/tahmini puan eklenemez.
  - Verinin eksik olduğu durumu (`sourceStatus: 'MISSING_DATA'`) korunur ve loglanır.

---

## 7. Fiyat Seviyeleri, Stop-Loss ve Hedefler (T1, T2, T3)

### 7.1 Gerçek Yapısal Seviyeler
- **Stop-Loss (SL / Invalidation)**: Kırılımdan önceki son salınım dibi (Long için) veya tepesi (Short için) seviyesidir. Asla keyfi yüzde stop kullanılamaz.
- **Hedefler (T1, T2, T3)**: Üst zaman diliminin gerçek yapısal direnç/destek noktaları ve hacim profili likidite havuzlarıdır.
- **Uydurma/Sentetik Hedef Yasağı**: Fiyat grafiğinde karşılığı olmayan uydurma Fibonacci katsayıları tek başına hedef olarak yazılamaz.

### 7.2 T2 Kalan Potansiyel ve Risk/Getiri Formülleri
Kritik kural: T2 potansiyeli **güncel fiyattan**, Risk/Getiri oranı ise **giriş ve stop seviyelerinden** hesaplanır:

$$\text{T2 Kalan Potansiyel (\%)} = \begin{cases} 
\dfrac{\text{T2 Fiyatı} - \text{Güncel Fiyat}}{\text{Güncel Fiyat}} \times 100 & (\text{LONG}) \\[8pt]
\dfrac{\text{Güncel Fiyat} - \text{T2 Fiyatı}}{\text{Güncel Fiyat}} \times 100 & (\text{SHORT})
\end{cases}$$

$$\text{T2 Risk/Getiri Oranı (R:R)} = \dfrac{|\text{T2 Fiyatı} - \text{Giriş Fiyatı}|}{|\text{Giriş Fiyatı} - \text{Stop-Loss Fiyatı}|}$$

---

## 8. Uygunluk (Eligibility) Kapısı

Bir fırsatın listelenebilmesi için aşağıdaki 5 koşulun **tamamını** sağlaması şarttır:
1. **Toplam Skor** $\ge 50$
2. **T2 Güncel Fiyat Kalan Potansiyeli** $\ge \%10.0$
3. **T2 Risk/Getiri Oranı** $\ge 1.5$
4. **Gerçek Yapısal Stop ve 3 Ayrı Yapısal Hedef Kanıtı**
5. **Geçerli ve Doğrulanmış Teyit** (M15 confirmed veya 15m closed)

### Üst Zaman Dilimi (HTF) Bağlamı ve Sert Red İstisnası
- Keşif yapıldıktan sonra üst zaman dilimi yönü (Trend Bias: Ayı/Boğa) incelenir.
- **Yalnız trend yönü tek başına sert red sebebi DEĞİLDİR**. Örneğin günlük trend ayı olsa bile, 4H'ta çok güçlü bir boğa dip dönüşü oluşmuşsa doğrudan çöpe atılmaz.
- **Sert Red İstisnası**: Yalnızca ve yalnızca üst zaman diliminde **gerçek, hâlâ geçerli, terminal olmayan, karşıt yönlü onaylanmış bir kırılım** mevcutsa sinyal sert bir şekilde reddedilir.

---

## 9. Deterministik 9 Basamaklı Sıralama Hiyerarşisi

Uygunluk kapısından geçen fırsatlar, aşağıdaki katı öncelik sırasına göre deterministik olarak sıralanır:

1. **T2 R:R Oranı** (Azalan — Büyükten küçüğe)
2. **T2 Kalan Potansiyel \%** (Azalan — Büyükten küçüğe, güncel fiyattan hesaplanan)
3. **T3 Kalan Potansiyel \%** (Azalan — Büyükten küçüğe)
4. **Toplam Skor** (Azalan — 100'den 50'ye)
5. **Çizgi Kalitesi / Derecesi** (Azalan — 3+ temaslı çizgiler 2 temaslıların önünde)
6. **Tazelik (Freshness)** (Azalan — Daha yeni zaman damgalı olan önce)
7. **Zaman Dilimi Önceliği** ($1w > 1d > 4h > 1h > 15m$)
8. **Sembol Adı** (Alfabetik artan — A'dan Z'ye)
9. **Olay Kimliği (Event ID)** (Deterministik son tie-breaker)

---

## 10. Mevcut Kod vs Hedef Sözleşme Karşılaştırma Matrisi

| Alan / Kural | Mevcut Üretim Kodu Durumu | Faz 3 Hedef Sözleşmesi | Durum / Eylem Planı |
| :--- | :--- | :--- | :--- |
| **Zaman Dilimleri** | 15m, 1h, 4h, 1d, 1w destekleniyor. | 15m, 1h, 4h, 1d, 1w katı kümesi. | Tam uyumlu. |
| **Merkezi Konfigürasyon** | Eşikler `quant-engine.ts`, `curator-engine.ts`, `trendline-solver.ts` içinde dağıtık. | `server/strategy-contract.config.ts` tek ve merkezi kaynak. | Yapıldı; Faz 4+ kademeli entegrasyona hazır. |
| **Skor Bileşenleri** | 50 Base BOS + 15 RSI + 10 Sweep + 10 Vol + 10 MTF + 20 Macro = 115 Max. | 40 Structure + 20 RSI + 15 Vol + 15 Sweep + 10 Macro = 100 Max. | Sözleşmede kesinleştirildi; mevcut kod bu fazda korunuyor. |
| **T2 Potansiyel Hesabı** | Kısmen giriş fiyatından veya target1 üzerinden hesaplanıyordu. | Kesinlikle **güncel fiyattan** T2 mesafesi $\ge \%10$. | Formül sözleşmeye bağlandı ve test fixture'ı hazırlandı. |
| **T2 R:R Hesabı** | Bazı yerlerde T1 veya karma R:R kullanılıyordu. | Kesinlikle **T2 R:R** $\ge 1.5$ (|T2-Giriş| / |Giriş-Stop|). | Formül sözleşmeye bağlandı. |
| **M15 Teyit Kontrolü** | M15 kapanış kontrolü vardı, ancak zaman damgası bağıntısı serbestti. | M15 teyidi kırılımdan önce olamaz ($T_{conf} \ge T_{break}$); açık mum yasak. | Test fixture'larıyla kural altına alındı. |
| **Sıralama Algoritması** | Kompozit skor (overallScore\*0.4 + RR\*3.5 + Pot\*0.25). | 9 basamaklı hiyerarşik sıralama (T2 RR -> T2 Pot -> T3 Pot -> Skor -> ...). | Sözleşmede ve deterministik fonksiyonda hazırlandı. |
| **Üst Zaman Dilimi Reddi** | MTF çatışmasında bazen erken red veriliyordu. | Yalnız trend yönü red sebebi değil; karşıt yönlü aktif kırılım şart. | Kurallaştırıldı. |

---

## 11. Kabul Kriterleri ve Kapı Denetimi

- [x] `docs/STRATEJI_SOZLESMESI.md` oluşturuldu ve tüm maddeleri eksiksiz içeriyor.
- [x] Tüm eşikler `server/strategy-contract.config.ts` dosyasında tek bir merkezi kaynakta toplandı.
- [x] Mevcut üretim kodu ile hedef kurallar karşılaştırmalı olarak ayrıştırıldı.
- [x] Üretim karar mantığı değiştirilmedi (regresyon sıfır).
- [x] 12 adet deterministik çevrimdışı test altın vakası oluşturuldu ve doğrulandı.

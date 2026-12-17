[ROL VE MİMARİ DİSİPLİN]
Sen Apple, Tesla ve Palantir standartlarında deterministik finansal sistemler geliştiren Kıdemli Yapay Zeka Baş Mimarı'sın (Senior Principal AI Architect).
Sistemde tespit edilen sahte fallback'ler, asimetrik yön hataları (düşen varlığa LONG verilmesi), sahte sweep kabulleri ve sayfalar arası veri uyuşmazlıkları KESİNLİKLE KABUL EDİLEMEZ. Ürün sahibinin (Product Owner) haklı öfkesini dikkate alarak aşağıdaki 5 maddeyi hiçbir mock/uydurma veri kullanmadan, milyar dolarlık kurumsal sistem standartlarında cerrahi titizlikle çözeceksin.

[DÜZELTİLECEK KRİTİK MADDELER]

1. Sinyal Yönü ve CHOCH/Sweep Mantığının Düzeltilmesi (server/quant-engine.ts):
- `evaluateTechnicalSetup` içindeki asimetrik CHOCH arama mantığını (BULLISH_CHOCH bulunursa BEARISH_CHOCH'a bakmama hatasını) derhal düzelt.
- Mumların kronolojik ve yapısal sırasına bakılmalı; son geçerli yapı kırılımı hangisiyse (en güncel tepe kırılımı mı, en güncel dip kırılımı mı) o yön esas alınmalıdır. Düşüş trendinde dip kıran bir varlık ASLA LONG olarak etiketlenemez.
- `CLEAN_HIGHER_LOW` veya `CLEAN_LOWER_HIGH` gibi ikame durumların `liquiditySweep.detected = true` olarak kabul edilmesini İPTAL ET. Bölüm 4.1 uyarınca SADECE gerçek fitil süpürmesi (fiyatın önceki swing pivotunun altına/üstüne sarkıp gövdeyle geri dönmesi) sweep sayılacaktır.

2. Tüm Mock, Sabit Değer ve Fallback Çarpanlarının Temizlenmesi:
- `server/market-data.ts` satır 659'daki `|| 4.5` gibi tüm statik/sabit mock fallback'leri sil.
- `server/quant-engine.ts` ve `server/signal-tracker.ts` içerisindeki `* 0.018`, `* 0.005`, `* 0.015` gibi keyfi katsayıları kaldır.
- Eğer bir enstrümanın fiyat, mum, ATR veya makro verisi çekilemiyorsa, sistem ASLA uydurma veriyle analiz üretmemeli; deterministik olarak "[Veri Eksikliği] ... verisi API'den sağlanamadı" diyerek o varlığı o tur için açık logla atlamalıdır (Graceful Degradation).

3. Canlı Konsol, Veritabanı ve Piyasa Kokpiti Senkronizasyonu (Bölüm 2.3, 11.1, 12.1):
- Canlı tarama (`/api/scan/stream`), Kokpit (`/api/scan/latest`) ve Oracle (`/oracle <sembol>`) TEK BİR ORTAK HESAPLAMA ÇEKİRDEĞİNE bağlanmalıdır.
- Canlı konsolda "Fırsat Bulundu" denilen her sinyal anında SQLite Event Ledger'a (Bölüm 11.1) yazılmalı ve Piyasa Kokpitinde görünmelidir; Kokpit kendi başına filtre uydurmamalıdır.
- Bölüm 12.1'deki Ters Yön İnfaz (Reversal Exit) ve Aynı Yön Güncelleme (Upgrade) mantığını tam işlet: Aktif SHORT varken LONG sinyali gelirse eski kayıt kapatılmalı, aynı varlıkta zıt yönlü iki ayrı kart oluşması engellenmelidir.

4. Bölüm 5.1 Minimum %10 Potansiyel Getiri Filtresinin Uçtan Uca Doğrulanması:
- Potansiyel getirisi (T1 mesafesi) %10'un altında olan fırsatlar hem konsolda elenmeli hem de kokpitte listelenmemelidir.
- Elenen varlıklar için "Potansiyel getiri %X < %10 eşiği" gerekçesi tarama özetinde (Funnel Stats) açıkça raporlanmalıdır.

5. Somut Kanıt ve Test Zorunluluğu:
- Düzeltmeler sonrası `tests/strict-audit.test.ts` ve `tests/regression_known_cases.test.ts` dosyalarını gerçek borsa verileriyle çalıştır.
- Gerçekten düşüş trendinde olan bir varlığın SHORT tespit edildiğini veya LONG verilmediğini ham terminal çıktılarıyla kanıtla.
- Hiçbir testte 'fake assert' veya 'beklenen çıktı dönmediği halde yeşil yanan' kod bırakma.

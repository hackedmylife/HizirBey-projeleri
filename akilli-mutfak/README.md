# Hızır Bey Akıllı Mutfak v0.5.6

## Kurulum
- `Hizir-Bey-Akilli-Mutfak-v0.5.6.html` Chrome/Edge ile açılabilir. Temel tarif, plan, stok ve alışveriş işlemleri çevrim dışıdır. Eski sürümde Profil > Yedek indir, yenide geri yükle. Tarayıcı ve dosya yolu değiştiğinde otomatik aktarım olmayabilir.
- PWA: HTTPS ile `index.html` ve bağlı web varlıklarını yayınla; `BASLAT.bat` Windows'ta Node.js 20+ ile uygulamayı açar. Özel sunucu ve Android kaynaklarını açık statik sunucuya koyma.
- 652 tarif ve 384 gıda. Türk, Akdeniz ve dünya seçkilerine toplam 548 tarif eklendi. Hazırlama adımları ev mutfağına uyarlandı. Besin kayıtları eksik olan tarifler kısmi toplam gösterir. Tarifler fiziksel olarak pişirilip test edilmedi. Çocuklar, gebelik veya tıbbi diyetler için otomatik hedef kullanılmaz.

## USDA
Veri & eşitleme > temel gıdayı seç > FDC ID ve https://fdc.nal.usda.gov/api-key-signup/ adresinden API anahtarı gir. Alternatif olarak USDA `/fdc/v1/food/{fdcId}` yanıtını JSON dosyası halinde yükle. API anahtarı saklanmaz. Foundation, SR Legacy ve Survey kayıtlarından altı gerekli besin değeri (100 g başına kcal, protein, karbonhidrat, yağ, lif, mg sodyum) ve birimleri kontrol edilir. Eksik değer sıfır sayılmaz. Aynı gıdayı, yağ oranını, çiğ/pişmiş durumunu kullanıcı doğrular. Eşleştirme planı temizler, yeni plan hesapları kaydedilen referansla yapılır. JSON aktarımlarının gerçekten USDA'dan geldiği otomatik doğrulanmaz. TürkKomp için ticari izin ve veri kaynağı ayrıca gerekir.

## Fiyat aktarımı
https://marketfiyati.org.tr/ resmi kullanıcı sitesi; yetkili otomatik API erişimi doğrulanmadı. Bu sürüm canlı fiyat çekmiyor. JSON dizisi olarak gerçek kaynağından doğrulanmış satırları aktar. Alanlar `store` (uygulamadaki market adı), `food` (data.js içindeki gıda kodu), `grams` (paket g), `price` (paket TL), `date` (YYYY-MM-DD), `area` (ilçe/şube kapsamı), `source` (HTTPS kaynak bağlantısı). Örnek biçim: `[{"store":"BİM","food":"rice","grams":1000,"price":100,"date":"2026-01-01","area":"Örnek bölge","source":"https://example.test"}]` — yalnızca şema örneği, gerçek fiyat değildir ve uygulamaya yüklenmemiştir. Aynı bölge ve eşdeğer ürün/paket seçilmeli. 14 günden eski fiyatlar karşılaştırılmaz; eksik fiyatlar toplamın kesin olduğu izlenimini vermez. Kullanıcı kaynak doğrulamasından sorumludur. Bölge bazlı karşılaştırma, tek tek mağaza şubesinde ürünün bulunurluğunu garanti etmez. Her ayrı şube için farklı area kullan; farklı marketlerin yakın şubelerini aynı karşılaştırma alanı olarak tanımlamak kullanıcı kararıdır.

## Yapay zekâ
Anahtarlar sekme belleğindedir, yedeklenmez. Aktif model kimliklerini sağlayıcı panelinden gir. Metin yedek sağlayıcıları yalnız açık onayla eklenir; 429/5xx durumunda sırayla denenir. Fotoğraf gönderimi otomatik olarak başka sağlayıcıya yapılmaz. Gemini stok taslağı sadece gıda kodlarını kabul eder. Miktar ve tarih kullanıcıdan, seçilen satırlar kullanıcı onayından gelir. Fotoğraf analizi yanlış olabilir. Tabak analizi tahmini metin önerisidir. Market & bütçe bölümünde fiş fotoğrafı onaylanabilir harcama taslağına dönüştürülür; onaylanmış toplam harcama olarak kaydedilir. Canlı sağlayıcı bağlantısı/kota, kamera ve CORS test edilmemiştir.

## Android (iOS kapsam dışı)
`android/` Gradle projesi: minSdk 26 (Android 8), target/compile 35, Java 17, AGP 8.7.3, Gradle 8.9, AndroidX WebKit. Android Studio'da android klasörünü aç, SDK Platform 35 yükle, Gradle 8.9 kullan; Build > Build APK(s). Komut: `gradle -p android assembleDebug`. APK beklenen yol `android/app/build/outputs/apk/debug/app-debug.apk`. Alternatif: bütün proje kökünü kendi GitHub depona yükle, Actions > Android debug APK > Run workflow, başarılı olursa artifact indir. Workflow bu ortamda çalıştırılmadı. v0.5.6 debug APK derlendi. Fiziksel telefon doğrulaması ayrı yapılır. WebViewAssetLoader HTTPS kökenli yerel varlıklar, dosya erişimi kapalı, karışık içerik kapalı, dış HTTPS bağlantıları tarayıcıya gider. Fotoğraf/dosya seçici, cihazda barkod okuma ve Türkçe seslendirme var; Android JSON yedeği için kökene kısıtlanmış WebMessageListener ve ACTION_CREATE_DOCUMENT eklendi. Doğrudan kamera yakalama, yedek dosya dışa aktarımı ve sesli anlatım Android cihazında doğrulanmadı. WebView güncel olmalı. Debug APK üretim mağaza imzası değildir.

## Özel aile sunucusu
`server/server.cjs`, Node 20+ ile tek aile için bir örnek sunucu; kurulum yapılmış değildir. Yalnız loopback dinler, TLS reverse proxy (HTTPS) ve erişim kontrolü şarttır. `HIZIR_TOKEN` en az 32 karakter rastgele gizli anahtar (örn. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), `HIZIR_STATE` özel dosya yolu, `HIZIR_ORIGINS` virgülle ayrılmış izinli HTTPS kökenleri (Android varsayılanı https://appassets.androidplatform.net), `PORT` varsayılan 8787. Node sürecini `node server/server.cjs` ile başlat. Sunucu JSON dosyasını web kökünün dışında tut. TLS proxy üzerinden sadece `/api/sync` ve `/api/ai` uçlarını yayınla, loglarda Authorization saklama. Rate limit tek proxy IP'ye göre kaba sınırlamadır; üretim için ayrıca proxy limitleri, yedekleme, kullanıcı kimliği ve yetkilendirme gerekir. Tek aile, tek sunucu süreci içindir. Sunucu anahtarı aile üyelerine yetki verir; güçlü ve farklı şifreleme parolası kullan. PBKDF2 (600000 SHA-256) + AES-GCM, rastgele salt/IV ile istemcide şifrelenir. Sunucu şifreli blob ve revizyon tutar. Önce Sunucudan al (boş sunucuda rev=0), sonra gönder. Çakışmada 409; otomatik birleşim yok, geri yükleme mevcut veriyi değiştirir. v0.4 ile açık izinli oturum içi 30 saniyelik otomatik eşitleme eklendi. İki taraf da değiştiğinde durur; sunucuya ilk bağlanırken farklı yedeği yüklemek için ayrıca onay istenir. Parola ve erişim anahtarı yalnız oturum belleğindedir. Uygulama kapalıyken eşitleme yapılmaz. Parolayı unutursan veri geri getirilemez. Aile üyeleri kişisel verilerini paylaşmaya razı olmalı. Tarayıcıda file:// veya izin verilmeyen origin üzerinden CORS engellenebilir; HTTPS PWA veya Android kullan. Canlı HTTPS ve iki fiziksel cihaz testi yapılmadı.

## Sunucu üzerinden AI
İsteğe bağlı sunucu ortam değişkenleri GEMINI_API_KEY/GEMINI_MODEL, GROQ_API_KEY/GROQ_MODEL, OPENROUTER_API_KEY/OPENROUTER_MODEL, AI_ORDER. Anahtarlar cihazlara verilmez, sabit sağlayıcı URL'leri ve metin isteği kullanılır. Yapılandırılan servislerde ücret oluşabilir. /api/ai açık yetkiyle çalışır; görsel desteklemez. Sağlayıcı geçişi kota/sunucu hatasıyla sınırlıdır. Halka açık çok kullanıcılı üretim altyapısı değildir.

## Test ve kaynaklar
Sepet doğrulamaları için [v0.5.2 test kaydına](TEST-V52.md) bak. `TEST-SONUCLARI.txt` v0.4.0 devir kaydıdır.
`node --test tests-v5.cjs` yeni plan bütçesi, aile kontrolü, Google ve Microsoft kimliği ve market taslağı için yerel testleri çalıştırır.
`node tests.cjs`, `node tests-integration.cjs`, `node tests-crypto.cjs`, `node server/test.cjs`, `python browser_v04.py` (Playwright/Chromium). Tarayıcı testleri izole HTML ve taklit storage/fetch ile çalışır. API, USDA eşleştirmeleri ve fiyat test verileri gerçek değildir. Sunucu testi loopback HTTP üzerinden, gerçek TLS kurulumu değil. `python build-single.py` tek dosyalık HTML üretir.
- https://fdc.nal.usda.gov/api-guide/
- https://tubitak.gov.tr/tr/haber/zincir-market-fiyatlarina-aninda-erisimin-onu-acildi
- https://developer.android.com/develop/ui/views/layout/webapps/load-local-content
- https://ai.google.dev/api/generate-content
- https://console.groq.com/docs/openai
- https://openrouter.ai/docs/api/reference/overview
- https://world.openfoodfacts.org/

## v0.4.0 — devir geçmişi
- 96 tarif (yemekler fiziksel olarak pişirilip test edilmedi), 41 gıda referansı. Öğünü başka güne taşıma veya aynı öğünle yer değiştirme; pişirilmiş öğün korunur.
- `usda-import.py`: USDA'nın [SR Legacy CSV ZIP](https://fdc.nal.usda.gov/download-datasets/) dosyasını indirip `python usda-import.py DOSYA.zip --out usda-adaylar.json` komutunu çalıştır. İngilizce adları tam eşleşen kayıtlar çıkarılır; eşleşmeyenler `.unmatched.json` dosyasına gider. `--mapping` seçeneği ile `{ "egg": 123 }` biçiminde **gerçek ve kontrol edilmiş** FDC kimlikleri belirtilebilir (123 sadece biçim örneği). Aday dosyayı Veri & eşitleme > Toplu USDA eşleştirme alanında aç ve kayıtları tek tek doğrula. Gerçek veri dosyası bu ortamda indirilemedi; eşleştirilmiş kayıtlar pakete eklenmedi. Bu araç sentetik CSV ile test edildi.
- Market fiyatı girişinde bölge ve kaynak URL, aynı paket için en yeni fiyat ve bölgeler arasında kayıtların korunması. Otomatik canlı fiyat için yetkili API veya veri aktarım anlaşması hâlâ gerekli.
- Fiş analizi Gemini ile: alanları kullanıcı kontrol eder, kaydetmeden önce onaylar. Aynı mağaza/tarih/tutar tekrarını engeller; gerçekten iki aynı tutarlı alışveriş varsa manuel harcama girişi kullan.
- Otomatik eşitleme kararları test edildi, canlı iki cihaz ve HTTPS sunucu testi yapılmadı.
- Windows için `ANDROID-DERLE.bat`: Java 17, Gradle 8.9, Android SDK 35 önceden kuruluysa debug APK oluşturmayı dener. Başarısızsa hata ile durur. Bu BAT ve Android derlemesi bu Linux ortamında doğrulanamadı. GitHub Actions alternatifi mevcuttur.
- Testler: `node tests-release.cjs`, `python browser_release.py`, önceki testler. Tarayıcı normal navigasyonu ortam politikası nedeniyle engellendi; izole DOM ve taklit depolama kullanıldı.
- Kaynak: https://developer.android.com/reference/androidx/webkit/WebViewCompat

## v0.5 sürüm geçmişi

- Profil & ayarlar bölümünde Açık, Koyu ve Sistem renk modları seçilebilir.
- v4 tariflerinin kimlikleri korunarak sekiz tarif eklendi.
- Plan kontrolü kayıtlı dönem harcamasını kalan sepet tahminine ekler. Aile hedeflerini kişi bazında değerlendirir.
- İşaretli alışveriş kalemleri, miktar ve tarih onaylandıktan sonra stoğa aktarılabilir.
- Google ve kişisel Microsoft hesabı girişi için [bağlantı kurulumuna](BAGLANTILAR.md) bak.
- Getir, Yemeksepeti, Migros Hemen ve FİLE için fiyat, stok ve taslak sepet akışı yetkili bağlantı gerektirir. Uygulama market sayfasını açabilir ve eksik ürünleri kopyalayabilir.

- v0.5.1’de eşitleme iptali ve tarihi geçmiş stok hesabı düzeltildi. Karma paket, teslimat ücreti, minimum sepet ve hesap bazında yerel mutfak eklendi.

- v0.5.2’de **Alışveriş → Alışveriş sepetim** bölümü, kayıtlı fiyat kaynakları ve onaylı kısmi stok aktarımı eklendi.

- v0.5.3’te GitHub üzerinden [ADB güncelleme kanalı](deploy/README.md) eklendi.

- v0.5.4’te Hesap ekranına doğrudan Gmail ve Outlook düğmeleri eklendi. Canlı giriş için [sağlayıcı kurulumuna](BAGLANTILAR.md) bak.

- v0.5.5’te Android uygulaması yayınlanan HTTPS hesap sunucusuna bağlanır. Hesap ekranı sunucuda etkinleştirilmemiş sağlayıcıyı belirtir.

## v0.5.6 tarif ve hesap bağlantıları

- Tarif ve malzeme fotoğraflarının kaynakları kart ayrıntılarında gösterilir. Lisanslı fotoğrafı eşleşmeyen veya yüklenemeyen kayıtlarda örnek görsel kullanılır. Örnek görsel panoları ImageGen ile hazırlandı.
- Google Drive eşitlemesi Google Cloud projesinde Drive API ve `HIZIR_DRIVE_ENABLED=1` gerektirir. Google girişi `drive.appdata` izni ister. İlk kullanımda uzak ve yerel kopya farklıysa uygulama hangi kopyanın kullanılacağını sorar.
- Akıllı Asistan yerel katalog önerileri sunar. Canlı yanıt için sunucu ortamında `GEMINI_API_KEY/GEMINI_MODEL`, `GROQ_API_KEY/GROQ_MODEL` veya `OPENROUTER_API_KEY/OPENROUTER_MODEL` ayarlanır.
- YouTube araması tüm tariflerde bulunur. Otomatik video önerileri için sunucuda YouTube Data API erişimi olan `HIZIR_YOUTUBE_KEY` tanımlanır.

[GoTürkiye gastronomi rotaları](https://goturkiye.com/gastronomy) · [Visit Greece yerel mutfakları](https://www.visitgreece.gr/experiences/gastronomy/traditional-cuisine/local-flavours-of-the-greek-cuisine/) · [USDA FoodData Central](https://fdc.nal.usda.gov/download-datasets/) · [FoodSafety.gov pişirme sıcaklıkları](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures)

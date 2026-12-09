# v0.5.0 doğrulaması

## Geçen kontroller

- 57 regresyon kontrolü. Plan motoru, içe aktarma ve şifreleme, yerel aile sunucusu, örnek USDA CSV dosyası ve Chrome’daki önceki ekran akışları.
- `node --test tests-v5.cjs`. İmzalı örnek Google ve Microsoft kimlik yanıtları, nonce ve tarayıcı eşleştirmesi, Android oturum aktarımı, fiyat ve stok sorgusu, hesaplar arası erişim denetimi ve yinelenen sepet isteği. Dönem harcaması ve kişi bazında plan hedefleri ayrı test edildi.
- `python browser_v5.py`. Açık, koyu ve sistem modları, kalıcı tercih, örnek market teklifi ve sepeti, 393 pikselde çevrimdışı açılış. Örnek market fiyatları ve teslimat bölgesi test için üretildi.
- `gradle -p android assembleDebug lintDebug` ve APK imza kontrolü. Paket `com.hizir.mutfak`, sürüm `0.5.0`, minimum SDK 26, hedef SDK 35.

Playwright testlerinde tarayıcı paketini kullan veya `HIZIR_CHROMIUM` değişkeniyle kurulu Chrome/Chromium yolunu belirt.

## Sahada doğrulanacaklar

- Google ve Microsoft uygulama kayıtları, halka açık HTTPS adresi ve gerçek kullanıcı oturumları.
- Dört marketin yetkili tüketici kataloğu, stok ve taslak sepet bağlantıları.
- Fiziksel Android telefonda kurulum, kamera, barkod, fiş, seslendirme, yedek dışa aktarma ve tarayıcıdan uygulamaya oturum dönüşü.
- Canlı Gemini, Groq ve OpenRouter, HTTPS üzerinden iki cihazla aile eşitlemesi.
- 41 besin referansının resmî USDA veri dosyasıyla eşleştirilmesi. CSV ve API adresleri yerel derleme ortamından DNS üzerinden çözümlenemedi. CSV aracı sentetik veriyle çalıştı.

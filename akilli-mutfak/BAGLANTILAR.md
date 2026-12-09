# Hızır Bey v0.5.5 bağlantı kurulumu

## Web ve Android

Yayınlanan web ve Android sürümü aynı hesap sunucusunu kullanır. Gmail girişinin web oturumu doğrulandı. Outlook için Microsoft Entra uygulama kaydı ve sunucu değişkenleri gerekiyor. [Hızır Bey web uygulaması](https://hizir-bey-akilli-mutfak.onrender.com/)

`node server/web.cjs` uygulamayı varsayılan olarak http://localhost:8000 adresinde açar. Android ve internet üzerinden giriş için bu servisi tek bir HTTPS kökeninde, TLS sonlandıran bir ters vekil arkasında yayınla. `HIZIR_PUBLIC_ORIGIN` değişkenine tarayıcı ve telefonun ulaşabildiği adresi yaz. Örneğin `https://mutfak.example`. `HIZIR_WEB_PORT` Node sürecinin yerel portunu belirler ve varsayılanı `8000` olur. Hesap ve market arabirimi aynı kökende çalışır. Android sürümünü derlemeden önce connected.js dosyasındaki embeddedAndroidAccountOrigin değerine aynı HTTPS adresini yaz. Hesap ekranında sunucu adresi alanı yoktur. Gmail ve Outlook düğmeleri sağlayıcının girişini sistem tarayıcısında açar.

Web sunucusu uygulama varlıklarını ve hesap/market uçlarını sunar. Aile eşitlemesi mevcut `server/server.cjs` servisiyle ayrı çalışır. Çevrimdışı tek HTML dosyası, internetsiz çalışan mutfak işlevleri için kullanılabilir.

## Google ve Outlook

- Google Cloud’da **Web application** türünde OAuth istemcisi oluştur. İzin verilen yönlendirme adresi `https://mutfak.example/auth/callback/google`. Sunucuda `HIZIR_GOOGLE_CLIENT_ID` ve `HIZIR_GOOGLE_CLIENT_SECRET` değişkenlerini tanımla. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- Microsoft Entra’da kişisel Microsoft hesaplarına izin veren uygulama kaydı ve **Web** platformu oluştur. Yönlendirme adresi `https://mutfak.example/auth/callback/microsoft`. `HIZIR_MICROSOFT_CLIENT_ID` ve `HIZIR_MICROSOFT_CLIENT_SECRET` değişkenlerini tanımla. [Microsoft OpenID Connect](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)
- Oturum açma ad, e-posta ve kimlik kapsamını kullanır. Android girişi sistem tarayıcısında tamamlanır ve oturum tek kullanımlık bir istekle uygulamaya alınır. Web oturumları HttpOnly çerez kullanır. Sunucu yeniden başlayınca bellek içi oturumlar kapanır.
- Mutfak verileri cihazda misafir, Google hesabı ve Microsoft hesabı için ayrı saklanır. Önceki sürümlerden gelen veriler Misafir mutfağında açılır. Bunları bir hesaba taşımak için misafirken **Yedek indir**, hesaba girdikten sonra **Yedekten geri yükle**. Oturumu doğrulayamayan çevrimdışı yeni açılışlar Misafir mutfağını gösterir.
- İstemci sırlarını sunucunun ortamında tut. Ters vekil erişim günlüklerinde OAuth dönüşünün sorgu parametrelerini ve Authorization üstbilgilerini kaydetme.

## Market fiyatı, stok ve sepet

Her marka için tüketici ürün kataloğu, teslimat bölgesi, stok ve taslak sepet akışına uygun yetkili erişim gerekir. Google veya Microsoft oturumu Hızır Bey’de kimlik doğrular. Marketin kendi kullanıcı yetkisi ve ödeme adımları market kanalında yürütülür. Yetkili bağlantı yoksa **Listeyi kopyala ve marketi aç** düğmesini kullan. Telefon panoya erişimi engellerse ekran bir kopyalama alanı ve market bağlantısı gösterir. [Yemeksepeti Partner API](https://developer.yemeksepeti.com/en/documentation/api-partner-api-overview)

Yetkili sağlayıcıyı aşağıdaki uygulama arayüzüne bağlayan bir HTTPS servis hazır olduğunda, `HIZIR_RETAIL_CONFIG` değişkenine özel JSON dosyasının yolunu ver. Örnek alan adları kurulum şablonudur.

```json
{
  "getir": {
    "quoteUrl": "https://gateway.example/quote",
    "cartUrl": "https://gateway.example/draft-cart",
    "tokenEnv": "HIZIR_GETIR_GATEWAY_TOKEN"
  }
}
```

Bağlantı anahtarını `tokenEnv` ile gösterilen ortam değişkeninde tanımla. Marka kodları `getir`, `yemeksepeti`, `migros` ve `file`. Yalnız fiyat ve stok yetkisi varsa `cartUrl` alanını boş bırak.

- **Teklif**. HTTPS POST gövdesi `{store, area, items: [{food, grams}]}`. Yanıt `{currency: "TRY", quotedAt, items: [{food, sku, name, packageGrams, priceKurus, stock}]}`. Zaman damgası ISO 8601 biçimindedir. `food`, `data.js` gıda kodudur. `stock` için `available`, `unavailable` veya `unknown` kullan. `available` seçilen teslimat bölgesinde tüm istenen miktarın karşılandığını belirtir. Uygulama gram ihtiyacını paket sayısına yuvarlar; eşleşmeyen ürün ayrı gösterilir.
- **Taslak sepet**. HTTPS POST gövdesi `{store, area, currency, idempotencyKey, items: [{sku, count, priceKurus}]}`. Sağlayıcı güncel stok ve fiyatı tekrar kontrol eder. Değişiklik varsa HTTP 409 döndürür. Başarı yanıtı `{url}` biçimindedir ve marketin HTTPS sepet adresine yönlendirir. Aynı `idempotencyKey` ile gelen tekrar istekleri aynı taslağı döndürmelidir. Ödeme ve sipariş onayı kullanıcı tarafından markette yapılır.
- Teklifler üç dakika geçerlidir ve Hızır Bey oturumuna bağlıdır. Taslak sepet açmak yerel stoğu değiştirmez. Alım tamamlandığında **Alışveriş → Alışverişi stoğa aktar** üzerinden miktarı onayla.

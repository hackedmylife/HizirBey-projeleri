# Android güncelleme kanalı

Hızır Bey’in güncelleme bilgisi GitHub’daki `akilli-mutfak/update.json` dosyasındadır. Windows görevi bu dosyayı beş dakikada bir kontrol eder. Kayıtlı telefon bu bilgisayara yetkili ADB bağlantısıyla ulaşıyorsa güncel APK’yı mevcut uygulamanın üstüne kurar.

Kurulumdan önce güncelleme aracı SHA-256, imza sertifikası, paket adı ve sürüm kodunu doğrular. İndirme veya doğrulama başarısız olursa telefon mevcut sürümü kullanmaya devam eder. Uygulama verileri yerinde kalır.

## Yeni sürüm yayınlama

1. Android sürüm adını ve sürüm kodunu yükselt. Tek HTML dosyasını yeniden üret, testleri çalıştır ve APK’yı mevcut yerel Android imzasıyla derle.
2. APK’yı `paketler/Hizir-Bey-Akilli-Mutfak-v<SÜRÜM>-debug.apk` yoluna koy. Kaynağı ve sürüm notlarını `akilli-mutfak/` altında güncelle.
3. `update.json` içindeki `versionName`, `versionCode`, `apk` ve `sha256` alanlarını doğrulanmış APK ile eşleştir. İmza sertifikası sabit kalır. Kaynağı, APK’yı ve güncelleme bilgisini aynı commit’te yayınla.

Windows görevi, bilgisayar açık ve kullanıcı oturumu açıkken çalışır. Kablo veya daha önce yetkilendirilmiş ADB bağlantısı kesikse bir sonraki denemeyi bekler. Bu kanal mevcut debug kurulumuna özeldir. Telefonun bilgisayardan bağımsız güncelleme alması için Play gibi bir dağıtım kanalı gerekir.

ADB cihaz bilgisi ve yerel yapılandırma yalnız bu bilgisayarda saklanır. İmza anahtarı GitHub’a yüklenmez.

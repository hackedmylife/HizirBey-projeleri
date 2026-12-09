# Hızır Bey v0.5.1 doğrulaması

- 16 plan motoru testi, içe aktarma ve şifreleme testleri, önceki Chrome regresyonları ve yeni v5 testleri geçti.
- Geçmiş öğünde süresi dolan 200 g yumurta stoğu, 110 g ihtiyacı artık karşılamıyor. Bugün tüketilebilen 50 g stok varsa listede 60 g eksik kalıyor.
- Aynı markette 1.100 g pirinç ihtiyacı, 1 kg ve 100 g paketleriyle 45 TL tutuyor. Farklı marketlerin paketleri tek ürün satırında birleştirilmiyor.
- Elle girilen teslimat ücreti toplamda gösteriliyor. Sepet tutarı minimumun altındaysa eksik tutar gösteriliyor.
- İki ayrı Chrome oturumu ve yerel HTTPS ile şifreli aile yedeği ve çakışma kontrolü geçti. Bağlantı sırasında Durdur’a basınca bekleyen istek iptal oluyor. Sonradan gelen yanıt yeni oturum açmıyor.
- İmzalı Google ve Microsoft deneme kimlikleriyle hesap akışı doğrulandı. Chrome’da iki hesap ve misafir mutfağı ayrı saklandı ve tekrar açıldığında doğru veriler göründü.
- APK fiziksel telefona kuruldu. Android 0.5.1, sürüm kodu 6 olarak açıldı. Ana ekran, açık ve koyu tema, barkod düğmesinin kamerayı açması ve cihaz üzerinde örnek EAN-13 görüntüsünün çözülmesi Android test çalıştırıcısıyla doğrulandı. Testte kamera görüntüsü çekilmedi.

Gerçek market fiyatı, stok ve sepet işlemleri için yetkili bağlantı gerekiyor. Yetkili bağlantı bulunmadığında eksik ürünler kopyalanabilir ve market açılabilir. Kullanıcı girişi ve sipariş onayı market uygulamasında tamamlanır.

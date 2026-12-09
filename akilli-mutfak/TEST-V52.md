# Hızır Bey v0.5.2 doğrulaması

- Chrome’da plan eksikleri sepete iki kez aktarıldığında ürünler yinelenmedi. Elle değiştirilen miktar sayfa yenilenince korundu.
- Kayıtlı fiyatın kaynağı, tarihi ve paket miktarı gösterildi. Fiyatı eksik ürünler sayıldı ve bilinen toplam ayrı gösterildi.
- 170,5 g sepet ihtiyacının 70,5 g’ı onaylandığında stoğa 70,5 g eklendi ve 100 g sepette kaldı. İki değer de sayfa yenilenince korundu.
- Önceki Node ve Chrome regresyonları geçti. Sepet aynı mutfağın JSON yedeğine dahil edilir ve eski yedeklerde sepet boş açılır.
- İmzalı v0.5.2 APK bağlı telefona güncelleme olarak kuruldu. Android test çalıştırıcısı sepet ekranını açtı ve örnek kısmi alışverişin stok ve sepet hesabını cihaz üzerinde doğruladı.

Sepet yerel fiyat kayıtlarını kullanır. Market sayfasına geçişte kayıtlı sepet kopyalanabilir. Canlı market sorgusu ve market sepeti yetkili bağlantıya bağlıdır.

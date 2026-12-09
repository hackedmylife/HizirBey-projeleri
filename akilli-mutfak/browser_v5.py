from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
import os

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent
ALLOWED = {path.name for path in ROOT.iterdir() if path.suffix in {".js", ".css", ".png", ".webp", ".webmanifest"}}
ALLOWED.add("index.html")


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            self.path = "/index.html"
            path = self.path
        if path[1:] not in ALLOWED:
            return self.send_error(404)
        super().do_GET()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=ROOT)) as site:
        Thread(target=site.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                options = {"executable_path": os.environ["HIZIR_CHROMIUM"]} if os.getenv("HIZIR_CHROMIUM") else {}
                browser = pw.chromium.launch(**options)
                context = browser.new_context(viewport={"width": 393, "height": 852}, locale="tr-TR",
                                              timezone_id="Europe/Istanbul", color_scheme="dark")
                origin = f"http://127.0.0.1:{site.server_port}"
                home = origin + "/index.html"
                calls = []
                sign_in_routes = []
                active_account = {"name":"Deneme Hesabı","provider":"google","storageId":"A"*43}
                available_providers = ["google", "microsoft"]
                offline = False

                def mock(route):
                    nonlocal active_account
                    request = route.request
                    if request.url in [origin + "/auth/start/google", origin + "/auth/start/microsoft"]:
                        provider = request.url.rsplit("/", 1)[-1]
                        sign_in_routes.append(provider)
                        active_account = {
                            "name": "Test " + provider, "provider": provider,
                            "storageId": ("G" if provider == "google" else "M") * 43,
                        }
                        return route.fulfill(status=303, headers={"Location": origin + "/index.html?account=success"})
                    if request.url == origin + "/api/session":
                        if offline:
                            return route.abort()
                        return route.fulfill(json={
                            "providers": available_providers,
                            "account": active_account,
                            "stores": [
                                {"id": "getir", "label": "Getir", "home": "https://getir.com/", "quotes": True, "cart": True},
                                {"id": "file", "label": "FİLE", "home": "https://www.file.com.tr/", "quotes": False, "cart": False},
                            ],
                        })
                    if request.url == origin + "/api/retail/quote":
                        data = request.post_data_json
                        calls.append(data)
                        rows = data["items"]
                        assert len(rows) > 1 and data["area"] == "Test bölgesi"
                        return route.fulfill(json={
                            "id": "fixture", "area": data["area"], "quotedAt": "2026-01-01T10:00:00Z",
                            "expiresAt": 4102444800000, "canCart": True,
                            "items": [
                                {"food": rows[0]["food"], "name": "Test ürünü", "sku": "test-item",
                                 "stock": "available", "packageGrams": 300, "priceKurus": 1500, "count": 2},
                                {"food": rows[1]["food"], "stock": "unavailable"},
                            ],
                        })
                    if request.url == origin + "/api/retail/cart":
                        assert request.post_data_json == {"quoteId":"fixture", "selected":[calls[0]["items"][0]["food"]]}
                        return route.fulfill(json={"url": "https://getir.com/ornek-sepet"})
                    return route.continue_() if request.url.startswith(origin + "/") else route.abort()

                context.route("**/*", mock)
                page = context.new_page()
                page.set_default_timeout(7000)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(home)
                assert page.locator("html").get_attribute("data-theme") == "dark"
                page.get_by_role("button", name="Ayarlar", exact=False).first.click()
                page.get_by_text("Deneme Hesabı", exact=True).wait_for()
                page.select_option("#theme-choice", "light")
                assert page.locator("html").get_attribute("data-theme") == "light"
                page.reload()
                assert page.locator("html").get_attribute("data-theme") == "light"
                page.get_by_role("button", name="Ayarlar", exact=False).first.click()
                assert page.locator("#theme-choice").input_value() == "light"
                page.select_option("#theme-choice", "dark")
                assert page.evaluate("getComputedStyle(document.querySelector('.card')).backgroundColor") == "rgb(28, 42, 34)"
                page.select_option("#theme-choice", "system")
                page.emulate_media(color_scheme="light")
                page.wait_for_function("document.documentElement.dataset.theme === 'light'")
                print("PASS açık/koyu/sistem modu, sistem geçişi ve yeniden açınca ayar")

                page.get_by_role("button", name="Kaydet ve plan oluştur").click()
                page.get_by_role("heading", name="Plan kontrolü").wait_for()
                page.get_by_role("navigation").get_by_role("button", name="Alışveriş").click()
                page.select_option("#retail-store", "file")
                assert page.get_by_text("Bu market için yetkili fiyat ve sepet bağlantısı bekleniyor.").count() == 1
                assert page.get_by_role("link", name="FİLE sayfasını aç").count() == 1
                assert page.get_by_role("button", name="Listeyi kopyala ve marketi aç").count() == 1
                page.select_option("#retail-store", "getir")
                page.fill("#retail-area", "Test bölgesi")
                page.get_by_role("button", name="Eksik ürünler için fiyat ve stok sorgula").click()
                page.get_by_text("Stokta yok", exact=False).wait_for()
                assert "30 ₺" in page.locator("#retail-result").inner_text()
                page.get_by_role("button", name="Seçilenlerle sepet oluştur").click()
                assert page.get_by_role("link", name="Market sepetini aç").get_attribute("href") == "https://getir.com/ornek-sepet"
                assert page.evaluate("s.stock.length===0")
                print("PASS simüle market teklifi, stok durumu ve taslak sepet akışı")

                page.wait_for_function("navigator.serviceWorker.controller")
                page.evaluate("(() => {const guest=blank();guest.plan=generate(guest).plan;localStorage.setItem(KEY,JSON.stringify(guest));})()")
                offline = True
                context.set_offline(True)
                page.reload()
                page.get_by_role("navigation").get_by_role("button", name="Yemek planı").click()
                page.get_by_role("heading", name="Plan kontrolü").wait_for()
                assert page.evaluate("s.plan.length===7 && document.documentElement.scrollWidth<=innerWidth")
                assert not errors, errors
                print("PASS çevrimdışı yeni yükleme, yerel plan ve mobil genişlik")

                context.set_offline(False)
                offline = False
                page.evaluate("refreshAccount()")
                assert page.evaluate("s.plan.length===7")
                active_account = {"name":"Başka hesap","provider":"microsoft","storageId":"B"*43}
                page.evaluate("refreshAccount()")
                assert page.evaluate("s.plan.length===0")
                page.evaluate("s.profile.name='B mutfağı';save()")
                active_account = None
                page.evaluate("refreshAccount()")
                assert page.evaluate("storageKey===KEY && s.profile.name===''")
                page.evaluate("s.profile.name='Misafir mutfağı';save()")
                active_account = {"name":"Deneme Hesabı","provider":"google","storageId":"A"*43}
                page.evaluate("refreshAccount()")
                assert page.evaluate("s.plan.length===7 && s.profile.name===''")
                active_account = {"name":"Başka hesap","provider":"microsoft","storageId":"B"*43}
                page.evaluate("refreshAccount()")
                assert page.evaluate("s.profile.name==='B mutfağı'")
                active_account = None
                page.evaluate("refreshAccount()")
                assert page.evaluate("s.profile.name==='Misafir mutfağı'")
                print("PASS iki hesap ve misafir mutfağının verisi ayrı korunuyor")

                page.evaluate("go('profile')")
                assert page.locator("#account-server").count() == 0
                for provider, label in [("google", "Gmail ile giriş yap"), ("microsoft", "Outlook ile giriş yap")]:
                    page.get_by_role("button", name=label, exact=True).click()
                    page.get_by_text("Test " + provider, exact=True).wait_for()
                    assert sign_in_routes[-1] == provider
                    active_account = None
                    page.evaluate("refreshAccount()")
                print("PASS sunucu adresi alanı olmadan iki doğrudan giriş düğmesi ve örnek yönlendirme")

                available_providers = ["google"]
                page.evaluate("refreshAccount()")
                expected_routes = sign_in_routes.copy()
                page.get_by_role("button", name="Outlook ile giriş yap", exact=True).click()
                page.get_by_text("Outlook girişi sunucuda henüz etkinleştirilmedi.", exact=False).wait_for()
                assert sign_in_routes == expected_routes
                print("PASS Outlook sunucuda kapalıyken hesap ekranı doğru durum mesajını gösteriyor")

                page.evaluate("""() => {
                    s.prices = shopping(s).filter(row => row.missing > 0).map(row => ({
                        id:uid(), store:'BİM', food:row.id, grams:Math.ceil(row.missing), price:10, date:localDate()
                    }));
                    go('shopping');
                }""")
                page.locator("#content .toolbar select").select_option("BİM")
                page.locator('[name=fee]').fill("12.5")
                page.locator('[name=minimum]').fill("1000")
                page.get_by_role("button", name="Teslimat koşullarını kaydet").click()
                page.get_by_text("Teslimat dahil tahmini toplam", exact=False).wait_for()
                page.get_by_text("Marketin minimum ürün tutarına", exact=False).wait_for()
                assert page.evaluate("s.basketTerms[0].fee===1250 && validate(s)")
                print("PASS seçilen marketin teslimat ve minimum sepet hesabı")

                cart = page.locator("#kitchen-cart")
                cart.get_by_role("button", name="Plandaki eksikleri sepete ekle").click()
                page.wait_for_function("kitchenCart(s).items.length > 1")
                planned = page.evaluate("kitchenCart(s).items.length")
                cart.get_by_role("button", name="Plandaki eksikleri sepete ekle").click()
                page.get_by_text("Eksik ürünler sepete işlendi.", exact=True).wait_for()
                assert page.evaluate("kitchenCart(s).items.length") == planned
                page.evaluate("""() => {
                    s.prices = [{id:uid(), store:'BİM', food:'egg', grams:100, price:25,
                      date:localDate(), source:'https://example.test/price', area:'Test Bölgesi'}];
                    s.priceArea = 'Test Bölgesi';
                    save();
                }""")
                cart.locator('select[name="food"]').select_option("egg")
                cart.locator('form.fieldgrid input[name="grams"]').fill("170.5")
                cart.get_by_role("button", name="Ürünü sepete kaydet").click()
                page.wait_for_function("kitchenCart(s).items.some(row => row.food==='egg' && row.grams===170.5)")
                assert cart.get_by_role("link", name="Fiyat kaynağı").get_attribute("href") == "https://example.test/price"
                assert "50 ₺" in cart.inner_text()
                page.reload()
                page.get_by_role("navigation").get_by_role("button", name="Alışveriş").click()
                assert page.evaluate("kitchenCart(s).items.some(row => row.food==='egg' && row.grams===170.5)")
                cart.get_by_role("button", name="Alınan ürünleri onayla").click()
                checkout = page.locator("form[onsubmit='finishKitchenCheckout(event)']")
                for checkbox in checkout.get_by_role("checkbox").all():
                    if checkbox.get_attribute("value") != "egg":
                        checkbox.uncheck()
                checkout.locator('[name=grams_egg]').fill("70.5")
                checkout.get_by_role("button", name="Onayla ve stoğa işle").click()
                page.wait_for_function("!$('modal').open && s.stock.filter(row => row.food==='egg').length===1")
                assert page.evaluate("s.stock.find(x=>x.food==='egg').grams===70.5 && kitchenCart(s).items.find(x=>x.food==='egg').grams===100")
                assert page.evaluate("needsForRetail().some(x=>x.food==='egg' && x.grams===100)")
                page.reload()
                assert page.evaluate("s.stock.find(x=>x.food==='egg').grams===70.5 && kitchenCart(s).items.find(x=>x.food==='egg').grams===100")
                print("PASS kayıtlı sepet, fiyat kaynağı, yeniden açılış, kısmi alışveriş ve stok işlemi")

                page.evaluate("""() => {
                    window.fetch = (url, opts) => new Promise(resolve => {
                      window.syncSignal = opts.signal;
                      window.completePendingSync = () => resolve({
                        ok: true, json: async () => ({rev:0,box:null})
                      });
                    });
                    go('data');
                }""")
                form = page.locator('form[onsubmit="startAuto04(event)"]')
                form.locator('[name=server]').fill("https://sync.example")
                form.locator('[name=token]').fill("temporary-test-access-key-" + "0"*15)
                form.locator('[name=pass]').fill("fixture-password")
                form.locator('[name=consent]').check()
                form.get_by_role("button").click()
                page.get_by_role("button", name="Durdur", exact=True).click()
                assert page.evaluate("window.syncSignal.aborted")
                page.evaluate("() => {window.completePendingSync();}")
                page.wait_for_function("!autoBusy")
                assert page.evaluate("autoSession===null && autoTimer===null")
                assert page.get_by_text("Otomatik eşitleme durdu.", exact=True).count() == 1
                print("PASS Durdur bekleyen isteği iptal ediyor, gecikmiş yanıt eşitlemeyi açmıyor")
                browser.close()
        finally:
            site.shutdown()


if __name__ == "__main__":
    main()

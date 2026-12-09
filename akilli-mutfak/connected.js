'use strict';

const isAndroidApp = location.origin === 'https://appassets.androidplatform.net';
const providerNames = {google: 'Gmail', microsoft: 'Outlook'};
// Public HTTPS origin for the Android build. Provider secrets belong on the server.
const embeddedAndroidAccountOrigin = 'https://hizir-bey-akilli-mutfak.onrender.com';
const defaultRetailers = [
  {id: 'getir', label: 'Getir', home: 'https://getir.com/'},
  {id: 'yemeksepeti', label: 'Yemeksepeti', home: 'https://www.yemeksepeti.com/market'},
  {id: 'migros', label: 'Migros Hemen', home: 'https://www.migros.com.tr/hemen'},
  {id: 'file', label: 'FİLE', home: 'https://www.file.com.tr/'},
];
function accountOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.href === url.origin + '/' && !url.username && !url.password) return url.origin;
  } catch {}
  return '';
}

let androidServer = accountOrigin(embeddedAndroidAccountOrigin), mobileToken = '', mobileLogin = null, accountMessage = '';
let mobileGeneration = 0;
let connected = {providers: [], account: null, stores: defaultRetailers};
let connectionReady = false, connectGeneration = 0;
let retailArea = '', retailStore = '', retailQuote = null, retailMessage = '', retailBusy = false, retailCart = '';
try {
  if (isAndroidApp) {
    const previousOrigin = accountOrigin(localStorage.getItem('hizir-hesap-sunucusu'));
    androidServer ||= previousOrigin;
    const tokenOrigin = sessionStorage.getItem('hizir-hesap-oturum-kokeni') || previousOrigin;
    if (androidServer && tokenOrigin === androidServer) {
      mobileToken = sessionStorage.getItem('hizir-hesap-oturumu') || '';
    }
  }
} catch {}

function connectedOrigin() {
  if (isAndroidApp) return androidServer;
  return /^https?:$/.test(location.protocol) ? location.origin : '';
}

async function connectedFetch(path, data) {
  const base = connectedOrigin();
  if (!base) throw Error('Bu sürümde hesap girişi henüz etkin değil.');
  const headers = mobileToken ? {Authorization: 'Bearer ' + mobileToken} : {};
  const options = {headers, credentials: isAndroidApp ? 'omit' : 'same-origin',
    signal: AbortSignal.timeout(path==='/api/assistant' ? 100000 : path==='/api/drive' ? 65000 : connectionReady ? 18000 : 75000), cache: 'no-store'};
  if (data !== undefined) {
    Object.assign(options, {method: 'POST', body: JSON.stringify(data)});
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(base + path, options);
  if (!response.headers.get('Content-Type')?.startsWith('application/json')) throw Error('Hesap sunucusuna ulaşılamadı.');
  const reply = await response.json();
  if (!response.ok) throw Object.assign(Error(reply.error || 'Bağlantı tamamlanamadı.'),{status:response.status});
  return reply;
}

async function refreshAccount() {
  if (!connectedOrigin()) return;
  const requestId = ++connectGeneration;
  const startingKitchen = kitchenEpoch;
  try {
    const data = await connectedFetch('/api/session');
    if (requestId !== connectGeneration) return;
    switchKitchen(data.account);
    connected = data;
    connectionReady = true;
  } catch {
    if (requestId !== connectGeneration) return;
    connectionReady = false;
  }
  if (startingKitchen !== kitchenEpoch || page === 'profile' || page === 'shopping') render();
}

function clearMobileLogin() {
  mobileGeneration++;
  if (mobileLogin) clearInterval(mobileLogin.timer);
  mobileLogin = null;
}

function beginAccountLogin(provider) {
  if (!Object.hasOwn(providerNames, provider)) return;
  const origin = connectedOrigin();
  if (!origin || connectionReady && !connected.providers.includes(provider)) {
    accountMessage = origin
      ? providerNames[provider] + ' girişi sunucuda henüz etkinleştirilmedi. Misafir olarak devam edebilirsin.'
      : 'Bu sürümde hesap girişi için bir sunucu adresi bulunamadı. Misafir olarak devam edebilirsin.';
    return render();
  }
  if (isAndroidApp) return prepareMobileLogin(provider);
  location.assign(origin + '/auth/start/' + provider);
}

async function prepareMobileLogin(provider) {
  clearMobileLogin();
  const generation = mobileGeneration;
  accountMessage = 'Giriş bağlantısı hazırlanıyor…';
  render();
  try {
    const base = connectedOrigin();
    const ticket = await connectedFetch('/api/mobile/prepare', {provider});
    if (generation !== mobileGeneration || base !== connectedOrigin()) return;
    const url = new URL(ticket.start);
    if (url.origin !== base || url.pathname !== '/auth/start/' + provider) throw Error('Giriş bağlantısı geçersiz.');
    mobileLogin = {...ticket, start: url.href, expires: Date.now() + 600000};
    mobileLogin.timer = setInterval(checkMobileLogin, 4000);
    accountMessage = 'Tarayıcıdaki girişi bitirip uygulamaya dön.';
    if (page === 'profile') render();
    location.assign(mobileLogin.start);
    return;
  } catch (error) { if (generation === mobileGeneration) accountMessage = error.message; }
  if (page === 'profile') render();
}

async function checkMobileLogin() {
  const ticket = mobileLogin;
  if (!ticket || ticket.busy || document.hidden) return;
  ticket.busy = true;
  try {
    const reply = Date.now() > ticket.expires ? {status: 'expired'}
      : await connectedFetch('/api/mobile/claim', {id: ticket.id, secret: ticket.claim});
    if (ticket !== mobileLogin) return;
    if (reply.status === 'ready') {
      mobileToken = reply.token;
      try {
        sessionStorage.setItem('hizir-hesap-oturumu', mobileToken);
        sessionStorage.setItem('hizir-hesap-oturum-kokeni', androidServer);
      } catch {}
      clearMobileLogin();
      accountMessage = 'Oturum açıldı.';
      await refreshAccount();
    } else if (['failed','expired'].includes(reply.status)) {
      clearMobileLogin();
      accountMessage = 'Oturum açma tamamlanamadı. Tekrar deneyebilirsin.';
      if (page === 'profile') render();
    }
  } catch {} finally { ticket.busy = false; }
}

async function logoutAccount() {
  try {
    await connectedFetch('/api/session/logout', {});
    mobileToken = '';
    try {
      sessionStorage.removeItem('hizir-hesap-oturumu');
      sessionStorage.removeItem('hizir-hesap-oturum-kokeni');
    } catch {}
    accountMessage = 'Oturum kapatıldı.';
    connected.account = null;
    switchKitchen(null);
    retailQuote = null;
    retailCart = '';
    render();
    await refreshAccount();
  } catch (error) { toast(error.message); }
}

function connectedProfile() {
  const themeOptions = Object.entries(themeModes).map(([id,name]) =>
    `<option value="${id}" ${sel(id,themeChoice)}>${name}</option>`).join('');
  const actions = Object.entries(providerNames).map(([id,name]) =>
    `<button type="button" class="ghost" onclick="beginAccountLogin('${id}')">${name} ile giriş yap</button>`).join('');
  const account = connected.account;
  return `<section class="card section"><h2>Görünüm</h2>
    <label for="theme-choice">Renk modu</label>
    <select id="theme-choice" onchange="chooseTheme(this.value)">${themeOptions}</select></section>
    <section class="card section"><h2>Hesap</h2>
    ${account ? `<p>${esc(account.name || account.email || providerNames[account.provider])}
      ${account.name && account.email ? ' · ' + esc(account.email) : ''}</p>
      <p class="sub">Bu hesaba ait mutfak verileri cihazda ayrı saklanır. Misafir mutfağını taşımak için JSON yedek indirip bu oturumda geri yükleyebilirsin.</p>
      <button class="ghost" onclick="logoutAccount()">Oturumu kapat</button>`
    : `<p>Giriş, Google veya Microsoft’un kendi sayfasında yapılır. Tariflerin, stokların ve planların cihazında saklanır.</p>
      <div class="actions">${actions}</div>`}
    ${mobileLogin ? `<a class="btn section" rel="noreferrer" href="${esc(mobileLogin.start)}">Tarayıcıda devam et</a>` : ''}
    ${accountMessage ? `<p role="status">${esc(accountMessage)}</p>` : ''}</section>`;
}

function switchKitchen(account) {
  const accountId = account?.storageId;
  const key = typeof accountId === 'string' && /^[A-Za-z0-9_-]{43}$/.test(accountId)
    ? KEY + '-account-' + accountId : KEY;
  if (key === storageKey) return;
  kitchenEpoch++;
  stopAuto04('Bağlı değil.');
  syncRev = null;
  syncIdentity = '';
  closeModal();
  clearInterval(timer);
  timer = null;
  modalRecipe = null;
  fdcPreview = null;
  priceDraft = [];
  stockDraft = [];
  batchDraft = [];
  receiptPreview = null;
  scanProduct = null;
  aiReply = '';
  aiKey = '';
  fallbacks = [];
  retailQuote = null;
  retailCart = '';
  retailArea = '';
  retailMessage = '';
  retailBusy = false;
  market = 'best';
  selectedDay = 0;
  storageKey = key;
  s = readKitchen(key);
}

function needsForRetail() {
  const saved = kitchenCart(s).items;
  if (saved.length) return saved.map(row=>({food:row.food,grams:Math.ceil(row.grams)}));
  return shopping(s).filter(x => x.missing > 1e-6).map(x => ({food: x.id, grams: Math.ceil(x.missing)}));
}

function nativeBarcode() {
  const bridge = window.HizirDevice;
  if (!bridge) return;
  bridge.onmessage = event => {
    if (!$('barcode')) return;
    if (!/^[0-9]{8,14}$/.test(event.data)) return toast('Barkod okunamadı. Numarayı elle girebilirsin.');
    $('barcode').value = event.data;
    toast('Barkod okundu. Ürünü sorgula.');
  };
  bridge.postMessage(JSON.stringify({action:'barcode'}));
}

function showRetailResult() {
  if (!retailQuote) return '';
  const quote = retailQuote, quoted = new Date(quote.quotedAt).toLocaleTimeString('tr-TR');
  return `<form onsubmit="createRetailCart(event)" class="section retail-result">
    <p>Teklif saati ${esc(quoted)} · ${esc(quote.area)}</p>
    ${quote.items.map(x => {
      const offered = Number.isFinite(x.priceKurus) && Number.isFinite(x.count);
      const allowed = quote.canCart && x.stock === 'available' && offered && x.sku;
      const status = ({available:'Stokta',unavailable:'Stokta yok',unknown:'Stok bilinmiyor'})[x.stock] || 'Stok bilinmiyor';
      return `<div class="listitem"><label class="row">
        ${allowed ? `<input type="checkbox" name="item" value="${esc(x.food)}" checked>` : ''}
        ${esc(FOODS[x.food]?.name || x.food)} · ${esc(x.name || 'Eşleşen ürün bulunamadı')}</label>
        <div class="sub">${status}${offered ? ` · ${x.count} × ${x.packageGrams} g · ${money(x.priceKurus / 100)}/paket · ${money(x.priceKurus * x.count / 100)}` : ' · Fiyat bilinmiyor'}</div>
      </div>`;
    }).join('')}
    ${quote.canCart && quote.items.some(x => x.stock === 'available' && x.sku) && !retailCart
      ? `<p class="sub">Ürün eşleşmelerini gözden geçir. Teslimat, ödeme ve sipariş onayı markette yapılır.</p>
        <button class="btn" ${retailBusy ? 'disabled' : ''}>Seçilenlerle sepet oluştur</button>` : ''}
    ${retailCart ? `<a href="${esc(retailCart)}" class="btn section" rel="noreferrer">Market sepetini aç</a>` : ''}
    </form>`;
}

function retailView() {
  const store = connected.stores.find(x => x.id === retailStore) || connected.stores[0];
  if (!store) return '';
  return `<section class="card section"><h2>Online market fiyatı ve sepet</h2>
    <form onsubmit="requestRetailQuote(event)">
      <label for="retail-store">Market</label><select id="retail-store" name="store" onchange="selectRetailStore(this.value)" ${retailBusy ? 'disabled' : ''}>
      ${connected.stores.map(x => `<option value="${esc(x.id)}" ${sel(x.id,store.id)}>${esc(x.label)}</option>`).join('')}</select>
      ${store.quotes ? `<label class="section" for="retail-area">Teslimat bölgesi</label>
        <input id="retail-area" name="area" maxlength="120" value="${esc(retailArea)}" required>
        <button class="btn section" ${retailBusy || !connected.account ? 'disabled' : ''}>Eksik ürünler için fiyat ve stok sorgula</button>
        ${!connected.account ? '<button type="button" class="ghost" onclick="go(\'profile\')">Oturum aç</button>' : ''}`
        : '<p class="sub">Bu market için yetkili fiyat ve sepet bağlantısı bekleniyor.</p>'}
    </form>
    <div class="actions"><a class="ghost" href="${esc(store.home)}" rel="noreferrer">${esc(store.label)} sayfasını aç</a>
    <button class="ghost" onclick="copyRetailList()">Alışveriş listesini kopyala</button>
    ${!store.quotes ? '<button class="btn" onclick="handoffRetail()">Listeyi kopyala ve marketi aç</button>' : ''}</div>
    <div id="retail-result">${retailMessage ? `<p role="status">${esc(retailMessage)}</p>` : ''}${showRetailResult()}</div></section>`;
}

function copyRetailList(home) {
  const saved = cartOffers(s);
  const rows = saved.length ? saved.map(row=>({id:row.food,missing:row.grams,quote:row.quote})) : undefined;
  return copyShopping(home, rows);
}

function handoffRetail() {
  const store = connected.stores.find(x => x.id === retailStore) || connected.stores[0];
  if (store) copyRetailList(store.home);
}

function selectRetailStore(id) {
  if (retailBusy) return;
  retailArea = $('retail-area')?.value || retailArea;
  retailStore = id;
  retailQuote = null;
  retailMessage = '';
  retailCart = '';
  render();
}

async function requestRetailQuote(event) {
  event.preventDefault();
  if (retailBusy) return;
  const f = new FormData(event.target), items = needsForRetail();
  if (!items.length) return toast('Alışveriş listesinde eksik ürün yok.');
  const epoch = kitchenEpoch;
  retailBusy = true;
  retailStore = f.get('store');
  retailArea = f.get('area').trim();
  retailQuote = null;
  retailCart = '';
  retailMessage = 'Fiyat ve stok sorgulanıyor…';
  render();
  try {
    const quote = await connectedFetch('/api/retail/quote', {store: retailStore, area: retailArea, items});
    if (epoch !== kitchenEpoch) return;
    retailQuote = quote;
    retailQuote.needs = JSON.stringify(items);
    retailMessage = '';
  } catch (error) { if (epoch === kitchenEpoch) retailMessage = error.message; }
  finally { if (epoch === kitchenEpoch) { retailBusy = false; if (page === 'shopping') render(); } }
}

async function createRetailCart(event) {
  event.preventDefault();
  if (retailBusy || !retailQuote) return;
  if (retailQuote.needs !== JSON.stringify(needsForRetail()) || retailQuote.expiresAt <= Date.now()) {
    retailQuote = null;
    retailMessage = 'Liste veya teklif değişti. Güncel fiyat ve stok sorgula.';
    return render();
  }
  const selected = new FormData(event.target).getAll('item');
  if (!selected.length) return toast('Sepete aktarılacak ürünleri seç.');
  const epoch = kitchenEpoch;
  retailBusy = true;
  retailMessage = 'Sepet hazırlanıyor…';
  render();
  try {
    const {url} = await connectedFetch('/api/retail/cart', {quoteId: retailQuote.id, selected});
    if (epoch !== kitchenEpoch) return;
    retailCart = url;
    retailMessage = 'Sepet hazır.';
  } catch (error) { if (epoch === kitchenEpoch) retailMessage = error.message; }
  finally { if (epoch === kitchenEpoch) { retailBusy = false; if (page === 'shopping') render(); } }
}

function validBasketTerms(entry) {
  const amounts = [entry?.fee, entry?.minimum];
  return entry && STORES.includes(entry.store) && typeof entry.area === 'string' && entry.area.length <= 100
    && amounts.every(x => Number.isSafeInteger(x) && x >= 0 && x <= 100000000);
}

const validateKitchenData = validate;
validate = function(state) {
  validateKitchenData(state);
  if (state.basketTerms !== undefined &&
      (!Array.isArray(state.basketTerms) || state.basketTerms.length > 200 ||
       !state.basketTerms.every(validBasketTerms) ||
       new Set(state.basketTerms.map(x => JSON.stringify([x.store,x.area]))).size !== state.basketTerms.length)) {
    throw Error('Teslimat ayarları geçersiz.');
  }
  return true;
};

function saveBasketTerms(event) {
  event.preventDefault();
  const values = new FormData(event.target);
  const entry = {store:market, area:s.priceArea || '',
    fee:Math.round(Number(values.get('fee'))*100), minimum:Math.round(Number(values.get('minimum'))*100)};
  if (!validBasketTerms(entry)) return toast('Teslimat tutarlarını kontrol et.');
  const others = (s.basketTerms || []).filter(x => x.store !== entry.store || x.area !== entry.area);
  if (others.length >= 200) return toast('En fazla 200 teslimat kaydı saklanabilir.');
  s.basketTerms = [...others, entry];
  save();
  render();
}

function basketTermsView() {
  if (market === 'best') return '';
  const entry = (s.basketTerms || []).find(x => x.store === market && x.area === (s.priceArea || ''));
  const summary = marketSummary(s, market);
  const known = summary.complete && summary.all > 0;
  const subtotal = Math.round(summary.total * 100);
  const description = entry && known
    ? `<p>Teslimat dahil tahmini toplam <strong>${money((subtotal + entry.fee)/100)}</strong></p>
        ${subtotal < entry.minimum ? `<p class="warn">Marketin minimum ürün tutarına ${money((entry.minimum-subtotal)/100)} eksik.</p>` : ''}`
    : '<p class="sub">Teslimat dahil toplam, sepetin tüm fiyatları ve teslimat tutarı girildiğinde hesaplanır.</p>';
  return `<section class="card section"><h2>${esc(market)} teslimat koşulları</h2>
    ${description}<form onsubmit="saveBasketTerms(event)" class="fieldgrid">
      <label>Teslimat ücreti (TL)<input type="number" min="0" max="1000000" step="0.01" name="fee" value="${entry ? entry.fee/100 : ''}" required></label>
      <label>Minimum ürün tutarı (TL)<input type="number" min="0" max="1000000" step="0.01" name="minimum" value="${entry ? entry.minimum/100 : ''}" required></label>
      <div class="row"><button class="ghost">Teslimat koşullarını kaydet</button></div>
    </form><p class="sub">Elle girilen koşullar · ${esc(s.priceArea || 'Manuel / bölgesiz')}</p></section>`;
}

const localProfileView = profileView;
profileView = () => connectedProfile() + localProfileView();
const localShoppingView = shoppingView;
shoppingView = () => localShoppingView() + basketTermsView() + retailView();

if (storageOK) s = readKitchen(storageKey);

if (location.search.startsWith('?account=')) {
  const result = new URLSearchParams(location.search).get('account');
  accountMessage = result === 'success' ? 'Oturum açıldı.' : 'Oturum açma tamamlanamadı.';
  history.replaceState(null, '', location.pathname);
  go('profile');
}
document.addEventListener('visibilitychange', checkMobileLogin);
refreshAccount();

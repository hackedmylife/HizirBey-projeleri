'use strict';
const {random} = require('./accounts.cjs');

const stores = {
  getir: {label: 'Getir', home: 'https://getir.com/', hosts: ['getir.com', 'www.getir.com']},
  yemeksepeti: {label: 'Yemeksepeti', home: 'https://www.yemeksepeti.com/market', hosts: ['yemeksepeti.com', 'www.yemeksepeti.com']},
  migros: {label: 'Migros Hemen', home: 'https://www.migros.com.tr/hemen', hosts: ['migros.com.tr', 'www.migros.com.tr']},
  file: {label: 'FİLE', home: 'https://www.file.com.tr/', hosts: ['file.com.tr', 'www.file.com.tr']},
};
const failure = (status, message) => Object.assign(Error(message), {status});

function httpsUrl(value, hosts) {
  if (typeof value !== 'string' || value.length > 2000) throw Error('Bağlantı geçersiz.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || (hosts && (!hosts.includes(url.hostname) || url.port))) {
    throw Error('Bağlantı geçersiz.');
  }
  return url.href;
}

function needList(items) {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw failure(400, 'Alışveriş listesi boş veya çok uzun.');
  const keys = new Set();
  return items.map(x => {
    if (!x || typeof x.food !== 'string' || !/^[a-z0-9_]{1,40}$/.test(x.food) || keys.has(x.food)
        || !Number.isSafeInteger(x.grams) || x.grams < 1 || x.grams > 1000000) throw failure(400, 'Ürün miktarı geçersiz.');
    keys.add(x.food);
    return {food: x.food, grams: x.grams};
  });
}

function normalizeOffer(raw, need) {
  if (!raw || typeof raw !== 'object' || raw.food !== need.food || typeof raw.name !== 'string' || !raw.name.trim()
      || !['available', 'unavailable', 'unknown'].includes(raw.stock)) {
    return {food: need.food, stock: 'unknown'};
  }
  const offer = {food: need.food, name: raw.name.slice(0, 150), stock: raw.stock};
  if (!Number.isSafeInteger(raw.packageGrams) || raw.packageGrams < 1 || raw.packageGrams > 1000000
      || !Number.isSafeInteger(raw.priceKurus) || raw.priceKurus < 1 || raw.priceKurus > 100000000
      || typeof raw.sku !== 'string' || !raw.sku.trim() || raw.sku.length > 200) {
    return offer;
  }
  return {...offer, sku: raw.sku, packageGrams: raw.packageGrams, priceKurus: raw.priceKurus,
    count: Math.ceil(need.grams / raw.packageGrams)};
}

function createRetail({config = {}, env, request = fetch}) {
  const gateways = {};
  for (const [id, settings] of Object.entries(config)) {
    if (!Object.hasOwn(stores, id) || !settings || !/^[A-Z_][A-Z_0-9]+$/.test(settings.tokenEnv || '')) {
      throw Error('Market bağlantısı yapılandırması geçersiz.');
    }
    if (!env[settings.tokenEnv]) throw Error(stores[id].label + ' bağlantı anahtarı eksik.');
    gateways[id] = {quote: httpsUrl(settings.quoteUrl), cart: settings.cartUrl ? httpsUrl(settings.cartUrl) : '',
      token: env[settings.tokenEnv]};
  }
  const catalog = Object.entries(stores).map(([id, s]) => ({
    id, label: s.label, home: s.home, quotes: !!gateways[id], cart: !!gateways[id]?.cart,
  }));
  const quotes = new Map();
  const upstream = async (endpoint, token, body) => {
    try {
      const response = await request(endpoint, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      if (response.status === 409) throw failure(409, 'Fiyat veya stok değişti. Güncel teklif al.');
      if (!response.ok) throw Error();
      return await response.json();
    } catch (error) {
      if (error.status === 409) throw error;
      throw failure(502, 'Market bağlantısı geçici olarak kullanılamıyor.');
    }
  };

  async function quote(owner, {store, area, items}) {
    if (!Object.hasOwn(gateways, store)) throw failure(409, 'Bu market için yetkili bağlantı gerekir.');
    if (typeof area !== 'string' || !area.trim() || area.length > 120) throw failure(400, 'Teslimat bölgesini gir.');
    const need = needList(items), gateway = gateways[store];
    const raw = await upstream(gateway.quote, gateway.token, {store, area: area.trim(), items: need});
    const when = Date.parse(raw?.quotedAt), now = Date.now();
    if (raw?.currency !== 'TRY' || !Array.isArray(raw.items) || raw.items.length > 100
        || !Number.isFinite(when) || when < now - 180000 || when > now + 30000) {
      throw failure(502, 'Marketin güncel fiyatı doğrulanamadı.');
    }
    const results = need.map(n => {
      const matched = raw.items.filter(x => x?.food === n.food);
      return normalizeOffer(matched.length === 1 ? matched[0] : null, n);
    });
    const result = {store, area: area.trim(), quotedAt: new Date(when).toISOString(),
      expiresAt: Math.min(now, when) + 180000, items: results};
    for (const [id,q] of quotes) if (q.expiresAt <= now && !q.pending) quotes.delete(id);
    if (quotes.size >= 3000) throw failure(503, 'Teklif servisi yoğun.');
    const id = random();
    quotes.set(id, {...result, owner, id});
    return {...result, id, canCart: !!gateway.cart};
  }

  async function cart(owner, {quoteId, selected}) {
    const quote = quotes.get(quoteId);
    if (!quote || quote.owner !== owner || quote.expiresAt <= Date.now()) throw failure(409, 'Güncel bir teklif al.');
    const gateway = gateways[quote.store];
    if (!gateway.cart || !Array.isArray(selected) || !selected.length
        || new Set(selected).size !== selected.length || selected.length > quote.items.length) {
      throw failure(400, 'Sepete eklenecek ürünleri seç.');
    }
    const items = selected.map(food => quote.items.find(x => x.food === food));
    if (items.some(x => !x || x.stock !== 'available' || !x.sku)) throw failure(409, 'Seçilen ürünlerden en az biri stokta yok.');
    const selection = [...selected].sort().join(',');
    if (quote.selection && quote.selection !== selection) throw failure(409, 'Farklı seçim için yeni teklif al.');
    if (quote.pending) return quote.pending;
    if (quote.cart) return quote.cart;
    quote.selection = selection;
    quote.pending = (async () => {
      const raw = await upstream(gateway.cart, gateway.token, {
        store: quote.store, area: quote.area, idempotencyKey: quote.id, currency: 'TRY',
        items: items.map(({sku, count, priceKurus}) => ({sku, count, priceKurus})),
      });
      try {
        quote.cart = {url: httpsUrl(raw?.url, stores[quote.store].hosts)};
        return quote.cart;
      } catch {
        throw failure(502, 'Market geçerli bir sepet bağlantısı döndürmedi.');
      }
    })();
    try { return await quote.pending; } finally { delete quote.pending; }
  }

  return {catalog, quote, cart};
}

module.exports = {createRetail};

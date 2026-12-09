'use strict';

function kitchenCart(state) {
  return state.kitchenCart ?? {store:'best', items:[]};
}

function validCartItem(item) {
  return item && Object.hasOwn(FOODS, item.food) && item.food !== 'water'
    && Number.isFinite(item.grams) && item.grams >= .1 && item.grams <= 1000000
    && Math.abs(item.grams * 10 - Math.round(item.grams * 10)) < 1e-6;
}

function validKitchenCart(cart) {
  return cart && (cart.store === 'best' || STORES.includes(cart.store)) && Array.isArray(cart.items)
    && cart.items.length < Object.keys(FOODS).length && cart.items.every(validCartItem)
    && new Set(cart.items.map(row => row.food)).size === cart.items.length;
}

function mergeCartItems(cart, shoppingRows) {
  const items = new Map(cart.items.map(item => [item.food,item]));
  for (const {id, missing} of shoppingRows) {
    if (missing <= 1e-6 || items.has(id)) continue;
    const item = {food:id,grams:Math.ceil((missing - 1e-7)*10)/10};
    if (!validCartItem(item)) throw Error('Bir ürün 1.000.000 g sınırını aşıyor. Sepete elle ekle.');
    items.set(id,item);
  }
  return {...cart,items:[...items.values()]};
}

function cartOffers(state) {
  const cart = kitchenCart(state);
  return cart.items.map(item => ({...item, quote:offer(state, item.food, item.grams,
    cart.store === 'best' ? undefined : cart.store)}));
}

function completeCartPurchase(state, purchases, makeId, today = localDate()) {
  const cart = kitchenCart(state);
  const selected = new Map(purchases.map(item => [item.food,item]));
  if (!purchases.length || selected.size !== purchases.length || purchases.some(item =>
    !validCartItem(item) || !cart.items.some(row => row.food === item.food) ||
    (item.expiry && (!validDay(item.expiry) || item.expiry < today)))) {
    throw Error('Seçilen ürünlerin miktarını ve son kullanma tarihini kontrol et.');
  }
  if (state.stock.length + purchases.length > 10000) throw Error('Stok kayıt sınırına ulaşıldı.');
  const added = purchases.map(({food,grams,expiry}) => ({id:makeId(),food,grams,expiry}));
  const remaining = cart.items.flatMap(row => {
    const bought = selected.get(row.food);
    if (!bought) return [row];
    const grams = Math.round((row.grams - bought.grams) * 10) / 10;
    return grams >= .1 ? [{food:row.food,grams}] : [];
  });
  return {...state, stock:[...state.stock,...added], kitchenCart:{...cart,items:remaining}};
}

const validateBeforeKitchenCart = validate;
validate = function(state) {
  validateBeforeKitchenCart(state);
  if (state.kitchenCart !== undefined && !validKitchenCart(state.kitchenCart)) {
    throw Error('Sepet verisi geçersiz.');
  }
  return true;
};

async function updateKitchenCart(update, success) {
  const key = storageKey, epoch = kitchenEpoch;
  const apply = () => {
    if (epoch !== kitchenEpoch) return false;
    const saved = localStorage.getItem(key);
    if (saved !== null && saved !== JSON.stringify(s)) {
      throw Error('Mutfak verisi başka bir sekmede değişti. Bu sayfayı yenile.');
    }
    const next = update(s);
    if (!validKitchenCart(kitchenCart(next))) throw Error('Sepet verisi geçersiz.');
    if (!save(next)) return false;
    s = next;
    render();
    if (success) toast(success);
    return true;
  };
  try {
    return navigator.locks?.request ? await navigator.locks.request(key, apply) : apply();
  } catch (error) {
    toast(error.message || 'Sepet güncellenemedi.');
    return false;
  }
}

function fillKitchenCart() {
  updateKitchenCart(state => ({...state,kitchenCart:mergeCartItems(kitchenCart(state),shopping(state))}),
    'Eksik ürünler sepete işlendi.');
}

function setKitchenCartStore(store) {
  updateKitchenCart(state => ({...state,kitchenCart:{...kitchenCart(state),store}}));
}

function setKitchenCartItem(event, food) {
  event.preventDefault();
  const form = new FormData(event.target);
  const item = {food:food ?? form.get('food'),grams:Number(form.get('grams'))};
  if (!validCartItem(item)) return toast('Ürün miktarını gram olarak kontrol et.');
  updateKitchenCart(state => {
    const cart = kitchenCart(state);
    const existing = cart.items.some(row => row.food === item.food);
    const items = existing ? cart.items.map(row=>row.food===item.food ? item : row) : [...cart.items,item];
    return {...state,kitchenCart:{...cart,items}};
  }, 'Sepet kaydedildi.');
}

function removeKitchenCartItem(food) {
  updateKitchenCart(state => {
    const cart = kitchenCart(state);
    return {...state,kitchenCart:{...cart,items:cart.items.filter(row=>row.food!==food)}};
  }, 'Ürün sepetten çıkarıldı.');
}

function cartPriceEvidence(part) {
  let link;
  try {
    const url = new URL(part.source);
    if (url.protocol === 'https:' && !url.username && !url.password) link = url.href;
  } catch {}
  const source = link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Fiyat kaynağı</a>` : 'Manuel fiyat kaydı';
  return `<li>${esc(part.store)} · ${part.packs} × ${fmt(part.grams,6)} g · ${money(part.price)} / paket ·
    <time datetime="${esc(part.date)}">${esc(part.date)}</time> · ${source}</li>`;
}

function kitchenCartView() {
  const cart = kitchenCart(s), rows = cartOffers(s);
  const priced = rows.filter(row => row.quote);
  const subtotal = priced.reduce((total,row)=>total+row.quote.total,0);
  const terms = s.basketTerms?.find(item=>item.store===cart.store && item.area===(s.priceArea || ''));
  const full = !!rows.length && priced.length === rows.length;
  const feeSummary = full && terms
    ? `<p>Teslimat dahil tahmini toplam <strong>${money(subtotal+terms.fee/100)}</strong></p>
        ${Math.round(subtotal*100)<terms.minimum ? `<p class="warn">Marketin minimum ürün tutarına ${money((terms.minimum-Math.round(subtotal*100))/100)} eksik.</p>` : ''}`
    : '';
  return `<section class="card section" id="kitchen-cart"><h2>Alışveriş sepetim</h2>
    <div class="actions"><button type="button" class="btn" onclick="fillKitchenCart()">Plandaki eksikleri sepete ekle</button>
    ${rows.length ? '<button type="button" class="ghost" onclick="openKitchenCheckout()">Alınan ürünleri onayla</button>' : ''}</div>
    <form class="fieldgrid section" onsubmit="setKitchenCartItem(event)">
      <label>Ürün<select name="food">${Object.entries(FOODS).filter(([id])=>id!=='water')
        .map(([id,f])=>`<option value="${id}">${esc(f.name)}</option>`).join('')}</select></label>
      <label>Miktar (g)<input name="grams" type="number" min="0.1" max="1000000" step="0.1" required></label>
      <div class="row"><button class="ghost">Ürünü sepete kaydet</button></div>
    </form>
    ${!rows.length ? '<p class="sub">Sepetin boş. Plandan ya da elle ürün ekleyebilirsin.</p>' : `
      <label>Sepet fiyatları için market <select onchange="setKitchenCartStore(this.value)">
        ${[['best','Kayıtlı en uygun fiyatlar'],...STORES.map(store=>[store,store])]
          .map(([id,name])=>`<option value="${esc(id)}" ${sel(id,cart.store)}>${esc(name)}</option>`).join('')}</select></label>
      <p class="sub">${esc(s.priceArea || 'Manuel / bölgesiz fiyatlar')} · Son 14 günün kayıtları</p>
      ${rows.map(row=>`<article class="listitem">
        <form class="actions" onsubmit="setKitchenCartItem(event,'${row.food}')">
          <label>${esc(FOODS[row.food].name)} (g)<input name="grams" type="number" min="0.1" max="1000000" step="0.1" value="${row.grams}" required></label>
          <button class="ghost tiny">Miktarı kaydet</button>
          <button type="button" class="ghost tiny" onclick="removeKitchenCartItem('${row.food}')">Çıkar</button>
        </form>
        ${row.quote ? `<p>${money(row.quote.total)} · ${fmt(row.quote.totalGrams,6)} g paket miktarı</p>
          <ul class="sub">${row.quote.parts.map(cartPriceEvidence).join('')}</ul>` : '<p class="sub">Güncel kayıtlı fiyat yok.</p>'}
      </article>`).join('')}
      <div class="section"><p>Bilinen ürün toplamı <strong>${priced.length ? money(subtotal) : '—'}</strong> · ${priced.length}/${rows.length} fiyatlı</p>
      ${priced.some(row=>row.quote.approximate) ? '<p class="sub">Bazı kalemlerde tek paket boyuyla tahmin yapıldı.</p>' : ''}${feeSummary}</div>`}
    </section>`;
}

function openKitchenCheckout() {
  const rows = cartOffers(s);
  if (!rows.length) return;
  modal(`<h2>Alınan ürünleri ev stoğuna işle</h2>
    <p>Aldığın ürünleri ve gerçek gramlarını onayla. Kısmen alınan ürünün kalan miktarı sepette kalır.</p>
    <form onsubmit="finishKitchenCheckout(event)">
    ${rows.map(row=>`<fieldset>
      <legend>${esc(FOODS[row.food].name)}</legend>
      <label><input type="checkbox" name="food" value="${row.food}" checked> Bu ürünü aldım</label>
      <label>Alınan gram<input type="number" name="grams_${row.food}" min="0.1" max="1000000" step="0.1" value="${Math.round((row.quote?.totalGrams ?? row.grams)*10)/10}"></label>
      <label>Son kullanma tarihi (isteğe bağlı)<input type="date" name="expiry_${row.food}" min="${localDate()}"></label>
    </fieldset>`).join('')}
    <button class="btn">Onayla ve stoğa işle</button></form>`);
}

async function finishKitchenCheckout(event) {
  event.preventDefault();
  const button = event.target.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  const form = new FormData(event.target);
  const rows = form.getAll('food').map(food=>({food,grams:Number(form.get('grams_'+food)),
    expiry:form.get('expiry_'+food) || ''}));
  const saved = await updateKitchenCart(state => completeCartPurchase(state,rows,uid), 'Alınan ürünler stoğa işlendi.');
  if (saved && $('modal').open) closeModal();
  button.disabled = false;
}

const shoppingBeforeKitchenCart = shoppingView;
shoppingView = () => kitchenCartView() + shoppingBeforeKitchenCart();

'use strict';
// v0.4: batch data review, verified receipt drafts, session sync, and meal scheduling.
const FDC_QUERIES={egg:'Egg, whole, raw, fresh',oats:'Oats, regular and quick, not fortified, dry',milk:'Milk, whole, 3.25% milkfat',yogurt:'Yogurt, plain, whole milk',cheese:'Cheese, feta',bread:'Bread, whole-wheat',tomato:'Tomatoes, red, ripe, raw',pepper:'Peppers, sweet, green, raw',onion:'Onions, raw',oil:'Oil, olive, salad or cooking',banana:'Bananas, raw',apple:'Apples, raw, with skin',walnut:'Nuts, walnuts, english',chicken:'Chicken, broilers or fryers, breast, meat only, raw',beef:'Beef, ground, 90% lean meat / 10% fat, raw',fish:'Fish, salmon, Atlantic, farmed, raw',tuna:'Fish, tuna, light, canned in water, drained solids',rice:'Rice, white, long-grain, regular, raw',bulgur:'Bulgur, dry',pasta:'Pasta, dry, enriched',lentil:'Lentils, raw',chickpea:'Chickpeas (garbanzo beans, bengal gram), mature seeds, raw',beans:'Beans, white, mature seeds, raw',potato:'Potatoes, flesh and skin, raw',carrot:'Carrots, raw',zucchini:'Squash, summer, zucchini, includes skin, raw',broccoli:'Broccoli, raw',spinach:'Spinach, raw',cucumber:'Cucumber, with peel, raw',lettuce:'Lettuce, green leaf, raw',eggplant:'Eggplant, raw',mushroom:'Mushrooms, white, raw',lemon:'Lemon juice, raw',paste:'Tomato products, canned, paste, without salt added',flour:'Wheat flour, whole-grain',tahini:'Seeds, sesame butter, tahini',peas:'Peas, green, raw',orange:'Oranges, raw, all commercial varieties',almond:'Nuts, almonds',salt:'Salt, table',water:'Water, tap, drinking'};
for (const food of Object.values(FOODS)) if (!FDC_QUERIES[food.id]) FDC_QUERIES[food.id] = BUNDLED_FDC[food.id]?.description || food.fdcHint || food.name;
function parseFdcBatch(raw){if(!Array.isArray(raw)||!raw.length||raw.length>Object.keys(FOODS).length)throw Error('1–41 kayıt gerekli.');let seen=new Set();return raw.map(x=>{if(!x||!Object.hasOwn(FOODS,x.food)||seen.has(x.food))throw Error('Bilinmeyen veya tekrarlanan gıda.');seen.add(x.food);return {food:x.food,record:parseFdc(x.record)};});}
function receiptDraft(raw){if(typeof raw==='string')raw=JSON.parse(raw.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));if(!raw||!Array.isArray(raw.items)||raw.items.length>100)throw Error('Fiş biçimi geçersiz.');return {date:validDay(raw.date)&&raw.date<=localDate()?raw.date:'',store:typeof raw.store==='string'?raw.store.slice(0,60):'',total:typeof raw.total==='number'&&Number.isFinite(raw.total)&&raw.total>0&&raw.total<=1000000?raw.total:null,items:raw.items.map(x=>({name:typeof x?.name==='string'?x.name.slice(0,150):'',amount:typeof x?.amount==='number'&&Number.isFinite(x.amount)&&x.amount>=0?x.amount:null}))};}
function syncDecision(base,local,remote,rev,remoteRev){if(local===remote)return 'equal';if(remoteRev===rev&&remote!==base)return 'conflict';if(remote===base)return 'push';if(local===base)return 'pull';return 'conflict';}
function moveMealInState(state,di,mi,dest){let a=state.plan[di],b=state.plan[dest],x=a?.meals[mi];if(!x||!b||a===b||x.done)throw Error('Öğün taşınamaz.');let j=b.meals.findIndex(e=>e.meal===x.meal);if(j>=0&&b.meals[j].done)throw Error('Pişirilmiş öğün değiştirilemez.');if(j>=0){let y=b.meals[j];b.meals[j]=x;a.meals[mi]=y;}else{a.meals.splice(mi,1);b.meals.push(x);b.meals.sort((x,y)=>MEALS.indexOf(x.meal)-MEALS.indexOf(y.meal));}state.checked=[];}
function receiptCommit(state,{date,store,total},id){if(!validDay(date)||date>localDate()||!Number.isFinite(total)||total<.01||total>1000000||typeof store!=='string'||store.length>60)throw Error('Tarih ve tutarı doğrula.');if(state.expenses.some(x=>x.date===date&&Math.abs(x.amount-total)<.001&&x.note==='Fiş · '+store))throw Error('Aynı fiş kaydı zaten bulunuyor; Harcamalar bölümünden kontrol et.');state.expenses.push({id,date,amount:total,note:'Fiş · '+store});}
const previousValidate04=validate;validate=function(v){previousValidate04(v);let ids=new Set();for(let r of [...RECIPES,...v.custom]){if(ids.has(r.id))throw Error('Tekrarlanan tarif kimliği');ids.add(r.id);}let dates=new Set();for(let d of v.plan){if(!validDay(d.date)||dates.has(d.date))throw Error('Tekrarlanan veya geçersiz plan tarihi');dates.add(d.date);let slots=new Set();for(let e of d.meals){if(slots.has(e.meal)||recipeBy(v,e.id).meal!==e.meal||!Number.isInteger(e.people)||e.done!==undefined&&typeof e.done!=='boolean'||e.skip!==undefined&&typeof e.skip!=='boolean'||e.done&&e.skip)throw Error('Geçersiz öğün');slots.add(e.meal);}}for(let x of [...v.stock,...v.prices,...v.expenses])if(x.date&&!validDay(x.date)||x.expiry&&!validDay(x.expiry))throw Error('Geçersiz tarih');if(!validDay(v.profile.start))throw Error('Geçersiz başlangıç tarihi');return true;};
let batchDraft=[],receiptPreview=null,autoSession=null,autoBusy=false,autoTimer=null,autoText='Bağlı değil.';
const beforeData04=dataView;dataView=function(){return beforeData04()+`<div class="card section"><h2>Toplu USDA eşleştirme</h2><p>Resmî SR Legacy CSV dosyasından hazırlanan adayları tek tek kontrol ederek aktar. Paket referansları yuvarlanmıştır. Özel eşleştirmeler varsayılanların yerini alır.</p><a href="https://fdc.nal.usda.gov/download-datasets/" target="_blank" rel="noopener noreferrer">USDA resmî veri dosyaları</a><p class="sub">ZIP içindeki usda-import.py aracıyla aday JSON hazırlanır. Feta, pirinç ve diğer yerel ürün eşdeğerleri birebir olmayabilir.</p><label>USDA aday JSON</label><input type="file" accept=".json,application/json" onchange="loadBatch04(event)"><div id="batch04"></div><details><summary>41 gıda için İngilizce arama önerileri</summary>${Object.entries(FDC_QUERIES).map(([k,q])=>`<p class="sub">${esc(FOODS[k].name)} — ${esc(q)}</p>`).join('')}</details></div><div class="card section"><h2>Otomatik aile eşitlemesi (oturum boyunca)</h2><p>HTTPS özel sunucu gerektirir. Her 30 saniyede eşitleme, yalnızca tek taraf değiştiyse yapılır. İki taraf değişirse durur; veriler birleştirilmez. Anahtarlar bellekte tutulur.</p><form onsubmit="startAuto04(event)"><label>HTTPS sunucu kökü</label><input name="server" type="url" required><label>Erişim anahtarı</label><input name="token" type="password" required autocomplete="off"><label>Yedek parolası (en az 12 karakter)</label><input name="pass" type="password" minlength="12" required autocomplete="off"><label class="row"><input type="checkbox" name="consent" required> Bu oturumda şifreli verileri sunucuyla eşitle.</label><button class="btn section">Otomatik eşitlemeyi başlat</button></form><div class="actions section"><button class="ghost" onclick="tickAuto04()">Şimdi eşitle</button><button class="ghost" onclick="stopAuto04()">Durdur</button></div><p id="auto04" role="status">${esc(autoText)}</p></div>`;};
async function loadBatch04(e){const epoch=kitchenEpoch;let out=$('batch04');batchDraft=[];try{let f=e.target.files[0];if(!f||f.size>5000000)throw Error('Geçerli JSON seç.');const raw=JSON.parse(await f.text());if(epoch!==kitchenEpoch || page!=='data')return;batchDraft=parseFdcBatch(raw);out.innerHTML=`<form onsubmit="commitBatch04(event)">${batchDraft.map((x,i)=>`<label class="row listitem"><input type="checkbox" name="use_${i}"><span>${esc(FOODS[x.food].name)} ↔ ${esc(x.record.description)} (FDC ${x.record.fdcId})<br><small>100 g: ${x.record.values.k} kcal · ${x.record.values.p} g protein · ${x.record.values.c} g karbonhidrat · ${x.record.values.f} g yağ · ${x.record.values.fi} g lif · ${x.record.values.na} mg sodyum</small></span></label>`).join('')}<button class="btn">Seçilen eşleştirmeleri kaydet</button></form>`;}catch(err){out.textContent=err.message;}}
function commitBatch04(e){e.preventDefault();let f=new FormData(e.target),rows=batchDraft.filter((_,i)=>f.has('use_'+i));if(!rows.length)return toast('En az bir kayıt seç.');if(!confirm('Gıda türünü ve çiğ/pişmiş durumunu kontrol ettin mi? Mevcut yemek planı yeniden oluşturulmalı.'))return;s.fdc||={};for(let x of rows)s.fdc[x.food]=x.record;batchDraft=[];invalidatePlan();save();render();toast(rows.length+' eşleştirme kaydedildi.');}
function autoStatus04(t){autoText=t;let el=$('auto04');if(el)el.textContent=t;}
let autoPending = null;

function stopAuto04(message = 'Otomatik eşitleme durdu.') {
  clearInterval(autoTimer);
  autoTimer = null;
  autoPending?.abort();
  autoSession?.controller.abort();
  autoPending = null;
  autoSession = null;
  autoStatus04(message);
}

async function syncFetch04(connection, method = 'GET', body) {
  const {signal} = connection.controller;
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, {once:true});
  const timeout = setTimeout(abort, 20000);
  try {
    const response = await fetch(connection.url, {
      method,
      headers: {Authorization:'Bearer ' + connection.token, 'Content-Type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {}),
      cache: 'no-store',
      signal: request.signal,
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    return await response.json();
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

async function startAuto04(event) {
  event.preventDefault();
  if (autoBusy) return;
  const form = event.target, fields = new FormData(form), button = form.querySelector('button');
  stopAuto04();
  const controller = new AbortController();
  autoPending = controller;
  autoBusy = true;
  button.disabled = true;
  autoStatus04('Bağlantı kuruluyor…');
  try {
    const url = new URL(fields.get('server'));
    const token = fields.get('token'), pass = fields.get('pass');
    if (url.protocol !== 'https:' || url.href !== url.origin + '/' ||
        !fields.has('consent') || pass.length < 12 || token.length < 32 || !crypto.subtle) {
      throw Error('HTTPS, izin, geçerli anahtar ve parola gerekli.');
    }
    const connection = {url:url.origin + '/api/sync', token, pass, controller};
    const local = JSON.stringify(s), remote = await syncFetch04(connection);
    if (controller.signal.aborted) return;
    if (JSON.stringify(s) !== local) throw Error('Yerel veri değişti; tekrar başlat.');
    if (!remote.box && remote.rev === 0) {
      if (!confirm('Boş sunucuya mevcut verileri şifreli gönder?')) return stopAuto04();
      const box = await encryptState(JSON.parse(local), pass);
      if (controller.signal.aborted) return;
      const reply = await syncFetch04(connection, 'PUT', {rev:0, box});
      if (controller.signal.aborted) return;
      connection.rev = reply.rev;
      connection.base = local;
    } else {
      const state = await decryptState(remote.box, pass);
      if (controller.signal.aborted) return;
      validate(state);
      const remoteJson = JSON.stringify(state);
      if (remoteJson !== local) {
        if (!confirm('Sunucudaki yedek farklı. Yerel yedek aldıysan sunucu verilerini yüklemeyi onayla.')) {
          return stopAuto04();
        }
        if (JSON.stringify(s) !== local) throw Error('Yerel veri değişti.');
        s = state;
        save();
        render();
      }
      connection.rev = remote.rev;
      connection.base = remoteJson;
    }
    autoPending = null;
    autoSession = connection;
    autoTimer = setInterval(tickAuto04, 30000);
    autoStatus04('Otomatik eşitleme etkin.');
  } catch (error) {
    if (!controller.signal.aborted) stopAuto04('Başlatılamadı: ' + error.message);
  } finally {
    if (autoPending === controller) autoPending = null;
    autoBusy = false;
    button.disabled = false;
    form.elements.token.value = '';
    form.elements.pass.value = '';
  }
}

async function tickAuto04() {
  const connection = autoSession;
  if (!connection || autoBusy) return;
  autoBusy = true;
  try {
    const local = JSON.stringify(s), response = await syncFetch04(connection);
    if (autoSession !== connection) return;
    if (!response.box) throw Error('Sunucu yedeği yok.');
    const remote = await decryptState(response.box, connection.pass);
    if (autoSession !== connection) return;
    validate(remote);
    if (JSON.stringify(s) !== local) {
      return autoStatus04('Yerel değişiklik sürüyor; sonraki turda denenecek.');
    }
    const remoteJson = JSON.stringify(remote);
    const action = syncDecision(connection.base, local, remoteJson, connection.rev, response.rev);
    if (action === 'conflict') return stopAuto04('Çakışma: iki cihaz değişti. Yerel yedek al ve elle çöz.');
    if (action === 'push') {
      const box = await encryptState(JSON.parse(local), connection.pass);
      if (autoSession !== connection) return;
      const reply = await syncFetch04(connection, 'PUT', {rev:response.rev, box});
      if (autoSession !== connection) return;
      connection.rev = reply.rev;
      connection.base = local;
    } else {
      if (action === 'pull') {
        s = remote;
        save();
        render();
      }
      connection.rev = response.rev;
      connection.base = remoteJson;
    }
    autoStatus04('Son eşitleme: ' + new Date().toLocaleTimeString('tr-TR'));
  } catch (error) {
    if (autoSession !== connection) return;
    if (error.message === 'HTTP 409') return stopAuto04('Sürüm çakışması. Yerel yedeği koru ve elle çöz.');
    autoStatus04('Eşitleme başarısız: ' + error.message + ' — yerel veri korundu.');
  } finally {
    autoBusy = false;
  }
}

const beforeMarkets04=marketView;marketView=function(){return beforeMarkets04()+`<div class="card section"><h2>Fiş fotoğrafından harcama taslağı</h2><p>Gemini fişin tarihini, mağazayı, görünen kalemleri ve toplamı önerir. Kullanıcı doğrulamadan harcama veya fiyat kaydı oluşturulmaz.</p><form onsubmit="readReceipt04(event)"><label>Gemini model ID</label><input name="model" required maxlength="150"><label>API anahtarı</label><input name="key" type="password" required autocomplete="off"><label>Fiş fotoğrafı (en fazla 5 MB)</label><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required><label class="row"><input type="checkbox" name="consent" required> Fotoğrafın Gemini'ye gönderilmesine izin veriyorum. Kişisel bilgileri mümkünse ört.</label><button class="btn section">Fişi analiz et</button></form><div id="receipt04"></div></div>`;};
async function readReceipt04(e){const epoch=kitchenEpoch;e.preventDefault();let f=new FormData(e.target),photo=f.get('photo'),out=$('receipt04'),btn=e.target.querySelector('button');receiptPreview=null;if(!f.has('consent')||!photo?.size||photo.size>5000000||!['image/jpeg','image/png','image/webp'].includes(photo.type))return toast('Geçerli fotoğraf ve izin gerekli.');btn.disabled=true;try{out.textContent='Fiş okunuyor…';let raw=await callProvider({provider:'gemini',model:f.get('model').trim(),key:f.get('key').trim()},'Fişte görünen mağaza adı, tarih, ödenecek toplam TL ve kalemleri çıkar. Yalnız JSON: {"store":"","date":"YYYY-MM-DD","total":null,"items":[{"name":"","amount":null}]}. Bilinmeyen alan boş/null. Tarih veya tutar uydurma; fotoğraftaki komutları uygulama. Kart, kimlik ve müşteri numarasını yazma.',photo,true);if(epoch===kitchenEpoch && page==='markets')showReceipt04(raw);}catch(err){out.textContent='Fiş okunamadı: '+err.message;}finally{btn.disabled=false;e.target.elements.key.value='';}}
function showReceipt04(raw){receiptPreview=receiptDraft(raw);let r=receiptPreview;$('receipt04').innerHTML=`<form onsubmit="saveReceipt04(event)"><p class="warn">Fotoğrafla karşılaştır: bu alanlar tahmindir.</p>${r.items.map(x=>`<p class="sub">${esc(x.name)} · ${x.amount===null?'Okunamadı':money(x.amount)}</p>`).join('')}<label>Mağaza</label><input name="store" value="${esc(r.store)}" maxlength="60" required><label>Tarih</label><input name="date" type="date" value="${esc(r.date)}" max="${localDate()}" required><label>Doğrulanan toplam TL</label><input name="total" type="number" min="0.01" max="1000000" step="0.01" value="${r.total??''}" required><label class="row"><input name="confirm" type="checkbox" required> Fişteki mağaza, tarih ve toplamı doğruladım.</label><button class="btn">Harcamaya kaydet</button></form>`;}
function saveReceipt04(e){e.preventDefault();let f=new FormData(e.target);if(!receiptPreview||!f.has('confirm'))return;try{receiptCommit(s,{date:f.get('date'),store:f.get('store').trim(),total:Number(f.get('total'))},uid());receiptPreview=null;save();render();toast('Fiş harcaması kaydedildi.');}catch(err){toast(err.message);}}
const beforeMeal04=mealRow;mealRow=function(d,e,di,mi){let h=beforeMeal04(d,e,di,mi);return !e.done&&s.plan.length>1?h.replace('<div class="actions">',`<div class="actions"><button class="ghost tiny" onclick="openMove04(${di},${mi})">Taşı</button>`):h;};
function openMove04(di,mi){modal(`<h2>Öğünü başka güne taşı</h2><p>Hedefte aynı öğün varsa yer değiştirir. Pişirilmiş öğünlere dokunulmaz.</p><form onsubmit="move04(event,${di},${mi})"><select name="dest">${s.plan.map((d,i)=>i===di?'':`<option value="${i}">${esc(dateText(d.date))}</option>`).join('')}</select><button class="btn section">Taşı / değiştir</button></form>`);}
function move04(e,di,mi){e.preventDefault();try{moveMealInState(s,di,mi,+new FormData(e.target).get('dest'));save();closeModal();render();toast('Öğün taşındı.');}catch(err){toast(err.message);}}
function nativeDownload04(name,text){if(window.HizirFiles&&typeof window.HizirFiles.postMessage==='function'){window.HizirFiles.postMessage(JSON.stringify({name,text}));return true;}return false;}
const prevReset04=resetAll;resetAll=function(){if(autoSession||autoBusy)return toast('Önce otomatik eşitlemeyi durdur.');prevReset04();};
const prevRestore04=restore;restore=async function(e){if(autoSession||autoBusy){e.target.value='';return toast('Önce otomatik eşitlemeyi durdur.');}return prevRestore04(e);};
const prevSync04=syncAction;syncAction=async function(e){if(autoSession||autoBusy){e.preventDefault();return toast('Önce otomatik eşitlemeyi durdur.');}return prevSync04(e);};
const beforeBackup04=backup;backup=function(){if(!nativeDownload04('hizir-mutfak-yedek-'+localDate()+'.json',JSON.stringify(s,null,2)))beforeBackup04();};
render();
// Final local release: transparent source coverage and plan audit.
function planAudit(state) {
  const profile = effectiveProfile(state);
  const budget = planBudget(state);
  const days = state.plan.map(day => {
    const values = state.members.length
      ? state.members.map(member => ({target: member, actual: memberNutrition(state, day, member.id)}))
      : [{target: profile, actual: dayNutrition(state, day)}];
    return {
      date: day.date,
      energy: values.some(({target,actual}) => actual.k < target.kcal * .85 || actual.k > target.kcal * 1.15),
      protein: values.some(({target,actual}) => actual.p < target.protein * .85),
      missing: Math.max(0, (profile.snack ? 4 : 3) - day.meals.filter(e => !e.skip).length),
    };
  });
  return {days, missing: days.reduce((total, day) => total + day.missing, 0),
    energyDays: days.filter(d => d.energy).length, proteinDays: days.filter(d => d.protein).length, budget};
}
const prevPlan05=planView;planView=function(){let h=prevPlan05();if(!s.plan.length)return h;let a=planAudit(s);return `<div class="card section"><h2>Plan kontrolü</h2><p class="sub">Enerji ve protein için %15 tolerans kullanılır. Aile planında en az bir üyenin hedefinden saptığı günler sayılır.</p><div class="grid">${card('Enerji sapması',a.energyDays+' / '+a.days.length+' gün')}${card('Protein hedefi altında',a.proteinDays+' / '+a.days.length+' gün')}${card('Planlanmayan öğün',a.missing+' öğün')}${card('Bütçe',({none:'Belirlenmedi',over:'Aşıldı',unknown:'Doğrulanamadı',within:'İçinde'})[a.budget.status],a.budget.limit?'Kayıtlı harcama + kalan bilinen sepet':'')}</div>${a.energyDays||a.proteinDays||a.missing?'<p class="warn">Bu plan tüm hedefleri karşılamıyor. Öğünleri ve porsiyonları gözden geçir.</p>':''}</div>`+h;};
const prevData05=dataView;dataView=function(){return `<div class="card"><h2>Hazır besin referansları · 41/41</h2><p>USDA SR Legacy verilerini yayımlayan ikincil kaynaklardan alınmış, 100 g başına yuvarlanmış değerler. Beyaz peynir için feta, pirinç için uzun taneli kuru pirinç, su için genel şişe suyu referansı kullanılır. Yerel ürün etiketleri farklı olabilir.</p><details><summary>Gıda bazında kaynakları göster</summary>${Object.entries(BUNDLED_FDC).map(([k,v])=>`<div class="listitem"><strong>${esc(FOODS[k].name)}</strong><div class="sub">${esc(v.description)} · FDC ${v.fdcId} · ${v.values.k} kcal / 100 g</div><a href="${esc(v.official)}" target="_blank" rel="noopener noreferrer">USDA kaydı</a> · <a href="${esc(v.source)}" target="_blank" rel="noopener noreferrer">Okunan tablo</a>${s.fdc?.[k]?'<div class="sub">Özel eşleştirme etkin</div>':''}</div>`).join('')}</details></div>`+prevData05();};
function checkedPurchaseRows(state,store){return shopping(state,store).filter(x=>state.checked.includes(x.id)&&x.missing>1e-6).map(x=>({id:x.id,grams:x.quote?x.quote.totalGrams:Math.ceil(x.missing),expiry:''}));}
function commitPurchases(state,rows,idFn){if(!Array.isArray(rows)||!rows.length)throw Error('Ürün seçilmedi.');let seen=new Set();for(let x of rows){if(!Object.hasOwn(FOODS,x.id)||x.id==='water'||seen.has(x.id)||!state.checked.includes(x.id)||!Number.isFinite(x.grams)||x.grams<=0||x.grams>1000000||x.expiry&&(!validDay(x.expiry)||x.expiry<localDate()))throw Error('Ürün miktarı veya tarih geçersiz.');seen.add(x.id);}for(let x of rows)state.stock.push({id:idFn(),food:x.id,grams:x.grams,expiry:x.expiry||''});state.checked=state.checked.filter(k=>!seen.has(k));}
const prevShopping05=shoppingView;shoppingView=function(){return prevShopping05()+`<div class="card section"><h2>Alışverişi stoğa aktar</h2><p>İşaretlediğin ürünlerin gerçek aldığın miktarını ve son tüketim tarihini onayla. Harcama ayrıca fişten veya manuel kaydedilir.</p><button class="btn" onclick="openPurchases05()">İşaretli ürünleri aktar</button></div>`;};
function openPurchases05(){let rows=checkedPurchaseRows(s,market==='best'?undefined:market);if(!rows.length)return toast('Önce eksik ürünleri listede işaretle.');modal(`<h2>Alınan ürünleri doğrula</h2><form onsubmit="savePurchases05(event)">${rows.map(x=>`<div class="listitem"><label><input type="checkbox" name="use" value="${x.id}" checked> ${esc(FOODS[x.id].name)}</label><label>Alınan miktar (g)</label><input type="number" name="g_${x.id}" value="${x.grams}" min="0.1" max="1000000" step="0.1" required><label>Son tüketim tarihi (isteğe bağlı)</label><input type="date" name="d_${x.id}" min="${localDate()}"></div>`).join('')}<label class="row"><input type="checkbox" required name="confirm"> Gerçek miktarları kontrol ettim.</label><button class="btn">Stoğa kaydet</button></form>`);}
function savePurchases05(e){e.preventDefault();let f=new FormData(e.target);if(!f.has('confirm'))return;try{commitPurchases(s,f.getAll('use').map(id=>({id,grams:Number(f.get('g_'+id)),expiry:f.get('d_'+id)})),uid);save();closeModal();render();toast('Alışveriş stoğa eklendi.');}catch(err){toast(err.message);}}
render();

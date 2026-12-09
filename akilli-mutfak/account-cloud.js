'use strict';

let driveSync = null, driveTimer, driveNotice = '', assistantReply = '';
const localSaveBeforeDrive = save;
const refreshBeforeDrive = refreshAccount;
const profileBeforeDrive = connectedProfile;

function diskMarker(key) {
  try { return JSON.parse(localStorage.getItem(key+'-drive-sync')) || {}; } catch { return {}; }
}

async function stateFingerprint(state) {
  const data = new TextEncoder().encode(JSON.stringify(state));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}

function markDrive(sync,revision,fingerprint) {
  sync.revision = revision;
  sync.fingerprint = fingerprint;
  try { localStorage.setItem(sync.key+'-drive-sync',JSON.stringify({revision,fingerprint})); } catch {}
}

function driveStatus(message) {
  driveNotice = message;
  const box = $('drive-state');
  if (box) box.innerHTML = drivePanel();
}

function drivePanel() {
  if (connected.account?.provider !== 'google' || !connected.drive) return '';
  return `<p class="sub" role="status">${esc(driveNotice || (connected.driveAuthorized?'Google Drive eşitlemesi hazırlanıyor…':'Eşitleme izni için Gmail ile yeniden giriş yap.'))}</p>
    ${!connected.driveAuthorized?'<button class="ghost" onclick="beginAccountLogin(\'google\')">Eşitleme izni ver</button>':''}
    ${driveSync?.conflict?`<div class="actions"><button class="ghost" onclick="resolveDriveConflict('download')">Google Drive verisini kullan</button>
    <button class="ghost" onclick="resolveDriveConflict('upload')">Bu cihazın verisini kullan</button></div>`:''}
    ${connected.driveAuthorized&&!driveSync?.conflict?'<button class="ghost" onclick="syncDriveNow()">Şimdi eşitle</button>':''}`;
}

connectedProfile = () => profileBeforeDrive() + (connected.drive && connected.account?.provider==='google'
  ? `<section class="card section"><h2>Google Drive eşitlemesi</h2><p class="sub">Plan, stok, alışveriş, tarif ve geçmiş bu Google hesabının uygulama alanına kaydedilir.</p><div id="drive-state">${drivePanel()}</div></section>` : '');

function currentDrive(sync) {
  return driveSync===sync && sync.key===storageKey && sync.epoch===kitchenEpoch && connected.driveAuthorized;
}

function scheduleDrive() {
  clearTimeout(driveTimer);
  if (driveSync?.ready && !driveSync.conflict)
    driveTimer=setTimeout(()=>syncDriveNow(),850);
}

save = function(state=s) {
  const saved = localSaveBeforeDrive(state);
  if (saved && state === s && driveSync?.key === storageKey) scheduleDrive();
  return saved;
};

function loadDriveState(sync,state) {
  if (!currentDrive(sync)) return false;
  s = state;
  localSaveBeforeDrive(s);
  render();
  return true;
}

async function connectDrive() {
  if (!connected.driveAuthorized || connected.account?.provider!=='google') {
    clearTimeout(driveTimer);
    driveSync=null;
    driveNotice='';
    return;
  }
  if (driveSync?.key===storageKey && driveSync?.epoch===kitchenEpoch) return;
  const sync = {key:storageKey,epoch:kitchenEpoch,ready:false,busy:false,conflict:null};
  driveSync=sync;
  try {
    const marker = diskMarker(sync.key);
    const remote = await connectedFetch('/api/drive');
    if (!currentDrive(sync)) return;
    if (remote.state) validate(remote.state);
    const remoteHash = remote.state ? await stateFingerprint(remote.state) : '';
    const snapshot = s;
    const localHash = await stateFingerprint(snapshot);
    if (!currentDrive(sync) || snapshot !== s) return;
    const stored = !!localStorage.getItem(sync.key);
    sync.ready = true;
    if (remote.state && stored && localHash !== remoteHash && marker.fingerprint !== localHash && marker.revision !== remote.revision) {
      sync.conflict = {remote};
      driveStatus('Bu cihazda ve Google Drive’da farklı mutfak verileri var. Kullanmak istediğin kopyayı seç.');
      return;
    }
    if (remote.state && (!stored || marker.fingerprint === localHash)) {
      loadDriveState(sync,remote.state);
      markDrive(sync,remote.revision,remoteHash);
    } else {
      markDrive(sync,remote.revision,remoteHash);
      if (stored && localHash !== remoteHash) scheduleDrive();
    }
    driveStatus(remote.state?'Google Drive ile eşitlendi.':'Yeni kayıtlar Google Drive’a eşitlenecek.');
  } catch (error) {
    if (currentDrive(sync)) { driveSync=null; driveStatus(error.message); }
  }
}

refreshAccount = async function() {
  await refreshBeforeDrive();
  await connectDrive();
};

async function syncDriveNow() {
  const sync = driveSync;
  if (!sync) { await connectDrive(); return; }
  if (!sync.ready || sync.busy || sync.conflict || !currentDrive(sync)) return;
  sync.busy=true;
  try {
    const snapshot = JSON.parse(JSON.stringify(s));
    const fingerprint = await stateFingerprint(snapshot);
    if (!currentDrive(sync) || sync.fingerprint===fingerprint) return;
    validate(snapshot);
    driveStatus('Google Drive’a kaydediliyor…');
    const result = await connectedFetch('/api/drive',{revision:sync.revision,state:snapshot});
    if (!currentDrive(sync)) return;
    markDrive(sync,result.revision,fingerprint);
    driveStatus('Google Drive ile eşitlendi.');
    if (fingerprint !== await stateFingerprint(s) && currentDrive(sync)) scheduleDrive();
  } catch (error) {
    if (!currentDrive(sync)) return;
    if (error.status===409) {
      try {
        const remote = await connectedFetch('/api/drive');
        if (!currentDrive(sync)) return;
        if (remote.state) validate(remote.state);
        sync.conflict={remote};
        driveStatus('Diğer cihazda değişiklik var. Kullanmak istediğin kopyayı seç.');
      } catch (readError) { if (currentDrive(sync)) driveStatus(readError.message); }
    } else driveStatus(error.message);
  } finally { sync.busy=false; }
}

async function resolveDriveConflict(choice) {
  const sync = driveSync;
  if (!sync?.conflict || !currentDrive(sync)) return;
  const remote = sync.conflict.remote;
  if (choice==='download') {
    if (!remote.state || !confirm('Bu cihazdaki mutfak verileri Google Drive’daki kopyayla değiştirilsin mi?')) return;
    const hash = await stateFingerprint(remote.state);
    if (!loadDriveState(sync,remote.state)) return;
    markDrive(sync,remote.revision,hash);
    sync.conflict=null;
    driveStatus('Google Drive’daki veriler bu cihaza alındı.');
  } else if (choice==='upload' && confirm('Google Drive’daki mutfak verileri bu cihazdaki kopyayla değiştirilsin mi?')) {
    if (!currentDrive(sync)) return;
    markDrive(sync,remote.revision,'');
    sync.conflict=null;
    await syncDriveNow();
  }
}

function managedAssistantView() {
  const live = !!(connected.assistant && connected.account);
  const photos = live && connected.assistantPhoto;
  return `<section class="card"><h2>Akıllı mutfak asistanı</h2><p class="sub">${live?'Tarifler, mutfak önerileri ve sorular için hazır.':'Evdeki stok ve tarif kütüphanesinden öneri al.'}</p>
    <form onsubmit="managedAssistant(event)"><label for="assistant-question">Ne pişirmek istersin?</label>
    <textarea id="assistant-question" name="prompt" maxlength="2250" placeholder="Örn. 30 dakikada tavuklu ne yapabilirim?"></textarea>
    ${photos?'<label>Fotoğraf · JPEG, PNG veya WebP</label><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment">':''}
    ${live?'<label class="row"><input type="checkbox" name="consent" required> Mesajımı ve seçtiğim fotoğrafı asistan sağlayıcısına gönder.</label>':''}
    <button class="btn">Gönder</button></form>
    <div id="managed-assistant-result" class="section" style="white-space:pre-wrap">${esc(assistantReply)}</div></section>`;
}

assistantView = managedAssistantView;

async function managedAssistant(event) {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const prompt = String(data.get('prompt')||'').trim();
  const photo = data.get('photo');
  const result = $('managed-assistant-result');
  const epoch = kitchenEpoch;
  if (!prompt && !photo?.size) return toast('Bir yemek adı veya soru yaz.');
  if (connected.assistant && connected.account) {
    if (!data.has('consent')) return;
    const button = form.querySelector('button');
    button.disabled=true;
    result.textContent='Yanıt hazırlanıyor…';
    try {
      if (photo?.size && (photo.size>5000000 || !['image/jpeg','image/png','image/webp'].includes(photo.type)))
        throw Error('Fotoğraf türü veya boyutu uygun değil.');
      const body = photo?.size ? {prompt,photo:{mime:photo.type,data:await readPhoto(photo)}} : {prompt};
      const reply = await connectedFetch('/api/assistant',body);
      if (epoch===kitchenEpoch) result.textContent = assistantReply = reply.text;
    } catch (error) { if (epoch===kitchenEpoch) result.textContent=error.message; }
    finally { button.disabled=false; }
    return;
  }
  const stock = activeStock(s);
  const profile = effectiveProfile(s);
  const minutes = Number(prompt.match(/(\d{1,3})\s*(?:dk|dakika)/i)?.[1]) || profile.maxTime;
  const words = searchKey(prompt).split(/\s+/).filter(word=>word.length>2);
  const suggestions = [...RECIPES,...s.custom].filter(recipe=>allowed(recipe,{...profile,maxTime:minutes}))
    .map(recipe=>{
      const ids = Object.keys(recipe.ing).filter(id=>id!=='water');
      const title = searchKey(recipe.name+' '+(recipe.origin||'')+' '+ids.map(id=>FOODS[id].name).join(' '));
      const covered = ids.filter(id=>(stock[id]||0)>=recipe.ing[id]*profile.people).length;
      return {recipe,score:words.filter(word=>title.includes(word)).length*3+covered/Math.max(1,ids.length)*5};
    }).sort((a,b)=>b.score-a.score).slice(0,5);
  result.innerHTML = suggestions.length ? `<h3>Kütüphaneden öneriler</h3>${suggestions.map(({recipe})=>
    `<button class="ghost" onclick="showRecipe('${recipe.id}',1,${profile.people})">${esc(recipe.name)} · ${recipe.min} dk</button>`).join(' ')}`
    : 'Bu süre ve beslenme tercihleri için uygun tarif bulunamadı.';
}

refreshAccount();

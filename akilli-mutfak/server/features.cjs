'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const BACKUP_NAME = 'HizirBey-v1.json';
const maxBackup = 2000000;
const err = (status,message) => Object.assign(Error(message), {status});
const requiredArrays = ['members','plan','stock','prices','favorites','custom','checked','expenses','logs'];
const backupShape = value => value && value.version === 1 && value.profile && !Array.isArray(value.profile)
  && typeof value.profile === 'object' && requiredArrays.every(key=>Array.isArray(value[key])&&value[key].length<=10000)
  && Object.keys(value).every(key=>!['__proto__','constructor','prototype'].includes(key));

function createFeatures({env, request = fetch}) {
  const drive = env.HIZIR_DRIVE_ENABLED === '1';
  const youtubeKey = env.HIZIR_YOUTUBE_KEY;
  const models = {
    gemini: {key:env.GEMINI_API_KEY, model:env.GEMINI_MODEL, label:'Google Gemini'},
    groq: {key:env.GROQ_API_KEY, model:env.GROQ_MODEL, label:'Groq', url:'https://api.groq.com/openai/v1/chat/completions'},
    openrouter: {key:env.OPENROUTER_API_KEY, model:env.OPENROUTER_MODEL, label:'OpenRouter', url:'https://openrouter.ai/api/v1/chat/completions'},
  };
  const order = [...new Set((env.AI_ORDER || 'gemini,groq,openrouter').split(',').map(id=>id.trim()))]
    .filter(id=>Object.hasOwn(models,id)&&models[id].key&&/^[\w.\-/]{1,150}$/.test(models[id].model||''));
  const info = {drive, assistant:order.length>0, assistantPhoto:order.includes('gemini'), video:!!youtubeKey};
  const locks = new Map(), quota = new Map(), videos = new Map();
  let names;

  function limit(key, maximum) {
    const now = Math.floor(Date.now()/600000);
    if (quota.size > 2000) for (const [k,v] of quota) if (v.now !== now) quota.delete(k);
    if (quota.get(key)?.now !== now) quota.set(key,{now,count:0});
    if (++quota.get(key).count > maximum) throw err(429,'Biraz bekleyip tekrar dene.');
  }

  async function google(token, url, options={}) {
    if (!token) throw err(403,'Google Drive için yeniden Gmail ile giriş yap.');
    const response = await request(url, {...options, redirect:'error', signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+token,...options.headers}});
    if (response.status === 401) throw err(401,'Google Drive oturumu doldu. Gmail ile yeniden giriş yap.');
    if (response.status === 403) throw err(403,'Google Drive erişimi bekleniyor. Gmail ile giriş yapıp eşitleme iznini ver.');
    if (!response.ok) throw err(502,'Google Drive yanıt vermedi.');
    return response;
  }

  async function readBackup(token) {
    const list = new URL(DRIVE + '/files');
    list.search = new URLSearchParams({spaces:'appDataFolder', q:`name = '${BACKUP_NAME}' and trashed = false`,
      fields:'files(id),nextPageToken',pageSize:'2'});
    const found = await (await google(token,list)).json();
    if (!Array.isArray(found.files) || found.files.length > 1 || found.nextPageToken)
      throw err(409,'Birden fazla Google Drive yedeği bulundu. Üzerine yazılmadı.');
    const file = found.files[0]?.id;
    if (!file) return {file:null, revision:null, state:null};
    if (!/^[\w-]{4,150}$/.test(file)) throw err(502,'Google Drive dosya kaydı geçersiz.');
    const response = await google(token,DRIVE+'/files/'+file+'?alt=media');
    const raw = await response.text();
    if (raw.length > maxBackup) throw err(413,'Google Drive yedeği çok büyük.');
    let data;
    try { data = JSON.parse(raw); } catch { throw err(502,'Google Drive yedeği okunamadı.'); }
    if (!/^[\w-]{36}$/.test(data?.revision||'') || !backupShape(data.state))
      throw err(502,'Google Drive yedeği doğrulanamadı.');
    return {file,...data};
  }

  async function writeBackup(token, key, revision, state) {
    if (!(revision === null || /^[\w-]{36}$/.test(revision||'')) || !backupShape(state))
      throw err(400,'Mutfak yedeği doğrulanamadı.');
    const previous = locks.get(key);
    const work = (async ()=>{
      if (previous) await previous.catch(()=>{});
      const current = await readBackup(token);
      if (current.revision !== revision) throw err(409,'Diğer cihazdaki mutfak verileri güncellendi.');
      const next = crypto.randomUUID();
      const content = JSON.stringify({revision:next,state});
      if (Buffer.byteLength(content) > maxBackup) throw err(413,'Mutfak yedeği çok büyük.');
      const upload = 'https://www.googleapis.com/upload/drive/v3/files';
      if (current.file) {
        await google(token,upload+'/'+current.file+'?uploadType=media',{method:'PATCH',
          headers:{'Content-Type':'application/json'},body:content});
      } else {
        const boundary = 'hizir-' + crypto.randomUUID();
        const multipart = '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
          + JSON.stringify({name:BACKUP_NAME,parents:['appDataFolder'],mimeType:'application/json'})
          +'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+content+'\r\n--'+boundary+'--\r\n';
        await google(token,upload+'?uploadType=multipart',{method:'POST',
          headers:{'Content-Type':'multipart/related; boundary='+boundary},body:multipart});
      }
      return {revision:next};
    })();
    locks.set(key,work);
    try { return await work; } finally { if (locks.get(key)===work) locks.delete(key); }
  }

  async function assistant(input, account) {
    const question = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    const photo = input.photo;
    if (question.length > 2300 || (!question && !photo)) throw err(400,'Bir soru yaz veya fotoğraf seç.');
    if (photo && (!['image/jpeg','image/png','image/webp'].includes(photo.mime) ||
        typeof photo.data !== 'string' || photo.data.length > 6666668 ||
        photo.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)))
      throw err(400,'Fotoğraf JPEG, PNG veya WebP olmalı ve 5 MB sınırını aşmamalı.');
    const providers = photo ? order.filter(id=>id==='gemini') : order;
    if (!providers.length) throw err(503,'Canlı asistan bağlantısı henüz ayarlanmadı.');
    limit('ai:'+account.storageId,18);
    const system = 'Türkçe mutfak yardımı ver. Fiyat, besin değeri veya alerji güvenliği uydurma. Fotoğraftaki nesnelerden emin değilsen söyle.';
    for (const id of providers) {
      const {key,model,label,url} = models[id];
      const gemini = id === 'gemini';
      const endpoint = gemini ? 'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent' : url;
      const payload = gemini ? {contents:[{parts:[{text:system+'\n'+question},...(photo?[{inline_data:{mime_type:photo.mime,data:photo.data}}]:[])]}]}
        : {model,messages:[{role:'system',content:system},{role:'user',content:question}],max_tokens:1100};
      try {
        const reply = await request(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(28000),
          headers:{'Content-Type':'application/json',...(gemini?{'x-goog-api-key':key}:{Authorization:'Bearer '+key})},
          body:JSON.stringify(payload)});
        if (!reply.ok) continue;
        const data = await reply.json();
        const answer = gemini ? data.candidates?.[0]?.content?.parts?.map(part=>part.text||'').join('') : data.choices?.[0]?.message?.content;
        if (typeof answer === 'string' && answer.trim()) return {text:answer.slice(0,12000),provider:label};
      } catch {}
    }
    throw err(502,'Canlı asistan şu anda yanıt veremiyor. Biraz sonra tekrar dene.');
  }

  async function recipeVideo(id, key) {
    if (!youtubeKey || !/^[a-z0-9-]{2,70}$/.test(id || '')) return {video:null};
    if (!names) {
      const source = fs.readFileSync(path.join(__dirname,'..','data.js'),'utf8');
      names = new Map(vm.runInNewContext(source+'\nRECIPES.map(recipe=>[recipe.id,recipe.name]);'));
    }
    const title = names.get(id);
    if (!title) return {video:null};
    if (videos.get(id)?.until > Date.now()) return {video:videos.get(id).video};
    limit('video:'+key,35);
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.search = new URLSearchParams({key:youtubeKey,part:'snippet',type:'video',videoEmbeddable:'true',
      safeSearch:'strict',maxResults:'3',q:title.split(' · ')[0]+' tarifi'});
    const response = await request(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!response.ok) return {video:null};
    const data = await response.json();
    const item = data.items?.find(row=>/^[\w-]{11}$/.test(row.id?.videoId||'')&&typeof row.snippet?.title==='string');
    const video = item ? {id:item.id.videoId,title:item.snippet.title.slice(0,160)} : null;
    videos.set(id,{video,until:Date.now()+86400000});
    return {video};
  }

  return {info,readBackup,writeBackup,assistant,recipeVideo};
}

module.exports = {createFeatures,DRIVE_SCOPE,maxBackup};

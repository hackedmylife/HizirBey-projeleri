'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createAccounts, random} = require('./accounts.cjs');
const {createRetail} = require('./retail.cjs');

const androidOrigin = 'https://appassets.androidplatform.net';
const assets = new Set(('index.html style.css data.js engine.js integration.js app.js upgrade.js release.js '
  + 'theme.js cart.js connected.js manifest.webmanifest sw.js icon-192.png icon-512.png').split(' '));
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json'};
const err = (status, message) => Object.assign(Error(message), {status});

async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw err(415, 'JSON isteği gerekli.');
  if (Number(req.headers['content-length']) > 16000) throw err(413, 'İstek çok büyük.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 16000) throw err(413, 'İstek çok büyük.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw err(400, 'İstek doğrulanamadı.');
}

function publicOrigin(value) {
  const url = new URL(value);
  const local = url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.href !== url.origin + '/') {
    throw Error('HIZIR_PUBLIC_ORIGIN bir HTTPS kökeni olmalıdır.');
  }
  return url.origin;
}

function createWeb({origin, env, config, accountRequest, retailRequest}) {
  origin = publicOrigin(origin);
  const accounts = createAccounts({origin, env, request: accountRequest});
  const retail = createRetail({config, env, request: retailRequest});
  const rates = new Map();
  return http.createServer(async (req, res) => {
    const source = req.headers.origin;
    const mobile = source === androidOrigin;
    const url = new URL(origin + (req.url.startsWith('/') ? req.url : '/'));
    const name = url.pathname;
    const api = name.startsWith('/api/');
    const auth = name.startsWith('/auth/');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const send = (status, data, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, {'Content-Type': type});
      res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
    };
    const redirect = location => { res.writeHead(303, {Location: location}); res.end(); };
    try {
      if (!api && !auth && req.method === 'GET') {
        const file = name === '/' ? 'index.html' : name.slice(1);
        if (!assets.has(file)) return send(404, {error: 'Sayfa bulunamadı.'});
        res.setHeader('Cache-Control', 'no-cache');
        return send(200, await fs.readFile(path.join(__dirname, '..', file)), types[path.extname(file)]);
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Vary', 'Origin');
      if (source && source !== origin && !(api && mobile)) return send(403, {error: 'Köken izinli değil.'});
      if (api && mobile) res.setHeader('Access-Control-Allow-Origin', androidOrigin);
      if (api && req.method === 'OPTIONS' && mobile) {
        res.writeHead(204, {'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization'});
        return res.end();
      }
      if (req.method === 'POST' && source !== origin && !mobile) throw err(403, 'Köken doğrulanamadı.');
      const stamp = Math.floor(Date.now() / 60000), key = req.socket.remoteAddress;
      if (rates.get(key)?.stamp !== stamp) rates.set(key, {stamp, count: 0});
      if (++rates.get(key).count > 300) throw err(429, 'Çok fazla istek. Bir dakika sonra tekrar dene.');

      const route = /^\/auth\/(start|callback)\/(google|microsoft)$/.exec(name);
      if (route && req.method === 'GET') {
        const [, action, provider] = route;
        if (action === 'start') {
          const binder = accounts.readCookie(req, 'hizir_oauth') || random();
          const location = accounts.start(provider, url.searchParams.get('ticket'), binder);
          if (!location) return redirect('/index.html?account=unavailable');
          res.setHeader('Set-Cookie', accounts.cookie('hizir_oauth', binder, 600));
          return redirect(location);
        }
        try {
          const result = await accounts.complete(provider, url.searchParams.get('state'),
            accounts.readCookie(req, 'hizir_oauth'), url.searchParams.get('code'));
          if (result.mobile) return send(200, 'Giriş tamamlandı. Hızır Bey uygulamasına dönebilirsin.', 'text/plain; charset=utf-8');
          res.setHeader('Set-Cookie', accounts.cookie('hizir_session', result.sessionId, 28800, 'Strict'));
          return redirect('/index.html?account=success');
        } catch {
          return redirect('/index.html?account=failed');
        }
      }
      const session = accounts.session(req, mobile);
      if (name === '/api/session' && req.method === 'GET') {
        return send(200, {providers: accounts.providerIds, account: session?.account || null, stores: retail.catalog});
      }
      if (req.method !== 'POST') return send(404, {error: 'İşlem bulunamadı.'});
      if (name === '/api/mobile/prepare' && mobile) {
        const ticket = accounts.prepare((await body(req)).provider);
        return ticket ? send(200, ticket) : send(409, {error: 'Hesap sağlayıcısı yapılandırılmamış.'});
      }
      if (name === '/api/mobile/claim' && mobile) {
        const {id, secret} = await body(req);
        return send(200, accounts.claim(id, secret));
      }
      if (name === '/api/session/logout') {
        if (session) accounts.logout(session.id);
        if (!mobile) res.setHeader('Set-Cookie', accounts.cookie('hizir_session', '', 0, 'Strict'));
        return send(200, {ok: true});
      }
      if (name === '/api/retail/quote' || name === '/api/retail/cart') {
        if (!session) throw err(401, 'Devam etmek için oturum aç.');
        return send(200, name.endsWith('/quote') ? await retail.quote(session.id, await body(req))
          : await retail.cart(session.id, await body(req)));
      }
      return send(404, {error: 'İşlem bulunamadı.'});
    } catch (error) {
      return send(error.status || 500, {error: error.status ? error.message : 'İşlem tamamlanamadı.'});
    }
  });
}

async function start() {
  const port = Number(process.env.HIZIR_WEB_PORT || 8000);
  const origin = process.env.HIZIR_PUBLIC_ORIGIN || 'http://localhost:' + port;
  const config = process.env.HIZIR_RETAIL_CONFIG
    ? JSON.parse(await fs.readFile(process.env.HIZIR_RETAIL_CONFIG, 'utf8')) : {};
  const server = createWeb({origin, config, env: process.env});
  server.listen(port, '127.0.0.1', () => console.log('Hızır Bey web: ' + origin));
}

if (require.main === module) start().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = {createWeb};

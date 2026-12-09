'use strict';
const {createHash, createPublicKey, randomBytes, timingSafeEqual, verify} = require('node:crypto');
const {DRIVE_SCOPE} = require('./features.cjs');
const consumerTenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
const microsoftBase = 'https://login.microsoftonline.com/consumers';
const providers = {
  google: {
    name: 'Google',
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    keys: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  },
  microsoft: {
    name: 'Microsoft / Outlook',
    auth: microsoftBase + '/oauth2/v2.0/authorize',
    token: microsoftBase + '/oauth2/v2.0/token',
    keys: 'https://login.microsoftonline.com/consumers/discovery/v2.0/keys',
    issuers: ['https://login.microsoftonline.com/' + consumerTenant + '/v2.0'],
    tenant: consumerTenant,
  },
};

const random = () => randomBytes(32).toString('base64url');
const challenge = value => createHash('sha256').update(value).digest('base64url');
const match = (a, b) => typeof a === 'string' && typeof b === 'string'
  && timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

function assertToken(jwt, keys, provider, clientId, nonce, now = Date.now() / 1000) {
  const [headerPart, claimsPart, signature, extra] = String(jwt).split('.');
  if (!headerPart || !claimsPart || !signature || extra !== undefined) throw Error('Geçersiz kimlik belirteci.');
  const header = JSON.parse(Buffer.from(headerPart, 'base64url'));
  const claims = JSON.parse(Buffer.from(claimsPart, 'base64url'));
  const key = keys.find(k => k.kid === header.kid && k.kty === 'RSA'
    && (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256')
    && (!k.issuer || k.issuer.replace('{tenantid}', provider.tenant || '') === claims.iss));
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !key
      || !verify('RSA-SHA256', Buffer.from(headerPart + '.' + claimsPart),
        createPublicKey({key, format: 'jwk'}), Buffer.from(signature, 'base64url'))) throw Error('Kimlik imzası geçersiz.');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!provider.issuers.includes(claims.iss) || provider.tenant && claims.tid !== provider.tenant
      || !audiences.includes(clientId) || (audiences.length > 1 || claims.azp) && claims.azp !== clientId
      || !Number.isFinite(claims.exp) || claims.exp <= now
      || !Number.isFinite(claims.iat) || claims.iat > now + 60 || claims.nbf !== undefined && claims.nbf > now + 60
      || !match(claims.nonce, nonce) || typeof claims.sub !== 'string' || !claims.sub) {
    throw Error('Kimlik doğrulanamadı.');
  }
  const clean = text => typeof text === 'string' ? text.slice(0, 254) : '';
  return {name: clean(claims.name), email: clean(claims.email || claims.preferred_username), sub: claims.sub};
}

function createAccounts({origin, env, request = fetch}) {
  const configured = Object.fromEntries(Object.entries(providers).flatMap(([id, value]) => {
    const clientId = env['HIZIR_' + id.toUpperCase() + '_CLIENT_ID'];
    const secret = env['HIZIR_' + id.toUpperCase() + '_CLIENT_SECRET'];
    return clientId && secret ? [[id, {...value, clientId, secret}]] : [];
  }));
  const states = new Map(), tickets = new Map(), sessions = new Map();
  const readCookie = (req, name) => req.headers.cookie?.split(';').map(x => x.trim())
    .find(x => x.startsWith(name + '='))?.slice(name.length + 1);
  const cookie = (name, value, age, sameSite = 'Lax') =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${age}` +
    (origin.startsWith('https:') ? '; Secure' : '');
  const get = (map, id) => {
    const value = map.get(id);
    if (value?.until > Date.now()) return value;
    map.delete(id);
  };
  const store = (map, id, value, duration) => {
    for (const [k,v] of map) if (v.until <= Date.now()) map.delete(k);
    if (map.size >= 3000) throw Error('Sunucu yoğun. Biraz sonra tekrar dene.');
    map.set(id, {...value, until: Date.now() + duration});
  };
  const providerIds = Object.keys(configured);
  const redirectUri = id => origin + '/auth/callback/' + id;

  function prepare(provider) {
    if (!Object.hasOwn(configured, provider)) return null;
    const id = random(), claim = random();
    store(tickets, id, {provider, claim, status: 'new'}, 600000);
    return {start: origin + '/auth/start/' + provider + '?ticket=' + id, id, claim};
  }

  function start(provider, ticketId, binder) {
    if (!Object.hasOwn(configured, provider)) return null;
    const ticket = ticketId ? get(tickets, ticketId) : null;
    if (ticketId && (!ticket || ticket.provider !== provider || ticket.status !== 'new')) return null;
    const config = configured[provider], state = random(), nonce = random(), verifier = random();
    store(states, state, {provider, binder, nonce, verifier, ticketId}, 600000);
    if (ticket) ticket.status = 'waiting';
    const url = new URL(config.auth);
    url.search = new URLSearchParams({
      client_id: config.clientId, redirect_uri: redirectUri(provider), response_type: 'code',
      scope: 'openid email profile', prompt: 'select_account', state, nonce,
      code_challenge: challenge(verifier), code_challenge_method: 'S256',
    });
    if (provider === 'google' && env.HIZIR_DRIVE_ENABLED === '1') {
      url.searchParams.set('scope', 'openid email profile ' + DRIVE_SCOPE);
      url.searchParams.set('access_type', 'offline');
      url.searchParams.set('include_granted_scopes', 'true');
    }
    return url.href;
  }

  async function complete(provider, stateId, binder, code) {
    const state = get(states, stateId);
    if (!state || state.provider !== provider || !match(state.binder, binder)) throw Error('Oturum isteği geçersiz.');
    states.delete(stateId);
    const ticket = state.ticketId ? get(tickets, state.ticketId) : null;
    try {
      if (!code || state.ticketId && !ticket) throw Error('Giriş tamamlanamadı.');
      const config = configured[provider];
      const options = {signal: AbortSignal.timeout(15000), redirect: 'error'};
      const token = await request(config.token, {...options, method: 'POST',
        body: new URLSearchParams({client_id: config.clientId, client_secret: config.secret,
          redirect_uri: redirectUri(provider), code, grant_type: 'authorization_code', code_verifier: state.verifier})});
      if (!token.ok) throw Error('Belirteç alınamadı.');
      const {id_token,access_token,refresh_token,scope,expires_in} = await token.json();
      const response = await request(config.keys, options);
      if (!response.ok) throw Error('İmza anahtarı alınamadı.');
      const {sub, ...account} = assertToken(id_token, (await response.json()).keys, config, config.clientId, state.nonce);
      const storageId = challenge(JSON.stringify([provider, config.clientId, sub]));
      const sessionId = random();
      const drive = provider === 'google' && env.HIZIR_DRIVE_ENABLED === '1'
        && scope?.split(/\s+/).includes(DRIVE_SCOPE) && typeof access_token === 'string'
        ? {access:access_token, refresh:typeof refresh_token==='string'?refresh_token:'',
           expires:Date.now()+Math.min(Number(expires_in)||3600,7200)*1000}
        : null;
      store(sessions, sessionId, {account: {...account, provider, storageId}, mobile: !!ticket, drive}, 28800000);
      if (ticket) Object.assign(ticket, {status: 'ready', sessionId});
      return {mobile: !!ticket, sessionId};
    } catch (error) {
      if (ticket) ticket.status = 'failed';
      throw error;
    }
  }

  function claim(id, value) {
    const ticket = get(tickets, id);
    if (!ticket || !match(ticket.claim, value)) return {status: 'expired'};
    if (ticket.status !== 'ready') return {status: ticket.status};
    tickets.delete(id);
    return {status: 'ready', token: ticket.sessionId};
  }

  function session(req, mobile) {
    const id = mobile ? /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '')?.[1]
      : readCookie(req, 'hizir_session');
    const value = get(sessions, id);
    if (value && value.mobile === mobile) return {id, account: value.account, drive:!!value.drive};
  }

  async function driveToken(id) {
    const login = get(sessions,id)?.drive;
    if (!login) return '';
    if (login.expires > Date.now()+10000) return login.access;
    if (!login.refresh) return '';
    if (!login.pending) {
      login.pending = (async ()=>{
        try {
          const google = configured.google;
          const reply = await request(google.token,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
            body:new URLSearchParams({client_id:google.clientId,client_secret:google.secret,
              refresh_token:login.refresh,grant_type:'refresh_token'})});
          if (!reply.ok) return '';
          const data = await reply.json();
          if (typeof data.access_token !== 'string') return '';
          login.access = data.access_token;
          login.expires = Date.now()+Math.min(Number(data.expires_in)||3600,7200)*1000;
          return login.access;
        } catch { return ''; }
        finally { login.pending = null; }
      })();
    }
    return login.pending;
  }

  return {providerIds, prepare, start, complete, claim, cookie, readCookie, session,
    driveToken, logout: id => sessions.delete(id)};
}

module.exports = {createAccounts, assertToken, providers, random};

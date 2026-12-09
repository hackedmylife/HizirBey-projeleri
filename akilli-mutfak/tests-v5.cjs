'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {generateKeyPairSync, sign, createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createWeb} = require('./server/web.cjs');
const {providers} = require('./server/accounts.cjs');

const android = 'https://appassets.androidplatform.net';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const jwk = {...publicKey.export({format: 'jwk'}), kid: 'v5-test-key', use: 'sig', alg: 'RS256'};

test('OAuth web ve Android, market teklifi ve idempotent sepet', async () => {
  const listener = require('node:net').createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const started = {}, expectClaim = {};
  const env = {
    HIZIR_GOOGLE_CLIENT_ID: 'test-google', HIZIR_GOOGLE_CLIENT_SECRET: 'test-only',
    HIZIR_MICROSOFT_CLIENT_ID: 'test-ms', HIZIR_MICROSOFT_CLIENT_SECRET: 'test-only',
    TEST_RETAIL_KEY: 'test-only',
  };
  let upstreamCartCount = 0;
  const accountRequest = async (url, options) => {
    const id = Object.keys(providers).find(x => [providers[x].token, providers[x].keys].includes(url));
    assert.ok(id);
    if (url === providers[id].keys) return Response.json({keys: [jwk]});
    const code = options.body.get('code');
    const verifier = options.body.get('code_verifier');
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), started[id].get('code_challenge'));
    assert.equal(options.body.get('redirect_uri'), origin + '/auth/callback/' + id);
    const seconds = Math.floor(Date.now() / 1000);
    const header = encode({alg:'RS256', kid:jwk.kid});
    const claims = encode({iss:providers[id].issuers[0], tid:providers[id].tenant, aud:started[id].get('client_id'),
      exp:seconds + 120, iat:seconds, nonce:code === 'wrong-nonce' ? 'wrong' : started[id].get('nonce'),
      name:'V5 Test', sub:'test-user'});
    const payload = header + '.' + claims;
    return Response.json({id_token: payload + '.' + sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('base64url')});
  };
  const retailRequest = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    const request = JSON.parse(options.body);
    assert.equal(request.area, 'Test ilçesi');
    if (url.endsWith('/quote')) {
      assert.deepEqual(request.items, [{food:'egg', grams:225}, {food:'rice',grams:50}]);
      return Response.json({currency:'TRY', quotedAt:new Date().toISOString(), items:[
        {food:'egg', sku:'test-egg', name:'Yumurta', packageGrams:100, priceKurus:1500, stock:'available'},
        {food:'rice', name:'Pirinç', stock:'unavailable'},
      ]});
    }
    upstreamCartCount++;
    assert.equal(request.idempotencyKey, expectClaim.quoteId);
    assert.deepEqual(request.items, [{sku:'test-egg',count:3,priceKurus:1500}]);
    return Response.json({url:'https://getir.com/ornek-sepet'});
  };
  const server = createWeb({origin, env, config: {getir:{quoteUrl:'https://fixture.test/quote',
    cartUrl:'https://fixture.test/cart', tokenEnv:'TEST_RETAIL_KEY'}}, accountRequest, retailRequest});
  try {
    await new Promise((resolve,reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    const get = (endpoint, headers = {}) => fetch(origin + endpoint, {redirect:'manual', headers});
    const post = (endpoint, data, headers = {}) => fetch(origin + endpoint, {method:'POST',
      headers:{'Content-Type':'application/json', Origin:origin, ...headers}, body:JSON.stringify(data)});
    const start = async (id, suffix = '', headers = {}) => {
      const response = await get('/auth/start/' + id + suffix, headers);
      assert.equal(response.status, 303);
      const url = new URL(response.headers.get('location'));
      assert.equal(url.origin + url.pathname, providers[id].auth);
      started[id] = url.searchParams;
      assert.equal(started[id].get('code_challenge_method'), 'S256');
      return response.headers.get('set-cookie').split(';')[0];
    };
    const callback = (id, binder, code = 'fixture') =>
      get('/auth/callback/' + id + '?code=' + code + '&state=' + started[id].get('state'), {Cookie:binder});

    assert.equal((await get('/server/accounts.cjs')).status, 404);
    const publicResponse = await get('/api/session');
    assert.deepEqual((await publicResponse.json()).providers, ['google','microsoft']);
    assert.equal((await post('/api/retail/quote', {})).status, 401);
    assert.equal((await post('/api/session/logout', {}, {Origin:'https://untrusted.test'})).status, 403);
    let binder = await start('google');
    assert.equal((await callback('google', 'hizir_oauth=bad')).headers.get('location'), '/index.html?account=failed');
    assert.equal((await callback('google', binder, 'wrong-nonce')).headers.get('location'), '/index.html?account=failed');
    binder = await start('google');
    const webLogin = await callback('google', binder);
    const webCookie = webLogin.headers.get('set-cookie').split(';')[0];
    assert.match(webLogin.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    assert.equal((await callback('google', binder)).headers.get('location'), '/index.html?account=failed');
    const web = {Cookie:webCookie};
    assert.equal((await (await get('/api/session', web)).json()).account.provider, 'google');

    const ticketResponse = await post('/api/mobile/prepare', {provider:'microsoft'}, {Origin:android});
    assert.equal(ticketResponse.headers.get('access-control-allow-origin'), android);
    const ticket = await ticketResponse.json();
    assert.ok(!ticket.start.includes(ticket.claim));
    assert.equal((await (await post('/api/mobile/claim', {id:ticket.id, secret:'wrong'}, {Origin:android})).json()).status,'expired');
    const externalBinder = await start('microsoft', new URL(ticket.start).search);
    const external = await callback('microsoft', externalBinder);
    assert.equal(external.status, 200);
    assert.ok(!external.headers.has('set-cookie'));
    const credential = {id:ticket.id, secret:ticket.claim};
    const mobileSession = await (await post('/api/mobile/claim', credential, {Origin:android})).json();
    assert.equal(mobileSession.status, 'ready');
    const mobile = {Origin:android, Authorization:'Bearer ' + mobileSession.token};
    assert.equal((await (await get('/api/session', mobile)).json()).account.provider, 'microsoft');
    assert.equal((await (await post('/api/mobile/claim', credential, {Origin:android})).json()).status,'expired');

    const draft = {store:'getir', area:'Test ilçesi', items:[{food:'egg',grams:225},{food:'rice',grams:50}]};
    assert.equal((await post('/api/retail/quote', {...draft,store:'file'}, web)).status, 409);
    const quote = await (await post('/api/retail/quote', draft, web)).json();
    assert.equal(quote.items[0].count, 3);
    assert.equal(quote.items[1].stock,'unavailable');
    expectClaim.quoteId = quote.id;
    assert.equal((await post('/api/retail/cart', {quoteId:quote.id,selected:['egg']}, mobile)).status, 409);
    assert.equal((await post('/api/retail/cart', {quoteId:quote.id,selected:['rice']}, web)).status, 409);
    const actions = await Promise.all([0,1].map(() => post('/api/retail/cart', {quoteId:quote.id,selected:['egg']}, web)));
    assert.equal(upstreamCartCount, 1);
    assert.equal((await actions[0].json()).url,'https://getir.com/ornek-sepet');
    assert.equal((await actions[1].json()).url,'https://getir.com/ornek-sepet');
    await post('/api/session/logout', {}, web);
    assert.equal((await (await get('/api/session', web)).json()).account, null);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('Plan bütçesi gerçekleşen harcamayı ve aile kontrolü kişi bazındaki sapmayı gösterir', () => {
  const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
  const release = read('release.js').split('function planAudit(')[1].split('const prevPlan05')[0];
  vm.runInNewContext([read('data.js'), read('engine.js'), 'function planAudit(' + release, `
    const state = blank();
    state.profile.budget = 20;
    state.plan = [{date:localDate(),meals:[{id:'r1',scale:1,people:1}]}];
    assert.equal(planBudget(state).status, 'unknown');
    state.stock = shopping(state).map(x => ({food:x.id,grams:x.missing}));
    state.expenses = [{date:localDate(),amount:210},{date:datePlus(localDate(),1),amount:30}];
    assert.equal(planBudget(state).remaining.total, 0);
    assert.equal(planBudget(state).spent, 210);
    assert.equal(planAudit(state).budget.status, 'over');
    const family = blank();
    family.profile.days = 1;
    family.members = [
      {id:'a', kcal:1600, protein:60, allergens:[], excluded:[], diet:'hepsi'},
      {id:'b', kcal:2400, protein:120, allergens:[], excluded:[], diet:'hepsi'},
    ];
    family.plan = generate(family).plan;
    const scale = 2000 / dayNutrition(family, {meals:family.plan[0].meals.map(e=>({...e,scale:1}))}).k;
    for (const meal of family.plan[0].meals) {
      meal.scale = scale;
      meal.portions.forEach(x => x.scale = scale);
    }
    assert.equal(planAudit(family).energyDays, 1);
  `].join('\n'), {assert});
});

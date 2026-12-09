'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const {createFeatures} = require('./server/features.cjs');

test('expanded catalogue keeps stable recipes, amounts and dietary filters', () => {
  const load = name => fs.readFileSync(name+'.js','utf8');
  const {RECIPES,FOODS,allowed,blank,hasRecipeNutrition} = vm.runInNewContext(load('data')+load('engine')+
    '\n({RECIPES,FOODS,allowed,blank,hasRecipeNutrition})');
  assert.equal(RECIPES.length,652);
  assert.equal(new Set(RECIPES.map(recipe=>recipe.id)).size,652);
  assert.equal(RECIPES[0].id,'r1');
  for (const [family,count] of Object.entries({turkiye:155,akdeniz:135,dunya:258})) {
    assert.equal(RECIPES.filter(recipe=>recipe.cuisine===family).length,count);
  }
  for (const recipe of RECIPES) {
    assert.ok(Object.entries(recipe.ing).every(([id,g])=>FOODS[id] && g>0),recipe.id);
    if (recipe.cuisine) assert.ok(recipe.origin && recipe.category && recipe.steps.length>=2);
  }
  const teriyaki = RECIPES.find(recipe=>recipe.id==='dunya-teriyaki');
  assert.equal(allowed(teriyaki,{...blank().profile,allergens:['soya']}),false);
  assert.equal(allowed(teriyaki,{...blank().profile,diet:'vegan'}),false);
  assert.ok(RECIPES.filter(hasRecipeNutrition).length > 350);
});

test('Drive stores separate Google accounts and rejects a stale write from a second device', async () => {
  const files = new Map(), usedTokens = new Set();
  const request = async (target,options) => {
    const url = new URL(target);
    const token = options.headers.Authorization;
    usedTokens.add(token);
    const current = files.get(token);
    if (url.pathname==='/drive/v3/files')
      return Response.json({files:current?[{id:'file_drive'}]:[]});
    if (url.searchParams.get('alt')==='media') return Response.json(current);
    if (options.method==='POST') {
      const {1:raw} = options.body.match(/\r\n\r\n(\{[^\r\n]*"revision"[^\r\n]+\})\r\n/);
      files.set(token,JSON.parse(raw));
    } else files.set(token,JSON.parse(options.body));
    return Response.json({id:'file_drive'});
  };
  const feature = createFeatures({env:{HIZIR_DRIVE_ENABLED:'1'},request});
  const user = n=>({version:1,profile:{name:n},members:[],plan:[],stock:[],prices:[],favorites:[],custom:[],checked:[],expenses:[],logs:[]});
  const first = await feature.writeBackup('alpha','alpha-id',null,user('İlk'));
  const secondDevice = await feature.readBackup('alpha');
  assert.equal(secondDevice.state.profile.name,'İlk');
  await feature.writeBackup('alpha','alpha-id',first.revision,user('Yeni'));
  await assert.rejects(feature.writeBackup('alpha','alpha-id',secondDevice.revision,user('Eski')),error=>error.status===409);
  assert.equal((await feature.readBackup('alpha')).state.profile.name,'Yeni');
  assert.equal((await feature.readBackup('beta')).state,null);
  assert.deepEqual([...usedTokens],['Bearer alpha','Bearer beta']);
});

test('assistant calls server-configured provider and keeps its key out of the response', async () => {
  const feature = createFeatures({env:{GEMINI_API_KEY:'fake-test-key',GEMINI_MODEL:'test-model'},
    request:async (url,options)=>{
      assert.equal(new URL(url).hostname,'generativelanguage.googleapis.com');
      assert.equal(options.headers['x-goog-api-key'],'fake-test-key');
      return Response.json({candidates:[{content:{parts:[{text:'Yemek önerisi'}]}}]});
    }});
  assert.deepEqual(await feature.assistant({prompt:'Pilav'},{storageId:'account'}),{text:'Yemek önerisi',provider:'Google Gemini'});
  assert.equal(createFeatures({env:{}}).info.assistant,false);
});

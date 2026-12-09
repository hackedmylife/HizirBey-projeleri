const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');let ctx=vm.createContext({console});vm.runInContext(fs.readFileSync('data.js','utf8')+'\n'+fs.readFileSync('engine.js','utf8')+`\n globalThis.T={FOODS,RECIPES,blank,nutrition,generate,allowed,shopping,marketSummary,consume,localDate,datePlus,dayNutrition,offer};`,ctx);let {FOODS,RECIPES,blank,nutrition,generate,allowed,shopping,marketSummary,consume,localDate,datePlus,dayNutrition,offer}=ctx.T;let count=0;function test(name,fn){fn();console.log('PASS',name);count++}
test('Tarif veri bütünlüğü',()=>{assert.equal(RECIPES.length,652);for(let r of RECIPES){assert(r.steps.length);assert(Object.entries(r.ing).every(([id,g])=>Object.hasOwn(FOODS,id)&&g>0));assert(Number.isFinite(nutrition(r).k));}});
test('Porsiyon katsayısı',()=>{let a=nutrition(RECIPES[0]),b=nutrition(RECIPES[0],2);assert.equal(b.k,2*a.k);assert.equal(b.p,2*a.p)});
test('7 günlük plan / 28 öğün',()=>{let s=blank();let p=generate(s);assert.equal(p.plan.length,7);assert.equal(p.plan.flatMap(d=>d.meals).length,28);assert.equal(p.gaps.length,0)});
test('30 günlük plan',()=>{let s=blank();s.profile.days=30;assert.equal(generate(s).plan.length,30)});
test('Vegan filtresi',()=>{let s=blank();s.profile.diet='vegan';let o=generate(s);assert(o.plan.flatMap(d=>d.meals).every(e=>RECIPES.find(r=>r.id===e.id).diet==='vegan'))});
test('Alerjen ve yasaklı gıda',()=>{let s=blank();s.profile.allergens=['gluten','yumurta','süt'];s.profile.excluded=['banana'];for(let e of generate(s).plan.flatMap(d=>d.meals)){let r=RECIPES.find(r=>r.id===e.id);assert(!Object.keys(r.ing).some(id=>s.profile.allergens.includes(FOODS[id].a)||id==='banana'))}});
test('Uygun tarif yoksa boş bırakma',()=>{let s=blank();s.profile.excluded=Object.keys(FOODS);let o=generate(s);assert.equal(o.gaps.length,28);assert.equal(o.plan.flatMap(d=>d.meals).length,0)});
test('Alışveriş stok, porsiyon, paket yuvarlama',()=>{let s=blank();s.plan=[{date:localDate(),meals:[{id:'r1',scale:1,people:2}]}];s.stock=[{food:'egg',grams:100,expiry:localDate()}];s.prices=[{food:'egg',grams:100,price:20,date:localDate(),store:'BİM'}];let x=shopping(s).find(x=>x.id==='egg');assert.equal(x.need,220);assert.equal(x.missing,120);assert.equal(x.quote.total,40)});
test('Geçmiş stok ve fiyat hariç',()=>{let s=blank();s.plan=[{date:localDate(),meals:[{id:'r1',scale:1,people:1}]}];s.stock=[{food:'egg',grams:1000,expiry:datePlus(localDate(),-1)}];s.prices=[{food:'egg',grams:100,price:20,date:datePlus(localDate(),-15),store:'BİM'}];let x=shopping(s).find(x=>x.id==='egg');assert.equal(x.missing,110);assert.equal(x.quote,null);assert(!marketSummary(s).complete)});
test('Pişirince stok düşümü ve tekrar düşmeme',()=>{let s=blank(),e={id:'r1',scale:1,people:1};s.stock=[{food:'egg',grams:150,expiry:localDate()}];consume(s,e);assert.equal(s.stock[0].grams,40);consume(s,e);assert.equal(s.stock[0].grams,40)});
test('Karma markette en düşük paket fiyatı',()=>{let s=blank();s.prices=[{food:'egg',grams:100,price:20,date:localDate(),store:'BİM'},{food:'egg',grams:250,price:35,date:localDate(),store:'ŞOK'}];assert.equal(offer(s,'egg',200).store,'ŞOK');assert.equal(offer(s,'egg',200,'BİM').total,40)});
console.log(count+' test başarılı; '+RECIPES.length+' tarif; '+Object.keys(FOODS).length+' gıda.');
test('Aile hedefleri ve ortak alerjen filtresi',()=>{let s=blank();s.members=[{id:'a',kcal:1500,protein:60,diet:'hepsi',allergens:['süt'],excluded:[]},{id:'b',kcal:3000,protein:130,diet:'vegan',allergens:[],excluded:['banana']}];s.plan=generate(s).plan;assert(s.plan[0].meals.length===4);let different=false;for(let e of s.plan.flatMap(d=>d.meals)){let r=RECIPES.find(r=>r.id===e.id);assert.equal(r.diet,'vegan');assert(!r.ing.banana);assert(!Object.keys(r.ing).some(k=>FOODS[k].a==='süt'));assert.equal(e.people,2);assert.equal(e.portions.length,2);assert(Math.abs(e.scale*2-e.portions.reduce((a,b)=>a+b.scale,0))<1e-8);if(e.portions[0].scale!==e.portions[1].scale)different=true;}assert(different);let n=dayNutrition(s,s.plan[0]);assert(Number.isFinite(n.k));});
test('Aile toplam alışveriş miktarı',()=>{let s=blank();s.plan=[{date:localDate(),meals:[{id:'r1',scale:1.25,people:2,portions:[{id:'a',scale:1},{id:'b',scale:1.5}]}]}];assert.equal(shopping(s).find(x=>x.id==='egg').need,275)});
test('Gelecek tarihli fiyat kullanılmaz',()=>{let s=blank();s.prices=[{food:'egg',grams:100,price:20,date:datePlus(localDate(),1),store:'BİM'}];assert.equal(offer(s,'egg',100),null)});
test('Geçmiş öğün için bile bugünkü tarihi geçmiş stok kullanılamaz', () => {
  const state = blank(), today = localDate();
  state.plan = [{date:datePlus(today,-2), meals:[{id:'r1',scale:1,people:1}]}];
  state.stock = [{food:'egg',grams:200,expiry:datePlus(today,-1)}];
  assert.equal(shopping(state).find(row=>row.id==='egg').missing,110);
  state.stock.push({food:'egg',grams:50,expiry:today});
  assert.equal(shopping(state).find(row=>row.id==='egg').missing,60);
});
test('Karma paket aynı markette daha ucuz tutarı bulur', () => {
  const state = blank(), date=localDate();
  state.prices = [
    {store:'BİM',food:'rice',grams:1000,price:40,date},
    {store:'BİM',food:'rice',grams:100,price:5,date},
    {store:'ŞOK',food:'rice',grams:100,price:4,date},
  ];
  const packageQuote=offer(state,'rice',1100,'BİM');
  assert.equal(packageQuote.total,45);
  assert.equal(packageQuote.totalGrams,1100);
  assert.equal(packageQuote.parts.map(item => item.grams).sort((a,b)=>a-b).join(','),'100,1000');
  const cheapest=offer(state,'rice',1100);
  assert.equal(cheapest.store,'ŞOK');
  assert.equal(cheapest.total,44);
  assert.equal(offer(state,'rice',200000000,'BİM').approximate,true);
});
console.log(count+' toplam motor testi başarılı.');

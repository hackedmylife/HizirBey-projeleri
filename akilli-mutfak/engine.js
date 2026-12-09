const KEYS=['k','p','c','f','fi','na'];
const MEALS=['Kahvaltı','Öğle','Akşam','Ara öğün'];
const STORES=['BİM','A101','ŞOK','Migros','CarrefourSA','File','Hakmar','Tarım Kredi','Diğer'];
const localDate=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const datePlus=(d,n)=>{let a=new Date(d+'T12:00:00');a.setDate(a.getDate()+n);return localDate(a)};
const blank=()=>({version:1,profile:{name:'',people:1,kcal:2000,protein:85,budget:0,diet:'hepsi',allergens:[],excluded:[],maxTime:90,days:7,snack:true,stockFirst:true,start:localDate(),equipment:'hepsi'},members:[],plan:[],stock:[],prices:[],favorites:[],custom:[],checked:[],expenses:[],logs:[]});
const builtinRecipes = new Map(RECIPES.map(recipe => [recipe.id, recipe]));
const recipeBy=(s,id)=>builtinRecipes.get(id) || s.custom.find(r=>r.id===id);
const nutrition=(r,scale=1)=>Object.fromEntries(KEYS.map(k=>[k,Object.entries(r.ing).reduce((v,[id,g])=>v+(FOODS[id][k] ?? 0)*g/100,0)*scale]));
const sumN=entries=>Object.fromEntries(KEYS.map(k=>[k,entries.reduce((a,n)=>a+n[k],0)]));
const catalogAllergens = [...new Set(Object.keys(FOODS).flatMap(foodAllergens))].sort((a,b)=>a.localeCompare(b,'tr'));
function hasRecipeNutrition(recipe) {
  return Object.keys(recipe.ing).every(id => KEYS.every(key => Number.isFinite(FOODS[id][key])));
}
function allowed(recipe, profile) {
  if (recipe.min > profile.maxTime || profile.equipment === 'firinsiz' && recipe.steps.some(step => /fırın/i.test(step))) return false;
  return !Object.keys(recipe.ing).some(id => {
    const diet = foodDiet(id);
    return profile.excluded.includes(id) || foodAllergens(id).some(value => profile.allergens.includes(value))
      || profile.diet === 'vegan' && diet !== 'vegan'
      || profile.diet === 'vejetaryen' && ['et','balık'].includes(diet);
  });
}
function activeStock(s,date=localDate()){const out={};for(const x of s.stock)if(!x.expiry||x.expiry>=date)out[x.food]=(out[x.food]||0)+x.grams;return out;}
function quotes(s,id){let latest=new Map();for(let p of s.prices){if(p.food!==id||p.grams<=0||p.price<=0||(s.priceArea||'')!==(p.area||'')||p.date<datePlus(localDate(),-14)||p.date>localDate())continue;let key=p.store+'|'+p.grams,old=latest.get(key);if(!old||p.date>=old.date)latest.set(key,p);}return [...latest.values()];}
function packageOffer(parts) {
  const totalGrams = parts.reduce((sum, item) => sum + item.grams * item.packs, 0);
  const total = parts.reduce((sum, item) => sum + item.price * item.packs, 0);
  return {...parts[0], parts, totalGrams, total};
}

function orderOffers(a, b) {
  return Math.abs(a.total - b.total) > 1e-7 ? a.total - b.total : a.totalGrams - b.totalGrams;
}

function singlePackage(packages, grams) {
  return packages.map(p => packageOffer([{...p, packs:Math.max(1, Math.ceil((grams - 1e-7) / p.grams))}]))
    .sort(orderOffers)[0] || null;
}

function commonDivisor(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function mixPackages(packages, grams) {
  const single = singlePackage(packages, grams);
  if (packages.length < 2) return single;
  const precision = 1000000;
  const weights = packages.map(p => Math.round(p.grams * precision));
  if (weights.some((w,i) => Math.abs(w / precision - packages[i].grams) > 1e-9)) {
    return {...single, approximate:true};
  }
  const gcd = weights.reduce(commonDivisor);
  const target = Math.max(1, Math.ceil((grams - 1e-7) * precision / gcd));
  if (target * packages.length > 2000000) return {...single, approximate:true};
  const units = weights.map(weight => weight / gcd);
  const prices = new Float64Array(target + 1).fill(Infinity);
  const mass = new Float64Array(target + 1);
  const previous = new Int32Array(target + 1);
  const chosen = new Int32Array(target + 1);
  prices[0] = 0;
  for (let from = 0; from < target; from++) {
    if (!Number.isFinite(prices[from])) continue;
    for (let index = 0; index < packages.length; index++) {
      const actual = from + units[index], next = Math.min(target, actual);
      const price = prices[from] + packages[index].price;
      if (price < prices[next] - 1e-7 || Math.abs(price - prices[next]) <= 1e-7 && actual < mass[next]) {
        prices[next] = price;
        mass[next] = actual;
        previous[next] = from;
        chosen[next] = index;
      }
    }
  }
  const counts = new Map();
  for (let position = target; position > 0; position = previous[position]) {
    const index = chosen[position];
    counts.set(index, (counts.get(index) || 0) + 1);
  }
  return packageOffer([...counts].map(([index,packs]) => ({...packages[index],packs})));
}

function offer(s, id, grams, store) {
  const vendors = new Map();
  for (const price of quotes(s,id)) {
    if (store && price.store !== store) continue;
    if (!vendors.has(price.store)) vendors.set(price.store, []);
    vendors.get(price.store).push(price);
  }
  const alternatives = [...vendors.values()].map(packages => mixPackages(packages, grams));
  const best = alternatives.sort(orderOffers)[0] || null;
  if (best && alternatives.some(x => x.approximate)) best.approximate = true;
  return best;
}
function quantities(s,plan=s.plan){let result={};for(const d of plan)for(const e of d.meals){if(e.skip||e.done)continue;let r=recipeBy(s,e.id);if(!r)continue;for(const [id,g] of Object.entries(r.ing)){if(id==='water')continue;result[id]=(result[id]||0)+g*e.scale*(e.people||s.profile.people)}}return result;}
function shopping(s,store){const today=localDate();let need={}, lots=s.stock.filter(x=>x.grams>0 && (!x.expiry||x.expiry>=today)).map(x=>({...x})).sort((a,b)=>(a.expiry||'9999').localeCompare(b.expiry||'9999'));let req=quantities(s);for(const d of [...s.plan].sort((a,b)=>a.date.localeCompare(b.date)))for(const e of d.meals){if(e.skip||e.done)continue;let r=recipeBy(s,e.id);if(!r)continue;for(const [id,g] of Object.entries(r.ing)){if(id==='water')continue;let remain=g*e.scale*(e.people||s.profile.people);for(const l of lots){if(l.food!==id||l.expiry&&l.expiry<d.date)continue;let take=Math.min(remain,l.grams);remain-=take;l.grams-=take;}need[id]=(need[id]||0)+remain;}}
return Object.entries(req).map(([id,g])=>({id,need:g,missing:Math.max(0,need[id]||0),quote:(need[id]||0)>1e-6?offer(s,id,need[id],store):null})).sort((a,b)=>FOODS[a.id].cat.localeCompare(FOODS[b.id].cat,'tr'));}
function marketSummary(s,store){let rows=shopping(s,store).filter(x=>x.missing>1e-6);let known=rows.filter(x=>x.quote);return {total:known.reduce((a,x)=>a+x.quote.total,0),count:known.length,all:rows.length,complete:known.length===rows.length,approximate:known.some(x=>x.quote.approximate),consumed:known.reduce((a,x)=>a+x.missing*x.quote.total/x.quote.totalGrams,0)};}
function generate(s){const today=localDate();let p=effectiveProfile(s), meals=p.snack?MEALS:MEALS.slice(0,3), pool=[...RECIPES,...s.custom].filter(r=>r.meal && hasRecipeNutrition(r) && allowed(r,p)), counts={}, result=[], gaps=[], lots=s.stock.filter(x=>!x.expiry||x.expiry>=today).map(x=>({...x})), available={}, spent=0;
let shares=p.snack?[.25,.30,.33,.12]:[.30,.34,.36];
for(let day=0;day<p.days;day++){let date=datePlus(p.start,day), entries=[];available=activeStock({stock:lots},date);for(let mi=0;mi<meals.length;mi++){let meal=meals[mi], opts=pool.filter(r=>r.meal===meal);if(!opts.length){gaps.push(`${date}: ${meal} için güvenli tarif bulunamadı`);continue;}
let candidates=[];for(const r of opts){const n=nutrition(r), family=familyScales(s,r,shares[mi],n);for(let z=0;z<=(family.length?0:12);z++){let scale=.6+z*.1, v=scaleNutrition(n,scale);let cal=Math.abs(v.k-p.kcal*shares[mi])/(p.kcal*shares[mi]);let pro=Math.max(0,p.protein*shares[mi]-v.p)/(p.protein*shares[mi]);if(family.length){scale=family.reduce((a,b)=>a+b.scale,0)/family.length;v=scaleNutrition(n,scale);cal=Math.abs(v.k-p.kcal*shares[mi])/(p.kcal*shares[mi]);pro=Math.max(0,p.protein*shares[mi]-v.p)/(p.protein*shares[mi]);}let use=0,cost=0,unknown=0,den=0;for(const [id,g] of Object.entries(r.ing)){if(id==='water')continue;let amount=g*scale*p.people;den+=amount;let miss=Math.max(0,amount-(available[id]||0));use+=amount-miss;let q=miss>0 && p.budget>0 ? singlePackage(quotes(s,id),miss) : null;if(q)cost+=miss*q.total/q.totalGrams;else if(miss>0)unknown++;}let score=cal*3+pro*1.7+(counts[r.id]||0)*.28+(entries.some(e=>e.id===r.id)?1:0)-(p.stockFirst?use/Math.max(1,den)*.65:0)-(s.favorites.includes(r.id)?.15:0)+(p.budget>0?(cost/(p.budget/p.days/meals.length))*1.2+unknown*.10:0);candidates.push({r,scale:family.length?scale:Math.round(scale*10)/10,portions:family,score,cost});}}
candidates.sort((a,b)=>a.score-b.score);let best=candidates[0];counts[best.r.id]=(counts[best.r.id]||0)+1;entries.push({meal,id:best.r.id,scale:best.scale,people:p.people,...(best.portions.length?{portions:best.portions}:{})});for(const [id,g] of Object.entries(best.r.ing)){let remain=g*best.scale*p.people;for(const lot of lots.filter(x=>x.food===id&&(!x.expiry||x.expiry>=date)).sort((a,b)=>(a.expiry||'9999').localeCompare(b.expiry||'9999'))){let take=Math.min(remain,lot.grams);lot.grams-=take;remain-=take;}available[id]=Math.max(0,(available[id]||0)-g*best.scale*p.people);}spent+=best.cost;}
result.push({date,meals:entries});}return {plan:result,gaps};}
function dayNutrition(s,d){return sumN(d.meals.filter(e=>!e.skip).map(e=>nutrition(recipeBy(s,e.id),e.scale)));}
function consume(s,e,date=localDate()){let r=recipeBy(s,e.id);if(!r||e.done||e.skip)return;for(const [id,g] of Object.entries(r.ing)){let remain=g*e.scale*(e.people||s.profile.people);let lots=s.stock.filter(x=>x.food===id&&(!x.expiry||x.expiry>=date)).sort((a,b)=>(a.expiry||'9999').localeCompare(b.expiry||'9999'));for(const lot of lots){let take=Math.min(remain,lot.grams);lot.grams-=take;remain-=take;}}s.stock=s.stock.filter(x=>x.grams>1e-6);e.done=true;}

// Family mode: all listed members share a recipe; portion sizes are individual.
function effectiveProfile(s){let p=s.profile,m=s.members||[];if(!m.length)return p;let diets=[p.diet,...m.map(x=>x.diet)];return {...p,people:m.length,kcal:m.reduce((a,x)=>a+x.kcal,0)/m.length,protein:m.reduce((a,x)=>a+x.protein,0)/m.length,diet:diets.includes('vegan')?'vegan':diets.includes('vejetaryen')?'vejetaryen':'hepsi',allergens:[...new Set([...p.allergens,...m.flatMap(x=>x.allergens)])],excluded:[...new Set([...p.excluded,...m.flatMap(x=>x.excluded)])]};}
const scaleNutrition=(base,scale)=>Object.fromEntries(KEYS.map(key=>[key,base[key]*scale]));
function familyScales(s,r,share,base=nutrition(r)){return (s.members||[]).map(m=>{let best=1,score=Infinity;for(let i=6;i<=18;i++){let v=scaleNutrition(base,i/10),d=3*Math.abs(v.k-m.kcal*share)/(m.kcal*share)+1.7*Math.max(0,m.protein*share-v.p)/(m.protein*share);if(d<score){score=d;best=i/10}}return {id:m.id,scale:best};});}
function memberNutrition(s,d,id){return sumN(d.meals.filter(e=>!e.skip).map(e=>nutrition(recipeBy(s,e.id),e.portions?.find(x=>x.id===id)?.scale??e.scale)));}

function planBudget(state) {
  const dates = state.plan.map(day => day.date).sort();
  const first = dates[0], last = dates.at(-1), remaining = marketSummary(state);
  const spent = state.expenses.filter(x => x.date >= first && x.date <= last)
    .reduce((total, x) => total + x.amount, 0);
  const limit = state.profile.budget;
  const knownTotal = remaining.total + spent;
  const status = !limit ? 'none' : Math.round(knownTotal * 100) > Math.round(limit * 100) ? 'over'
    : remaining.complete ? 'within' : 'unknown';
  return {status, limit, spent, knownTotal, remaining};
}

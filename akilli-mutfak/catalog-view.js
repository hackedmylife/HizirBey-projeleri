'use strict';

const cuisineLabels = {hepsi:'Tüm mutfaklar', turkiye:'Türk mutfağı', akdeniz:'Akdeniz mutfağı', dunya:'Dünya mutfakları'};
let cuisineFilter = 'hepsi', recipeLimit = 24, recipeTimeFilter = false;
const photoAtlases = {
  regional: {columns: 4, rows: 3},
  world: {columns: 4, rows: 3},
  ingredients: {columns: 6, rows: 4},
};
const ingredientIllustrations = {
  whiteflour:0, flour:0, riceflour:0, cornstarch:1, tapiocastarch:1, semolina:2,
  bulgur:3, finebulgur:3, firik:3, mungdal:4, yellowpeas:4, toordal:4, lentil:5,
  isot:6, chili:6, driedchili:6, paprika:7, turmeric:7, cumin:8, fennelseed:8,
  cibez:9, collards:9, kale:9, chard:9, cilantro:10, parsley:11, squashblossom:12,
  samphire:13, pepperpaste:14, pomegranate:15, pekmez:16, driedeggplant:17,
  chicken:18, chickenthigh:18, chickenmince:18, chickenwing:18, beef:19, beefchunk:19,
  lamb:19, squid:20, halloumi:21, unsaltedcheese:21, kataifi:22, phyllo:23, wontonwrapper:23,
};

function searchKey(value) {
  return String(value).toLocaleLowerCase('tr').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').trim();
}

function recipeIllustration(recipe) {
  const {category, ing, cuisine, meal, name} = recipe;
  const type = category || meal;
  if (type === 'İçecek') return ['world', 11];
  if (type === 'Tatlı') return ['regional', /revani|namoura|irmik/i.test(name) ? 5 : 11];
  if (type === 'Hamur işi' && /mantı|gyoza|wonton|pierogi|pelmeni|hinkali|jiaozi/.test(searchKey(name))) return ['world', 1];
  if (type === 'Hamur işi' || type === 'Ekmek') return ['regional', 4];
  if (type === 'Salata') return ['regional', 7];
  if (type === 'Meze') return ['regional', 1];
  if (type === 'Çorba') return ['regional', 0];
  if (ing.oats || type === 'Ara öğün') return ['world', 10];
  if (ing.cornwrap) return ['world', 4];
  if (ing.pasta || ing.ricenoodle || ing.eggnoodle || ing.soba || ing.glassnoodle) return ['world', 0];
  if (type === 'Pilav ve makarna' || ing.bulgur) return ['regional', 3];
  if (recipe.diet === 'balık') return ['regional', 6];
  if (ing.redlentil || ing.toordal || ing.mungdal) return ['world', 2];
  if (ing.beans || ing.whitebeancanned || ing.chickpea) return ['regional', 8];
  if (ing.eggplant) return ['regional', 2];
  if (ing.chicken || ing.chickenthigh) return cuisine === 'dunya' ? ['world', 3] : ['regional', 10];
  if (recipe.diet === 'et') return ['world', 7];
  return cuisine === 'dunya' ? ['world', 9] : ['regional', 7];
}

function foodIllustration(id) {
  if (Object.hasOwn(ingredientIllustrations,id)) return ['ingredients', ingredientIllustrations[id]];
  const food = FOODS[id];
  if (food.a?.includes('gluten')) return ['ingredients', 0];
  if (food.cat === 'Bakliyat') return ['ingredients', 5];
  if (food.cat === 'Sebze') return ['ingredients', 9];
  if (foodDiet(id) === 'et') return ['ingredients', 19];
  if (foodDiet(id) === 'balık') return ['ingredients', 20];
  if (foodAllergens(id).includes('süt')) return ['ingredients', 21];
  return ['ingredients', 7];
}

function photoCredit(record, className = '') {
  if (!record) return '';
  return `<small class="photo-credit ${className}">${esc(record.credit ? record.credit + ' · ' : '')}${record.licenseUrl ? `<a href="${esc(record.licenseUrl)}" rel="noreferrer">${esc(record.license)}</a>` : esc(record.license)} · <a href="${esc(record.source)}" rel="noreferrer">Fotoğraf kaynağı</a></small>`;
}

function cataloguePhoto(id, name, [atlas, cell], isIngredient = false) {
  const record = CATALOG_PHOTOS[id];
  const {columns,rows} = photoAtlases[atlas];
  const x = cell % columns * 100 / (columns - 1);
  const y = Math.floor(cell / columns) * 100 / (rows - 1);
  const preview = `<span aria-hidden="true" class="photo-tile atlas-${atlas}" style="background-size:${columns * 100}% ${rows * 100}%;background-position:${x}% ${y}%"></span>`;
  const real = record ? `<img alt="${esc(name)}" src="${esc(record.image)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('uses-example')" onload="this.parentElement.classList.add('photo-loaded')">` : '';
  return `<span class="catalogue-photo${isIngredient ? ' ingredient-photo' : ''}${record ? '' : ' uses-example'}">${preview}${real}<span class="photo-caption">${isIngredient ? 'Örnek görsel' : 'Sunum örneği'}</span></span>`;
}

function resetRecipeResults() {
  recipeLimit = 24;
  renderRecipeCards();
}

function recipeView() {
  const groups = ['hepsi', ...MEALS, 'Çorba', 'Salata', 'Hamur işi', 'Pilav ve makarna', 'Meze', 'Tatlı', 'Ekmek', 'İçecek'];
  return `<div class="toolbar recipe-toolbar">
    <input id="search" type="search" aria-label="Yemek, mutfak ya da malzeme ara" placeholder="Yemek, mutfak ya da malzeme ara" value="${esc(filter)}" oninput="filter=this.value;resetRecipeResults()">
    <select aria-label="Mutfak" onchange="cuisineFilter=this.value;resetRecipeResults()">${Object.entries(cuisineLabels).map(([id,label])=>`<option value="${id}" ${sel(id,cuisineFilter)}>${label}</option>`).join('')}</select>
    <select aria-label="Tarif türü" onchange="mealFilter=this.value;resetRecipeResults()">${groups.map(group=>`<option value="${group}" ${sel(group,mealFilter)}>${group==='hepsi'?'Tüm tarif türleri':group}</option>`).join('')}</select>
    <button class="ghost" onclick="newRecipe()">+ Kendi tarifim</button></div>
    <div class="row section recipe-options">
    <label class="row"><input type="checkbox" ${chk(favOnly)} onchange="favOnly=this.checked;resetRecipeResults()"> Favoriler</label>
    <label class="row"><input type="checkbox" ${chk(stockOnly)} onchange="stockOnly=this.checked;resetRecipeResults()"> Evdeki stokla yapılabilen</label>
    <label class="row"><input type="checkbox" ${chk(recipeTimeFilter)} onchange="recipeTimeFilter=this.checked;resetRecipeResults()"> Profildeki süre sınırı</label></div>
    <div id="recipeCards">${recipeCards()}</div>`;
}

function renderRecipeCards() {
  const result = $('recipeCards');
  if (result) result.innerHTML = recipeCards();
}

function recipeCards() {
  const stock = activeStock(s);
  const profile = effectiveProfile(s);
  const limits = recipeTimeFilter ? profile : {...profile,maxTime:Infinity};
  const words = searchKey(filter).split(/\s+/).filter(Boolean);
  const matches = [...RECIPES, ...s.custom].filter(recipe => {
    if (!allowed(recipe,limits) || favOnly && !s.favorites.includes(recipe.id)) return false;
    if (cuisineFilter !== 'hepsi' && recipe.cuisine !== cuisineFilter) return false;
    if (mealFilter !== 'hepsi' && ![recipe.category,recipe.meal].includes(mealFilter)) return false;
    const ingredients = Object.keys(recipe.ing);
    if (words.length) {
      const terms = searchKey([recipe.name,recipe.origin||'',cuisineLabels[recipe.cuisine]||'',...ingredients.map(id=>FOODS[id].name)].join(' '));
      if (!words.every(word=>terms.includes(word))) return false;
    }
    return !stockOnly || ingredients.every(id=>id==='water'||(stock[id]||0)>=recipe.ing[id]*profile.people);
  });
  if (!matches.length) return '<div class="empty" role="status">Filtrelere uyan tarif bulunamadı.</div>';
  const cards = matches.slice(0,recipeLimit).map(recipe => {
    const hasNutrition = hasRecipeNutrition(recipe);
    const n = hasNutrition ? nutrition(recipe) : null;
    return `<article class="card recipe">${cataloguePhoto(recipe.id,recipe.name,recipeIllustration(recipe))}
      <div class="row between"><span class="badge">${esc(recipe.category||recipe.meal)}</span>
      <button class="ghost tiny" onclick="favorite('${recipe.id}')" aria-label="Favori" aria-pressed="${s.favorites.includes(recipe.id)}">${s.favorites.includes(recipe.id)?'♥':'♡'}</button></div>
      <h3>${esc(recipe.name)}</h3>${recipe.origin?`<div class="sub">${esc(recipe.origin)}</div>`:''}
      <div class="sub">${recipe.min} dk${n?` · ${fmt(n.k)} kcal · ${fmt(n.p,1)} g protein`:' · Besin referansı kısmi'}</div>
      <button class="btn" onclick="showRecipe('${recipe.id}',1,${profile.people})">Tarifi aç</button></article>`;
  }).join('');
  return `<p class="sub" role="status">${Math.min(recipeLimit,matches.length)} / ${matches.length} tarif</p>
    <div class="grid">${cards}</div>${matches.length>recipeLimit?'<div class="section"><button class="ghost" onclick="recipeLimit+=24;renderRecipeCards()">Daha fazla tarif göster</button></div>':''}`;
}

const showRecipeWithoutMedia = showRecipe;
showRecipe = function(id,scale=1,people=1) {
  showRecipeWithoutMedia(id,scale,people);
  const recipe = modalRecipe;
  const record = CATALOG_PHOTOS[id];
  const detail = $('modalbody');
  detail.insertAdjacentHTML('afterbegin',`<div class="detail-photo">${cataloguePhoto(id,recipe.name,recipeIllustration(recipe))}${photoCredit(record)}</div>`);
  if (recipe.origin) detail.querySelector('h2').insertAdjacentHTML('afterend',`<p class="sub">${esc(recipe.origin)}</p>`);
  const slug = recipe.name.split(' · ')[0] + ' tarifi';
  const search = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(slug);
  detail.insertAdjacentHTML('beforeend',`<section class="section recipe-video"><h3>Tarif videosu</h3>
    <div id="recipe-video-content"></div><a class="ghost btn" href="${esc(search)}" rel="noreferrer">YouTube’da bu tarifi ara</a></section>`);
  loadRecipeVideo(recipe);
};

const refreshRecipeWithoutPhotos = refreshRecipe;
refreshRecipe = function() {
  refreshRecipeWithoutPhotos();
  const detail = $('recipeDetail');
  for (const [index,id] of Object.keys(modalRecipe.ing).entries()) {
    const row = detail.querySelectorAll('label.listitem')[index];
    if (!row) continue;
    const key = 'food-' + id;
    row.querySelector('input').insertAdjacentHTML('afterend',cataloguePhoto(key,FOODS[id].name,foodIllustration(id),true));
    if (CATALOG_PHOTOS[key]) row.insertAdjacentHTML('afterend',photoCredit(CATALOG_PHOTOS[key],'ingredient-credit'));
  }
  if (!hasRecipeNutrition(modalRecipe)) {
    detail.querySelector('.grid')?.insertAdjacentHTML('afterend','<p class="sub">Bazı malzemelerin besin kaydı eksik. Değerler bilinen malzemelerin toplamıdır.</p>');
  }
};

async function loadRecipeVideo(recipe) {
  const result = $('recipe-video-content');
  if (!result) return;
  const curated = typeof CURATED_VIDEOS === 'undefined' ? null : CURATED_VIDEOS[recipe.id];
  try {
    const video = curated || (connected.video && recipe.cuisine ? (await connectedFetch('/api/video',{recipe:recipe.id})).video : null);
    if (modalRecipe?.id !== recipe.id || result !== $('recipe-video-content') || !/^[\w-]{11}$/.test(video?.id || '')) return;
    const url = 'https://www.youtube.com/watch?v=' + video.id;
    result.innerHTML = `<p><a class="btn" href="${url}" rel="noreferrer">${esc(video.title || 'Eşleşen videoyu aç')}</a></p>`;
  } catch {}
}

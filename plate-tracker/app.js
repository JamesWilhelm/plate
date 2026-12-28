/* Plate — UI. Vanilla JS, no build step. Depends on core.js (window.PlateCore). */
{
  const C = window.PlateCore;
  const KEY = 'plate.v1';
  const CACHE_KEY = 'plate.off.v1';
  // Self-hosted copies use the bundled file; the Claude preview loads the same version from unpkg.
  const SCANNER_SRC = () => inClaude() ? 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js' : 'vendor/html5-qrcode.min.js';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d) => C.round(n, d || 0).toLocaleString(undefined, { maximumFractionDigits: d || 0 });
  const g = (n) => fmt(n, Math.abs(n) < 10 && n % 1 ? 1 : 0);
  const todayKey = () => C.dateKey(new Date());
  const inClaude = () => !!(window.claude && typeof window.claude.use === 'function');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const mealLabel = (id) => (C.MEALS.find(m => m.id === id) || C.MEALS[3]).label;

  /* ---------------- storage ---------------- */
  let storageOK = true;
  function readLS(k) { try { return localStorage.getItem(k); } catch (e) { storageOK = false; return null; } }
  function writeLS(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { storageOK = false; return false; } }

  function freshState(withSamples) {
    const s = { version: 1, goals: { ...C.DEFAULT_GOALS }, log: {}, recents: [], favorites: [] };
    if (withSamples) {
      const t = todayKey(), now = Date.now();
      const samples = [
        { meal: 'breakfast', name: 'Greek yogurt with berries', brand: '', servingLabel: '1 bowl', calories: 180, protein: 17, carbs: 22, fat: 3, servings: 1 },
        { meal: 'breakfast', name: 'Coffee with milk', brand: '', servingLabel: '1 mug', calories: 40, protein: 2, carbs: 3, fat: 2, servings: 1 },
        { meal: 'lunch', name: 'Chicken burrito bowl', brand: '', servingLabel: '1 bowl', calories: 650, protein: 42, carbs: 68, fat: 20, servings: 1 },
        { meal: 'snacks', name: 'Apple', brand: '', servingLabel: '1 medium', calories: 95, protein: 0.5, carbs: 25, fat: 0.3, servings: 1 }
      ];
      s.log[t] = samples.map((e, i) => ({ ...e, id: uid(), createdAt: now + i, sample: true }));
      s.log[t].forEach(e => { s.recents = C.pushRecent(s.recents, e); s.recents[0].sample = true; });
    }
    return s;
  }
  function loadState() {
    const raw = readLS(KEY);
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (s && typeof s === 'object' && s.log) {
          s.goals = { ...C.DEFAULT_GOALS, ...(s.goals || {}) };
          s.recents = Array.isArray(s.recents) ? s.recents : [];
          s.favorites = Array.isArray(s.favorites) ? s.favorites : [];
          return s;
        }
      } catch (e) { /* fall through to fresh */ }
    }
    return freshState(true);
  }
  let S = loadState();
  function save() {
    if (!writeLS(KEY, JSON.stringify(S))) toast('Couldn’t save. This browser is blocking storage.');
  }
  function offCache() { try { return JSON.parse(readLS(CACHE_KEY) || '{}'); } catch (e) { return {}; } }
  function offCachePut(code, product) {
    const c = offCache(); c[code] = { product, at: Date.now() };
    const keys = Object.keys(c).sort((a, b) => c[b].at - c[a].at).slice(0, 200);
    const out = {}; keys.forEach(k => { out[k] = c[k]; });
    writeLS(CACHE_KEY, JSON.stringify(out));
  }

  /* ---------------- ui state ---------------- */
  const ui = { tab: 'today', day: todayKey(), sheet: null, scanBasis: null, scanServings: 1, scanMeal: null, scanProduct: null };

  function dayEntries(k) { return S.log[k] || []; }
  function setDayEntries(k, list) { if (list.length) S.log[k] = list; else delete S.log[k]; }
  const isFav = (f) => S.favorites.some(x => C.foodKey(x) === C.foodKey(f));
  function toggleFav(f, on) {
    const k = C.foodKey(f);
    S.favorites = S.favorites.filter(x => C.foodKey(x) !== k);
    if (on) S.favorites.unshift({ ...C.toTemplate(f), id: uid() });
  }

  /* ---------------- navigation ---------------- */
  function go(tab) {
    if (ui.tab === 'scan' && tab !== 'scan') stopCamera();
    ui.tab = tab;
    document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('hidden', el.id !== 'tab-' + tab));
    document.querySelectorAll('.navbtn').forEach(b => {
      const on = b.dataset.go === tab;
      b.classList.toggle('text-accent', on); b.classList.toggle('text-muted', !on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    $('fab').classList.toggle('hidden', tab !== 'today');
    if (tab === 'today') renderToday();
    if (tab === 'history') { renderHistory(); renderBackupNote(); }
    if (tab === 'settings') renderSettings();
    window.scrollTo(0, 0);
  }

  /* ---------------- TODAY ---------------- */
  function renderToday() {
    const t = todayKey();
    const days = [C.addDays(ui.day, -1), ui.day, C.addDays(ui.day, 1)];
    $('daySeg').innerHTML = days.map((d, i) =>
      `<button data-day="${d}" aria-pressed="${i === 1}">${esc(C.dayLabel(d, t))}</button>`).join('');
    document.querySelector('#tab-today h1').textContent = C.dayLabel(ui.day, t);

    const entries = dayEntries(ui.day);
    const tot = C.sumTotals(entries);
    const goals = S.goals;
    const left = C.remaining(goals.calories, tot.calories);
    const over = left < 0;
    const circ = 2 * Math.PI * 52;
    const frac = goals.calories > 0 ? Math.min(tot.calories / goals.calories, 1) : (tot.calories > 0 ? 1 : 0);
    const ring = $('ringVal');
    ring.style.strokeDashoffset = String(circ * (1 - frac));
    ring.setAttribute('stroke', over ? 'var(--bad)' : 'var(--good)');
    $('remainNum').textContent = fmt(Math.abs(left));
    $('remainNum').style.color = over ? 'var(--bad)' : '';
    $('remainLbl').textContent = over ? 'Over budget' : 'Remaining';
    $('eqBudget').textContent = fmt(goals.calories);
    $('eqFood').textContent = fmt(tot.calories);
    $('eqLeft').textContent = fmt(left);
    $('eqLeft').style.color = over ? 'var(--bad)' : '';

    const macros = [['Protein', 'protein', 'pro'], ['Carbs', 'carbs', 'carb'], ['Fat', 'fat', 'fat']];
    $('macroBars').innerHTML = macros.map(([lab, k, col]) => {
      const target = C.num(goals[k]) || 0, val = tot[k];
      const pct = target > 0 ? Math.min(100, val / target * 100) : 0;
      const overM = target > 0 && val > target;
      return `<div>
        <div class="flex justify-between text-[14px] tabular"><span class="font-medium">${lab}</span>
          <span class="${overM ? 'text-bad' : 'text-muted'}"><b class="text-ink font-semibold">${g(val)}</b> / ${g(target)} g</span></div>
        <div class="bar mt-1 h-2 rounded-full bg-fill overflow-hidden" role="progressbar" aria-label="${lab}" aria-valuemin="0" aria-valuemax="${C.round(target)}" aria-valuenow="${C.round(val)}"><i style="width:${pct}%;background:var(--${col})"></i></div>
      </div>`;
    }).join('');

    $('meals').innerHTML = C.MEALS.map(m => {
      const list = entries.filter(e => e.meal === m.id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const mt = C.sumTotals(list);
      const rows = list.map(e => {
        const et = C.entryTotals(e);
        const sub = [e.brand, (C.round(e.servings, 2) !== 1 ? fmt(e.servings, 2) + ' × ' : '') + (e.servingLabel || 'serving')].filter(Boolean).join(' · ');
        return `<button class="row w-full text-left flex items-center gap-3 px-4 py-3 min-h-[56px]" data-edit="${esc(e.id)}">
          <div class="flex-1 min-w-0">
            <div class="truncate">${esc(e.name)}</div>
            <div class="text-[13px] text-muted truncate">${esc(sub)}</div>
          </div>
          <div class="text-right shrink-0 tabular">
            <div class="font-medium">${fmt(et.calories)}</div>
            <div class="text-[12px] text-muted"><span style="color:var(--pro)">P</span> ${g(et.protein)} <span style="color:var(--carb)">C</span> ${g(et.carbs)} <span style="color:var(--fat)">F</span> ${g(et.fat)}</div>
          </div>
        </button>`;
      }).join('');
      return `<div>
        <div class="flex items-end justify-between px-1 mb-2">
          <h2 class="text-[22px] font-bold">${m.label}</h2>
          <span class="text-[15px] text-muted tabular">${list.length ? fmt(mt.calories) + ' cal' : ''}</span>
        </div>
        <div class="rounded-[22px] bg-card overflow-hidden">
          ${rows}
          <button class="row w-full text-left flex items-center gap-2 px-4 min-h-[50px] text-accent font-medium" data-add="${m.id}">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M10 1a9 9 0 1 0 0 18A9 9 0 0 0 10 1Zm.9 4.5v3.6h3.6v1.8h-3.6v3.6H9.1v-3.6H5.5V9.1h3.6V5.5h1.8Z"/></svg>
            Add to ${m.label}</button>
        </div>
      </div>`;
    }).join('');

    const hasSamples = Object.values(S.log).some(list => list.some(e => e.sample));
    $('sampleNote').classList.toggle('hidden', !hasSamples);
  }

  /* ---------------- add / edit sheet ---------------- */
  // opts: {mode:'add'|'edit', meal, entryId, prefill, view:'new'|'recent'|'fav', draft}
  function openSheet(opts) {
    ui.sheet = { view: 'new', ...opts };
    if (!ui.sheet.meal) ui.sheet.meal = C.defaultMeal(new Date());
    renderSheet();
    $('sheetWrap').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => { const f = $('fName'); if (f && !f.value) f.focus(); }, 300);
  }
  function closeSheet() {
    ui.sheet = null;
    $('sheetWrap').classList.add('hidden');
    document.body.style.overflow = '';
  }
  function currentEntry() {
    return ui.sheet && ui.sheet.mode === 'edit' ? dayEntries(ui.day).find(e => e.id === ui.sheet.entryId) : null;
  }
  function readForm() {
    if (!$('foodForm')) return null;
    return {
      name: $('fName').value, brand: $('fBrand').value, calories: $('fCal').value, protein: $('fPro').value,
      carbs: $('fCarb').value, fat: $('fFat').value, servingLabel: $('fServ').value, servings: $('fQty').value,
      fav: $('fFav').checked, barcode: $('fBarcode').value
    };
  }
  function renderSheet() {
    const sh = ui.sheet; if (!sh) return;
    const editing = sh.mode === 'edit';
    const entry = currentEntry();
    $('sheetTitle').textContent = editing ? 'Edit food' : 'Add food';
    $('sheetSave').textContent = editing ? 'Save' : 'Add';
    $('sheetSave').classList.toggle('invisible', sh.view !== 'new');

    const mealSeg = `<div class="seg mt-1" role="group" aria-label="Meal">${C.MEALS.map(m =>
      `<button type="button" data-meal="${m.id}" aria-pressed="${sh.meal === m.id}">${m.label}</button>`).join('')}</div>`;
    const viewSeg = editing ? '' : `<div class="seg mb-3" role="tablist" aria-label="Add from">${[['new', 'Quick add'], ['recent', 'Recent'], ['fav', 'Favorites']].map(([k, l]) =>
      `<button type="button" role="tab" data-view="${k}" aria-pressed="${sh.view === k}">${l}</button>`).join('')}</div>`;

    let body = '';
    if (sh.view === 'new') {
      const src = sh.draft || entry || sh.prefill || {};
      const v = (k, d) => esc(src[k] ?? d ?? '');
      const favOn = sh.draft ? sh.draft.fav : (entry ? isFav(entry) : !!(sh.prefill && sh.prefill.fav));
      body = `<form id="foodForm" class="space-y-4 pb-4" autocomplete="off" novalidate>
        <input type="hidden" id="fBarcode" value="${v('barcode')}">
        <div class="rounded-2xl bg-card p-3 space-y-3">
          <label class="block"><span class="text-[13px] text-muted px-1">Food name</span>
            <input id="fName" class="field mt-1" required maxlength="120" placeholder="e.g. Turkey sandwich" value="${v('name')}"></label>
          <label class="block"><span class="text-[13px] text-muted px-1">Brand (optional)</span>
            <input id="fBrand" class="field mt-1" maxlength="80" value="${v('brand')}"></label>
        </div>
        <div class="rounded-2xl bg-card p-3">
          <div class="text-[13px] text-muted px-1 mb-2">Nutrition for one serving</div>
          <label class="block"><span class="sr-only">Calories</span>
            <div class="flex items-center gap-2"><input id="fCal" class="field tabular text-[22px] font-semibold" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="${v('calories')}"><span class="text-muted w-10">cal</span></div></label>
          <div class="grid grid-cols-3 gap-2 mt-3">
            ${[['fPro', 'protein', 'Protein', 'pro'], ['fCarb', 'carbs', 'Carbs', 'carb'], ['fFat', 'fat', 'Fat', 'fat']].map(([id, k, lab, col]) =>
              `<label class="block"><span class="text-[13px] px-1" style="color:var(--${col})">${lab} g</span>
                <input id="${id}" class="field mt-1 tabular" type="number" inputmode="decimal" min="0" step="any" placeholder="0" value="${v(k)}"></label>`).join('')}
          </div>
          <p id="fMacroHint" class="text-[13px] text-muted mt-2 px-1"></p>
          <label class="block mt-3"><span class="text-[13px] text-muted px-1">Serving size (optional)</span>
            <input id="fServ" class="field mt-1" maxlength="40" placeholder="e.g. 1 cup, 30 g" value="${v('servingLabel')}"></label>
        </div>
        <div class="rounded-2xl bg-card p-3">
          <div class="flex items-center justify-between gap-3">
            <span>Servings</span>
            <div class="flex items-center gap-1">
              <button type="button" class="w-11 h-11 rounded-full bg-fill text-[22px] leading-none" data-step="-0.5" aria-label="Fewer servings">−</button>
              <label class="sr-only" for="fQty">Servings</label>
              <input id="fQty" class="w-16 text-center bg-transparent tabular text-[19px] font-semibold" type="number" inputmode="decimal" min="0.01" step="any" value="${v('servings', 1)}">
              <button type="button" class="w-11 h-11 rounded-full bg-fill text-[22px] leading-none" data-step="0.5" aria-label="More servings">+</button>
            </div>
          </div>
          <div class="mt-3">${mealSeg}</div>
          <p id="fTotal" class="mt-3 text-[15px] tabular text-center"></p>
        </div>
        <label class="rounded-2xl bg-card px-4 min-h-[52px] flex items-center justify-between gap-3">
          <span>Save to favorites</span>
          <input id="fFav" type="checkbox" class="w-6 h-6 accent-[var(--good)]" ${favOn ? 'checked' : ''}>
        </label>
        <p id="fErr" class="text-bad text-[15px] px-1 hidden" role="alert"></p>
        ${editing ? `<button type="button" id="fDelete" class="w-full rounded-2xl bg-card min-h-[52px] text-bad font-medium">Delete from ${esc(mealLabel(entry ? entry.meal : sh.meal))}</button>` : ''}
        <button class="w-full rounded-2xl bg-accent text-white font-semibold min-h-[52px]">${editing ? 'Save changes' : 'Add to ' + esc(mealLabel(sh.meal))}</button>
      </form>`;
    } else {
      const list = sh.view === 'recent' ? S.recents : S.favorites;
      const q = (sh.q || '').trim().toLowerCase();
      const shown = list.filter(f => !q || (f.name + ' ' + (f.brand || '')).toLowerCase().includes(q));
      const empty = sh.view === 'recent'
        ? 'Foods you log show up here so you can add them again with one tap.'
        : 'Turn on “Save to favorites” when adding a food and it will live here.';
      body = `<div class="pb-4">
        <div class="mb-3">${mealSeg}</div>
        <label class="sr-only" for="listSearch">Search</label>
        <input id="listSearch" class="field mb-3" type="search" placeholder="Search ${sh.view === 'recent' ? 'recent foods' : 'favorites'}" value="${esc(sh.q || '')}">
        <div class="rounded-2xl bg-card overflow-hidden">
          ${shown.length ? shown.map((f, i) => {
            const idx = list.indexOf(f);
            return `<div class="row flex items-center gap-2 pl-4 pr-2 min-h-[60px]">
              <button class="flex-1 min-w-0 text-left py-2" data-pick="${idx}">
                <div class="truncate">${esc(f.name)}</div>
                <div class="text-[13px] text-muted truncate tabular">${esc([f.brand, f.servingLabel].filter(Boolean).join(' · '))}${f.brand || f.servingLabel ? ' · ' : ''}${fmt(f.calories)} cal · P ${g(f.protein)} C ${g(f.carbs)} F ${g(f.fat)}</div>
              </button>
              ${sh.view === 'fav' ? `<button class="w-11 h-11 grid place-items-center text-muted" data-unfav="${idx}" aria-label="Remove ${esc(f.name)} from favorites">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg></button>` : ''}
              <button class="w-11 h-11 grid place-items-center text-accent" data-quick="${idx}" aria-label="Add ${esc(f.name)} to ${mealLabel(sh.meal)}">
                <svg width="26" height="26" viewBox="0 0 20 20" fill="currentColor"><path d="M10 1a9 9 0 1 0 0 18A9 9 0 0 0 10 1Zm.9 4.5v3.6h3.6v1.8h-3.6v3.6H9.1v-3.6H5.5V9.1h3.6V5.5h1.8Z"/></svg></button>
            </div>`;
          }).join('') : `<p class="p-5 text-center text-muted text-[15px]">${q ? 'No matches.' : empty}</p>`}
        </div>
        <p class="text-[13px] text-muted mt-2 px-1">Tap ⊕ to add one serving to ${mealLabel(sh.meal)}. Tap the name to change servings first.</p>
      </div>`;
    }
    $('sheetBody').innerHTML = viewSeg + body;
    if (sh.view === 'new') updateFormTotals();
    sh.draft = null;
  }
  function updateFormTotals() {
    const f = readForm(); if (!f) return;
    const qty = C.num(f.servings) || 0;
    const e = { calories: f.calories, protein: f.protein, carbs: f.carbs, fat: f.fat, servings: qty };
    const t = C.entryTotals(e);
    $('fTotal').innerHTML = `<b>${fmt(t.calories)} cal</b> <span class="text-muted">· P ${g(t.protein)} g · C ${g(t.carbs)} g · F ${g(t.fat)} g</span>`;
    const mk = C.macroCalories(f.protein, f.carbs, f.fat);
    const cal = C.num(f.calories);
    const hint = $('fMacroHint');
    if (mk > 0 && cal === null) hint.innerHTML = `Macros add up to about ${fmt(mk)} cal. <button type="button" class="text-accent font-medium" id="useMk">Use ${fmt(mk)}</button>`;
    else if (mk > 0 && cal > 0 && Math.abs(mk - cal) > Math.max(25, cal * 0.2)) hint.textContent = `Macros add up to about ${fmt(mk)} cal, which differs from ${fmt(cal)}. Labels round, so small gaps are normal.`;
    else hint.textContent = '';
  }
  function submitForm() {
    const f = readForm(); const err = $('fErr');
    const name = f.name.trim(); const cal = C.num(f.calories); const qty = C.num(f.servings);
    const bad = (m) => { err.textContent = m; err.classList.remove('hidden'); };
    if (!name) return bad('Give the food a name.');
    if (cal === null || cal < 0) return bad('Enter the calories for one serving.');
    if (!qty || qty <= 0) return bad('Servings must be more than zero.');
    for (const k of ['protein', 'carbs', 'fat']) { const n = C.num(f[k]); if (n !== null && n < 0) return bad('Macros can’t be negative.'); }
    const data = {
      name, brand: f.brand.trim(), servingLabel: f.servingLabel.trim(), calories: C.round(cal, 1),
      protein: C.round(C.num(f.protein) || 0, 1), carbs: C.round(C.num(f.carbs) || 0, 1), fat: C.round(C.num(f.fat) || 0, 1),
      servings: C.round(qty, 2), barcode: f.barcode || '', meal: ui.sheet.meal
    };
    const list = dayEntries(ui.day).slice();
    if (ui.sheet.mode === 'edit') {
      const i = list.findIndex(e => e.id === ui.sheet.entryId);
      if (i < 0) { closeSheet(); return; }
      const old = list[i];
      if (isFav(old) && C.foodKey(old) !== C.foodKey(data)) toggleFav(old, false);
      list[i] = { ...old, ...data, sample: false };
      setDayEntries(ui.day, list);
      toggleFav(data, f.fav);
      save(); closeSheet(); renderToday(); toast('Saved');
    } else {
      logFood(data, data.meal, data.servings, f.fav);
      closeSheet();
    }
  }
  function logFood(food, meal, servings, fav) {
    const entry = { ...C.toTemplate(food), servingLabel: food.servingLabel || '', id: uid(), meal, servings: C.round(servings, 2), createdAt: Date.now() };
    const day = ui.day;
    setDayEntries(day, dayEntries(day).concat(entry));
    S.recents = C.pushRecent(S.recents, entry);
    if (fav !== undefined) { if (fav) toggleFav(entry, true); }
    save();
    if (ui.tab === 'today') renderToday();
    toast(`Added ${food.name} to ${mealLabel(meal)}`, () => {
      setDayEntries(day, dayEntries(day).filter(e => e.id !== entry.id));
      save(); if (ui.tab === 'today') renderToday();
    });
  }
  function deleteEntry() {
    const e = currentEntry(); if (!e) return;
    const day = ui.day; const before = dayEntries(day).slice();
    setDayEntries(day, before.filter(x => x.id !== e.id));
    save(); closeSheet(); renderToday();
    toast(`Deleted ${e.name}`, () => { setDayEntries(day, before); save(); renderToday(); });
  }

  /* ---------------- toast & confirm ---------------- */
  let toastTimer;
  function toast(msg, undo) {
    const el = $('toast');
    el.innerHTML = `<div class="toast-in pointer-events-auto max-w-md w-full flex items-center gap-3 rounded-2xl px-4 min-h-[50px] text-[15px] shadow-lg" style="background:var(--ink);color:var(--bg)">
      <span class="flex-1 min-w-0 truncate"></span>${undo ? '<button class="font-semibold min-h-[44px] px-1" style="color:var(--good)">Undo</button>' : ''}</div>`;
    el.querySelector('span').textContent = msg;
    if (undo) el.querySelector('button').onclick = () => { undo(); el.innerHTML = ''; };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.innerHTML = ''; }, undo ? 5000 : 2200);
  }
  function confirmBox(title, text, yes, onYes) {
    $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('confirmYes').textContent = yes;
    $('confirmWrap').classList.remove('hidden');
    $('confirmYes').focus();
    $('confirmYes').onclick = () => { $('confirmWrap').classList.add('hidden'); onYes(); };
    $('confirmNo').onclick = () => $('confirmWrap').classList.add('hidden');
  }

  /* ---------------- SCAN ---------------- */
  let stream = null, detectTimer = null, html5 = null, scanning = false;
  function camUI(state, msg) {
    const live = state === 'live';
    $('camIdle').classList.toggle('hidden', live);
    $('camAim').classList.toggle('hidden', !live);
    $('camStop').classList.toggle('hidden', !live);
    if (!live) { $('camVideo').classList.add('hidden'); $('reader').classList.add('hidden'); }
    if (msg) $('camMsg').textContent = msg;
    $('camStart').textContent = state === 'starting' ? 'Starting…' : 'Start camera';
    $('camStart').disabled = state === 'starting';
  }
  function camError(e) {
    const name = e && (e.name || '');
    let msg = 'The camera couldn’t start. Type the barcode number below instead.';
    if (name === 'NotAllowedError' || name === 'SecurityError') msg = inClaude()
      ? 'The camera isn’t available in this preview. Type the barcode below, or use the self-hosted copy.'
      : 'Camera access was declined. Allow it in your browser settings, or type the barcode below.';
    else if (name === 'NotFoundError' || name === 'OverconstrainedError') msg = 'No camera was found. Type the barcode number below.';
    else if (name === 'NoScanner') msg = 'The scanner couldn’t load (are you offline?). Type the barcode number below.';
    stopCamera(); camUI('idle', msg);
  }
  async function startCamera() {
    if (scanning) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return camError({ name: 'NotFoundError' });
    camUI('starting');
    scanning = true;
    try {
      let native = false;
      if ('BarcodeDetector' in window) {
        try {
          const fm = await window.BarcodeDetector.getSupportedFormats();
          native = ['ean_13', 'upc_a'].some(f => fm.includes(f));
        } catch (e) { native = false; }
      }
      if (native) await startNative(); else await startHtml5();
    } catch (e) { scanning = false; camError(e); }
  }
  async function startNative() {
    const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    const v = $('camVideo'); v.srcObject = stream; v.classList.remove('hidden');
    await v.play();
    camUI('live');
    const tick = async () => {
      if (!scanning) return;
      try {
        const codes = await det.detect(v);
        const hit = codes.find(c => C.validBarcode(C.cleanBarcode(c.rawValue)));
        if (hit) return onCode(C.cleanBarcode(hit.rawValue));
      } catch (e) { /* frame not ready */ }
      detectTimer = setTimeout(tick, 200);
    };
    tick();
  }
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (window.Html5Qrcode) return res();
      const s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = () => res(); s.onerror = () => rej({ name: 'NoScanner' });
      document.head.appendChild(s);
    });
  }
  async function startHtml5() {
    await loadScript(SCANNER_SRC());
    if (!scanning) return;
    const F = window.Html5QrcodeSupportedFormats;
    $('reader').classList.remove('hidden');
    html5 = new window.Html5Qrcode('reader', {
      verbose: false, useBarCodeDetectorIfSupported: true,
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128]
    });
    await html5.start({ facingMode: 'environment' },
      { fps: 10, qrbox: (w, h) => ({ width: Math.floor(w * 0.76), height: Math.floor(h * 0.36) }) },
      (text) => { const c = C.cleanBarcode(text); if (C.validBarcode(c)) onCode(c); },
      () => { });
    camUI('live');
  }
  function stopCamera() {
    scanning = false;
    clearTimeout(detectTimer);
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    const v = $('camVideo'); if (v) v.srcObject = null;
    if (html5) { const h = html5; html5 = null; h.stop().catch(() => { }).finally(() => { try { h.clear(); } catch (e) { } }); }
    camUI('idle');
  }
  function onCode(code) {
    stopCamera();
    if (navigator.vibrate) navigator.vibrate(40);
    $('manualCode').value = code;
    lookup(code);
  }

  let lookupSeq = 0;
  async function lookup(raw) {
    const code = C.cleanBarcode(raw);
    const box = $('scanResult');
    if (!C.validBarcode(code)) return showScanMsg('That doesn’t look like a barcode. Barcodes are 8 to 14 digits.', null);
    const seq = ++lookupSeq;
    const cached = offCache()[code];
    if (cached) return showProduct(cached.product);
    box.innerHTML = `<div class="rounded-[22px] bg-card p-5 text-center text-muted" role="status">Looking up ${esc(code)}…</div>`;
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 12000);
    let json = null, status = 0;
    try {
      const res = await fetch(C.offUrl(code), { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      status = res.status;
      json = await res.json().catch(() => null);
    } catch (e) {
      clearTimeout(timer);
      if (seq !== lookupSeq) return;
      const timeout = e && e.name === 'AbortError';
      const msg = inClaude()
        ? 'Product lookups can’t run inside this Claude preview, which blocks connections to other sites. They work in the self-hosted copy. You can still add this food by hand.'
        : timeout ? 'Open Food Facts took too long to answer. Try again, or add the food by hand.'
          : (navigator.onLine === false ? 'You’re offline. Connect and try again, or add the food by hand.' : 'Couldn’t reach Open Food Facts. Try again, or add the food by hand.');
      return showScanMsg(msg, code, true);
    }
    clearTimeout(timer);
    if (seq !== lookupSeq) return;
    if (!json && status >= 500) return showScanMsg('Open Food Facts is having trouble right now. Try again in a minute, or add the food by hand.', code, true);
    const r = C.parseOFF(json || { status: 0 }, code);
    if (!r.ok) return showScanMsg(r.error === 'notfound'
      ? `No product found for ${code}. Many store brands aren’t in Open Food Facts yet.`
      : 'The product data couldn’t be read. Add the food by hand.', code);
    offCachePut(code, r.product);
    showProduct(r.product);
  }
  function showScanMsg(msg, code, retry) {
    $('scanResult').innerHTML = `<div class="rounded-[22px] bg-card p-5">
      <p class="text-[16px]"></p>
      <div class="mt-4 flex flex-wrap gap-2">
        ${code ? '<button id="scanManual" class="bg-accent text-white font-semibold rounded-xl px-5 min-h-[44px]">Add by hand</button>' : ''}
        ${retry ? '<button id="scanRetry" class="bg-fill font-semibold rounded-xl px-5 min-h-[44px]">Try again</button>' : ''}
      </div></div>`;
    $('scanResult').querySelector('p').textContent = msg;
    if (code) $('scanManual').onclick = () => openSheet({ mode: 'add', view: 'new', prefill: { barcode: code, servings: 1 } });
    if (retry) $('scanRetry').onclick = () => lookup(code);
  }
  function showProduct(p) {
    ui.scanProduct = p;
    ui.scanBasis = p.bases[0] ? p.bases[0].key : null;
    ui.scanServings = 1;
    ui.scanMeal = ui.scanMeal || C.defaultMeal(new Date());
    renderProduct();
  }
  function renderProduct() {
    const p = ui.scanProduct; if (!p) return;
    const b = p.bases.find(x => x.key === ui.scanBasis);
    const head = `<div class="flex items-start justify-between gap-3">
      <div class="min-w-0"><h2 class="text-[20px] font-semibold leading-snug" data-t="name"></h2>
        <p class="text-[15px] text-muted" data-t="sub"></p></div>
      <span class="text-[12px] text-muted tabular shrink-0 pt-1">${esc(p.barcode)}</span></div>`;
    if (!b) {
      $('scanResult').innerHTML = `<div class="rounded-[22px] bg-card p-5">${head}
        <p class="mt-3 text-[15px]" style="color:var(--warn)">Open Food Facts has this product but no nutrition numbers for it. Add them from the label.</p>
        <button id="scanManual" class="mt-4 bg-accent text-white font-semibold rounded-xl px-5 min-h-[44px]">Add by hand</button></div>`;
      fillHead(p);
      $('scanManual').onclick = () => openSheet({ mode: 'add', view: 'new', prefill: { name: p.nameMissing ? '' : p.name, brand: p.brand, barcode: p.barcode, servingLabel: p.servingSize, servings: 1 } });
      return;
    }
    const q = ui.scanServings;
    const tot = C.entryTotals({ ...b, servings: q });
    const notes = [];
    if (b.missing.length) notes.push(`${b.missing.join(', ')} ${b.missing.length > 1 ? 'aren’t' : 'isn’t'} listed, so ${b.missing.length > 1 ? 'they count' : 'it counts'} as 0. Tap Edit details to fill in from the label.`);
    if (p.nameMissing) notes.push('This product has no name in the database.');
    $('scanResult').innerHTML = `<div class="rounded-[22px] bg-card p-5">
      ${head}
      ${p.bases.length > 1 ? `<div class="seg mt-4" role="group" aria-label="Nutrition basis">${p.bases.map(x =>
        `<button type="button" data-basis="${x.key}" aria-pressed="${x.key === b.key}">${esc(x.label)}</button>`).join('')}</div>`
        : `<p class="mt-3 text-[14px] text-muted">Per ${esc(b.label)}${b.key === '100g' ? ' (no serving size listed)' : ''}</p>`}
      <div class="mt-4 grid grid-cols-4 gap-2 text-center">
        <div class="rounded-xl bg-fill py-3"><div class="text-[22px] font-bold tabular">${fmt(tot.calories)}</div><div class="text-[12px] text-muted">cal</div></div>
        <div class="rounded-xl bg-fill py-3"><div class="text-[18px] font-semibold tabular">${g(tot.protein)}</div><div class="text-[12px]" style="color:var(--pro)">Protein g</div></div>
        <div class="rounded-xl bg-fill py-3"><div class="text-[18px] font-semibold tabular">${g(tot.carbs)}</div><div class="text-[12px]" style="color:var(--carb)">Carbs g</div></div>
        <div class="rounded-xl bg-fill py-3"><div class="text-[18px] font-semibold tabular">${g(tot.fat)}</div><div class="text-[12px]" style="color:var(--fat)">Fat g</div></div>
      </div>
      ${notes.length ? `<p class="mt-3 text-[14px]" style="color:var(--warn)">${notes.map(esc).join(' ')}</p>` : ''}
      <div class="mt-4 flex items-center justify-between gap-3">
        <span>${b.key === '100g' ? 'Amount (× 100 g)' : 'Servings'}</span>
        <div class="flex items-center gap-1">
          <button type="button" class="w-11 h-11 rounded-full bg-fill text-[22px] leading-none" data-sstep="-0.5" aria-label="Less">−</button>
          <label class="sr-only" for="sQty">Servings</label>
          <input id="sQty" class="w-16 text-center bg-transparent tabular text-[19px] font-semibold" type="number" inputmode="decimal" min="0.01" step="any" value="${q}">
          <button type="button" class="w-11 h-11 rounded-full bg-fill text-[22px] leading-none" data-sstep="0.5" aria-label="More">+</button>
        </div>
      </div>
      <div class="seg mt-4" role="group" aria-label="Meal">${C.MEALS.map(m =>
        `<button type="button" data-smeal="${m.id}" aria-pressed="${ui.scanMeal === m.id}">${m.label}</button>`).join('')}</div>
      <p class="mt-3 text-[14px] text-muted">Logs to ${esc(C.dayLabel(ui.day, todayKey()).toLowerCase() === 'today' ? 'today' : C.dayLabel(ui.day, todayKey()))}.</p>
      <div class="mt-3 grid grid-cols-[1fr_auto] gap-2">
        <button id="scanAdd" class="bg-accent text-white font-semibold rounded-xl min-h-[50px]">Add to ${esc(mealLabel(ui.scanMeal))}</button>
        <button id="scanEdit" class="bg-fill font-semibold rounded-xl px-4 min-h-[50px]">Edit details</button>
      </div>
    </div>`;
    fillHead(p);
  }
  function fillHead(p) {
    const r = $('scanResult');
    r.querySelector('[data-t=name]').textContent = p.name;
    r.querySelector('[data-t=sub]').textContent = [p.brand, p.packageSize].filter(Boolean).join(' · ') || 'No brand listed';
  }
  function scanFood() {
    const p = ui.scanProduct; const b = p.bases.find(x => x.key === ui.scanBasis);
    return { name: p.nameMissing ? 'Scanned product' : p.name, brand: p.brand, barcode: p.barcode, servingLabel: b.servingLabel,
      calories: b.calories, protein: b.protein, carbs: b.carbs, fat: b.fat };
  }

  /* ---------------- HISTORY ---------------- */
  function renderHistory() {
    const t = todayKey(); const budget = C.num(S.goals.calories) || 0;
    const week = [...Array(7)].map((_, i) => C.addDays(t, i - 6));
    const vals = week.map(k => C.sumTotals(dayEntries(k)).calories);
    const max = Math.max(budget, ...vals, 1);
    const logged = vals.filter((v, i) => dayEntries(week[i]).length);
    $('weekAvg').textContent = logged.length ? `Average ${fmt(logged.reduce((a, b) => a + b, 0) / logged.length)} cal` : '';
    $('weekChart').innerHTML = week.map((k, i) => {
      const v = vals[i]; const h = Math.max(v ? 4 : 0, v / max * 100); const over = budget && v > budget;
      const d = C.parseKey(k);
      return `<button class="flex flex-col items-center justify-end h-full gap-1 min-w-0" data-jump="${k}" aria-label="${esc(C.dayLabel(k, t))}: ${fmt(v)} calories">
        <span class="text-[11px] text-muted tabular">${v ? fmt(v) : ''}</span>
        <span class="relative w-full max-w-[34px] flex-1 flex items-end rounded-lg bg-fill overflow-hidden">
          <span class="absolute inset-x-0 border-t border-dashed" style="bottom:${budget / max * 100}%;border-color:var(--muted)"></span>
          <i class="block w-full rounded-lg" style="height:${h}%;background:var(${over ? '--bad' : '--good'})"></i></span>
        <span class="text-[12px] ${k === t ? 'text-accent font-semibold' : 'text-muted'}">${d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
      </button>`;
    }).join('');

    const days = Object.keys(S.log).filter(k => S.log[k].length).sort().reverse();
    $('dayList').innerHTML = days.length ? days.slice(0, 90).map(k => {
      const tot = C.sumTotals(S.log[k]); const diff = tot.calories - budget;
      return `<button class="row w-full text-left flex items-center gap-3 px-4 min-h-[60px]" data-jump="${k}">
        <div class="flex-1 min-w-0"><div>${esc(C.dayLabel(k, t))}${['Today', 'Yesterday', 'Tomorrow'].includes(C.dayLabel(k, t)) ? ` <span class="text-muted text-[14px]">${esc(C.parseKey(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</span>` : ''}</div>
          <div class="text-[13px] text-muted tabular">${S.log[k].length} ${S.log[k].length === 1 ? 'food' : 'foods'} · P ${g(tot.protein)} C ${g(tot.carbs)} F ${g(tot.fat)}</div></div>
        <div class="text-right tabular"><div class="font-medium">${fmt(tot.calories)}</div>
          <div class="text-[12px] ${diff > 0 ? 'text-bad' : 'text-muted'}">${budget ? (diff > 0 ? fmt(diff) + ' over' : fmt(-diff) + ' under') : ''}</div></div>
        <svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round"><path d="m1 1 6 6-6 6"/></svg>
      </button>`;
    }).join('') : '<p class="p-5 text-center text-muted text-[15px]">Nothing logged yet.</p>';
  }
  // Hands a text file to the viewer: Claude's downloads in the preview, the share sheet on iPhone, a download elsewhere.
  async function saveFile(filename, text, mime) {
    if (inClaude()) {
      let dl = null;
      try { dl = await window.claude.use('downloads'); } catch (e) { dl = null; }
      if (!dl) return { ok: false, why: 'unavailable' };
      try { await dl.save({ filename, data: text }); return { ok: true }; }
      catch (e) { return { ok: false, why: e && e.code === 'declined' ? 'cancelled' : e && e.code === 'rate_limited' ? 'busy' : 'unavailable' }; }
    }
    const blob = new Blob([mime.startsWith('text/csv') ? '\ufeff' + text : text], { type: mime });
    const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (touch && typeof File === 'function' && navigator.canShare) {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return { ok: true, shared: true }; }
        catch (e) { if (e && e.name === 'AbortError') return { ok: false, why: 'cancelled' }; }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true };
  }
  const saveFail = (why, alt) => why === 'cancelled' ? 'Cancelled.' : why === 'busy' ? 'A save prompt is already open.' : 'This view can’t save files.' + (alt ? ' ' + alt : '');
  async function exportCsv() {
    const msg = $('exportMsg');
    const count = Object.values(S.log).reduce((a, l) => a + l.length, 0);
    if (!count) { msg.textContent = 'Nothing to export yet.'; return; }
    const filename = `plate-food-log-${todayKey()}.csv`;
    const r = await saveFile(filename, C.toCSV(S.log), 'text/csv;charset=utf-8');
    msg.textContent = r.ok ? `${r.shared ? 'Shared' : 'Exported'} ${count} rows as ${filename}.` : saveFail(r.why, 'Use Copy CSV instead.');
  }
  async function saveBackup() {
    const msg = $('backupMsg');
    const filename = `plate-backup-${todayKey()}.json`;
    const r = await saveFile(filename, C.makeBackup(S), 'application/json');
    if (r.ok) { S.meta = { ...(S.meta || {}), lastBackup: Date.now() }; save(); }
    msg.textContent = r.ok ? `${r.shared ? 'Backup ready to save. Pick Save to Files to keep it.' : 'Saved ' + filename + '.'}` : saveFail(r.why);
    if (r.ok && !r.shared) setTimeout(renderBackupNote, 2500);
  }
  function renderBackupNote() {
    const t = S.meta && S.meta.lastBackup;
    $('backupMsg').textContent = t ? `Last backup: ${new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}.` : 'No backup saved from this device yet.';
  }
  let pendingRestore = null;
  async function onRestoreFile(e) {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    const msg = $('backupMsg');
    if (file.size > 20 * 1024 * 1024) { msg.textContent = 'That file is too big to be a Plate backup.'; return; }
    let text = '';
    try {
      text = typeof file.text === 'function' ? await file.text() : await new Promise((res, rej) => {
        const fr = new FileReader(); fr.onload = () => res(String(fr.result || '')); fr.onerror = () => rej(fr.error); fr.readAsText(file);
      });
    } catch (er) { msg.textContent = 'That file couldn’t be read.'; return; }
    const r = C.parseRestore(text);
    if (!r.ok) { msg.textContent = r.message; return; }
    const n = C.countLog(r.data.log);
    if (!n.foods && !r.data.favorites.length) { msg.textContent = 'That file has no foods in it.'; return; }
    pendingRestore = r;
    const d = (k) => C.parseKey(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const range = n.days ? (n.first === n.last ? ` on ${d(n.first)}` : ` from ${d(n.first)} to ${d(n.last)}`) : '';
    const what = `${n.foods} ${n.foods === 1 ? 'food' : 'foods'} across ${n.days} ${n.days === 1 ? 'day' : 'days'}${range}`;
    const when = r.savedAt && !isNaN(Date.parse(r.savedAt)) ? ` saved ${new Date(r.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
    $('restoreText').textContent = r.kind === 'backup'
      ? `This backup${when} has ${what}, ${r.data.favorites.length} favorites and your targets. “Add” keeps your current data and adds anything missing. “Replace” swaps everything for the backup.`
      : `This CSV has ${what}${r.skipped ? ` (${r.skipped} rows couldn’t be read)` : ''}. It doesn’t include favorites or targets. “Add” keeps your current log and adds anything missing. “Replace” swaps your log for this one.`;
    $('restoreWrap').classList.remove('hidden');
    $('restoreMerge').focus();
  }
  function doRestore(mode) {
    $('restoreWrap').classList.add('hidden');
    const r = pendingRestore; pendingRestore = null; if (!r) return;
    const before = JSON.parse(JSON.stringify(S));
    writeLS(KEY + '.before-restore', JSON.stringify(before));
    const data = r.kind === 'csv' && mode === 'replace' ? { ...r.data, favorites: S.favorites, recents: S.recents } : r.data;
    const out = C.applyRestore(S, data, mode, uid);
    S = out.state; S.meta = before.meta; save();
    ui.day = todayKey(); renderHistory(); renderBackupNote();
    toast(mode === 'replace' ? `Restored ${out.added} foods` : out.added ? `Added ${out.added} foods` : 'Nothing new to add', () => {
      S = before; save(); renderHistory(); renderBackupNote();
    });
  }
  async function copyCsv() {
    const msg = $('exportMsg');
    const csv = C.toCSV(S.log);
    try { await navigator.clipboard.writeText(csv); msg.textContent = 'CSV copied. Paste it into Numbers, Excel or Google Sheets.'; }
    catch (e) { msg.textContent = 'Copying isn’t allowed here. Try Download CSV.'; }
  }

  /* ---------------- SETTINGS ---------------- */
  function renderSettings() {
    const G = S.goals;
    const map = { gCal: 'calories', gPro: 'protein', gCarb: 'carbs', gFat: 'fat' };
    Object.entries(map).forEach(([id, k]) => { if (document.activeElement !== $(id)) $(id).value = G[k]; });
    $('gLink').checked = G.linkMacros !== false;
    renderMacroCheck();
    const days = Object.keys(S.log).filter(k => S.log[k].length).length;
    const foods = Object.values(S.log).reduce((a, l) => a + l.length, 0);
    $('dataStats').textContent = `${foods} ${foods === 1 ? 'food' : 'foods'} logged across ${days} ${days === 1 ? 'day' : 'days'} · ${S.favorites.length} favorites`;
    if (!storageOK) $('storageNote').textContent = 'This browser is blocking storage, so entries will be lost when you close the page.';
    else if (inClaude()) $('storageNote').textContent = 'Everything stays in this browser on this device. In this Claude preview, barcode lookups are blocked; the self-hosted copy has them.';
  }
  function renderMacroCheck() {
    const G = S.goals;
    const p = (C.num(G.protein) || 0) * 4, c = (C.num(G.carbs) || 0) * 4, f = (C.num(G.fat) || 0) * 9;
    const tot = p + c + f; const budget = C.num(G.calories) || 0; const diff = tot - budget;
    $('macroCheckNum').textContent = `${fmt(tot)} cal`;
    const parts = [['Protein', p, 'pro'], ['Carbs', c, 'carb'], ['Fat', f, 'fat']];
    $('macroSplit').innerHTML = tot ? parts.map(([, v, col]) => `<i style="width:${v / tot * 100}%;background:var(--${col})"></i>`).join('') : '';
    $('macroSplitLegend').innerHTML = parts.map(([lab, v, col]) => `<span><span style="color:var(--${col})">●</span> ${lab} ${fmt(v)} cal${tot ? ` (${fmt(v / tot * 100)}%)` : ''}</span>`).join('');
    const close = Math.abs(diff) <= Math.max(25, budget * 0.03);
    const m = $('macroCheckMsg');
    if (!budget) { m.textContent = 'Set a calorie budget to compare.'; m.style.color = ''; }
    else if (close) { m.textContent = `Matches your ${fmt(budget)} cal budget.`; m.style.color = 'var(--good)'; }
    else { m.textContent = `${fmt(Math.abs(diff))} cal ${diff > 0 ? 'more' : 'fewer'} than your ${fmt(budget)} cal budget.`; m.style.color = 'var(--warn)'; }
    $('matchBudget').classList.toggle('hidden', close || !tot);
    $('matchBudget').textContent = `Set budget to ${fmt(tot)} cal`;
  }

  /* ---------------- events ---------------- */
  document.querySelectorAll('.navbtn').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  $('dayPrev').onclick = () => { ui.day = C.addDays(ui.day, -1); renderToday(); };
  $('dayNext').onclick = () => { ui.day = C.addDays(ui.day, 1); renderToday(); };
  $('daySeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]'); if (!b) return;
    ui.day = b.dataset.day === ui.day && ui.day !== todayKey() ? todayKey() : b.dataset.day;
    renderToday();
  });
  $('fab').onclick = () => openSheet({ mode: 'add', view: S.recents.length ? 'recent' : 'new' });
  $('meals').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return openSheet({ mode: 'add', meal: add.dataset.add, view: 'new' });
    const ed = e.target.closest('[data-edit]');
    if (ed) { const en = dayEntries(ui.day).find(x => x.id === ed.dataset.edit); if (en) openSheet({ mode: 'edit', entryId: en.id, meal: en.meal }); }
  });
  $('clearSamples').onclick = () => {
    Object.keys(S.log).forEach(k => setDayEntries(k, S.log[k].filter(e => !e.sample)));
    S.recents = S.recents.filter(r => !r.sample);
    save(); renderToday(); toast('Samples removed');
  };

  // sheet
  $('sheetWrap').addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return closeSheet();
    const sh = ui.sheet; if (!sh) return;
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.view) { sh.view = t.dataset.view; sh.q = ''; return renderSheet(); }
    if (t.dataset.meal) {
      sh.meal = t.dataset.meal;
      if (sh.view === 'new') { sh.draft = readForm(); }
      return renderSheet();
    }
    if (t.dataset.step) {
      const q = $('fQty'); const n = Math.max(0.5, C.round((C.num(q.value) || 0) + Number(t.dataset.step), 2));
      q.value = n; return updateFormTotals();
    }
    if (t.id === 'useMk') { const f = readForm(); $('fCal').value = C.round(C.macroCalories(f.protein, f.carbs, f.fat)); return updateFormTotals(); }
    if (t.id === 'fDelete') return deleteEntry();
    const list = sh.view === 'recent' ? S.recents : S.favorites;
    if (t.dataset.quick !== undefined) { const f = list[+t.dataset.quick]; if (f) { logFood(f, sh.meal, 1); closeSheet(); } return; }
    if (t.dataset.pick !== undefined) {
      const f = list[+t.dataset.pick]; if (!f) return;
      sh.view = 'new'; sh.prefill = { ...f, servings: 1, fav: isFav(f) }; return renderSheet();
    }
    if (t.dataset.unfav !== undefined) { const f = list[+t.dataset.unfav]; if (f) { toggleFav(f, false); save(); renderSheet(); toast('Removed from favorites'); } }
  });
  $('sheetWrap').addEventListener('input', (e) => {
    if (e.target.id === 'listSearch') {
      ui.sheet.q = e.target.value; const pos = e.target.selectionStart;
      renderSheet(); const s = $('listSearch'); s.focus(); try { s.setSelectionRange(pos, pos); } catch (er) { }
      return;
    }
    if (e.target.closest('#foodForm')) { $('fErr').classList.add('hidden'); updateFormTotals(); }
  });
  $('sheetWrap').addEventListener('submit', (e) => { e.preventDefault(); submitForm(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('restoreWrap').classList.contains('hidden')) { pendingRestore = null; $('restoreWrap').classList.add('hidden'); }
    else if (!$('confirmWrap').classList.contains('hidden')) $('confirmWrap').classList.add('hidden');
    else if (ui.sheet) closeSheet();
  });

  // scan
  $('camStart').onclick = startCamera;
  $('camStop').onclick = stopCamera;
  $('manualForm').addEventListener('submit', (e) => { e.preventDefault(); $('manualCode').blur(); lookup($('manualCode').value); });
  $('scanResult').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t || !ui.scanProduct) return;
    if (t.dataset.basis) { ui.scanBasis = t.dataset.basis; return renderProduct(); }
    if (t.dataset.smeal) { ui.scanMeal = t.dataset.smeal; return renderProduct(); }
    if (t.dataset.sstep) { ui.scanServings = Math.max(0.5, C.round(ui.scanServings + Number(t.dataset.sstep), 2)); return renderProduct(); }
    if (t.id === 'scanAdd') {
      logFood(scanFood(), ui.scanMeal, ui.scanServings);
      ui.scanProduct = null; $('scanResult').innerHTML = ''; $('manualCode').value = '';
      return;
    }
    if (t.id === 'scanEdit') openSheet({ mode: 'add', view: 'new', meal: ui.scanMeal, prefill: { ...scanFood(), servings: ui.scanServings } });
  });
  $('scanResult').addEventListener('change', (e) => {
    if (e.target.id !== 'sQty') return;
    const n = C.num(e.target.value); ui.scanServings = n && n > 0 ? C.round(n, 2) : 1; renderProduct();
  });

  // history
  ['weekChart', 'dayList'].forEach(id => $(id).addEventListener('click', (e) => {
    const b = e.target.closest('[data-jump]'); if (!b) return;
    ui.day = b.dataset.jump; go('today');
  }));
  $('exportCsv').onclick = exportCsv;
  $('backupBtn').onclick = saveBackup;
  $('restoreFile').addEventListener('change', onRestoreFile);
  $('restoreMerge').onclick = () => doRestore('merge');
  $('restoreReplace').onclick = () => doRestore('replace');
  $('restoreCancel').onclick = () => { pendingRestore = null; $('restoreWrap').classList.add('hidden'); };
  $('copyCsv').onclick = copyCsv;

  // settings
  const goalMap = { gCal: 'calories', gPro: 'protein', gCarb: 'carbs', gFat: 'fat' };
  $('goalForm').addEventListener('input', (e) => {
    if (e.target.id === 'gLink') { S.goals.linkMacros = e.target.checked; save(); return; }
    const k = goalMap[e.target.id]; if (!k) return;
    const n = C.num(e.target.value);
    S.goals[k] = n !== null && n >= 0 ? C.round(n, k === 'calories' ? 0 : 1) : 0;
    if (k === 'calories' && S.goals.linkMacros !== false) {
      // Keep the split the macros had when you started editing the budget, so typing digit by digit doesn't drift.
      if (!ui.split) ui.split = C.macroSplit(S.goals);
      Object.assign(S.goals, C.scaleMacros(S.goals.calories, ui.split));
      ['gPro', 'gCarb', 'gFat'].forEach(id => { $(id).value = S.goals[goalMap[id]]; });
    } else if (k !== 'calories') ui.split = null;
    save(); renderMacroCheck();
  });
  $('gCal').addEventListener('focus', () => { ui.split = C.macroSplit(S.goals); });
  $('gCal').addEventListener('blur', () => { ui.split = null; });
  $('goalForm').addEventListener('submit', (e) => e.preventDefault());
  $('matchBudget').onclick = () => {
    ui.split = null;
    S.goals.calories = C.round(C.macroCalories(S.goals.protein, S.goals.carbs, S.goals.fat));
    save(); renderSettings();
  };
  $('wipeBtn').onclick = () => confirmBox('Erase all data?', 'This deletes every logged food, your favorites and your targets from this device. Save a backup in History first if you want a copy.', 'Erase', () => {
    S = freshState(false); save(); writeLS(CACHE_KEY, '{}'); ui.day = todayKey(); renderSettings(); toast('All data erased');
  });

  // keep "Today" correct if the app stays open past midnight
  let lastToday = todayKey();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { stopCamera(); return; }
    const t = todayKey();
    if (t !== lastToday) { if (ui.day === lastToday) ui.day = t; lastToday = t; }
    if (ui.tab === 'today') renderToday();
  });

  /* ---------------- boot ---------------- */
  function start(d) {
    d = d || {};
    if (d.day && /^\d{4}-\d{2}-\d{2}$/.test(d.day)) ui.day = d.day;
    go(['today', 'scan', 'history', 'settings'].includes(d.tab) ? d.tab : 'today');
    if (d.sheet && d.sheet.mode) openSheet({ ...d.sheet, draft: d.sheet.draft || null });
  }
  const hot = window.claude && window.claude.hot;
  if (hot) hot.snapshot(() => ({ tab: ui.tab, day: ui.day, sheet: ui.sheet ? { mode: ui.sheet.mode, meal: ui.sheet.meal, entryId: ui.sheet.entryId, view: ui.sheet.view, prefill: ui.sheet.prefill, draft: ui.sheet.view === 'new' ? readForm() : null } : null }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data ? hot.data : {});

  // Offline support when self-hosted (the Claude preview doesn't allow service workers).
  if ('serviceWorker' in navigator && !inClaude() && location.protocol === 'https:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
  }
}
